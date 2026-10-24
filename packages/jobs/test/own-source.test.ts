import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { instagramError, type IgMedia } from '@repo/integrations'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { ownSourceFor } from '../src/connections/own-source.js'
import { ingestAccount } from '../src/handlers/ingest-account.js'
import { syncAccount } from '../src/handlers/sync-account.js'
import { refreshProfile } from '../src/handlers/profile.js'
import { officialInsights } from '../src/handlers/official-insights.js'
import { reanalyzePost } from '../src/handlers/reanalyze-post.js'
import { endTestSql, fakeDeps, fakeInstagram, fixturePosts, fixtureProfile, FIXED_NOW } from './fakes.js'
import { callsTo, fakeConnections, fakeInstagramOfficial, fixtureIgMediaNamed, official, useTestKeys } from './fakes-official.js'
import { created, getAccount, insertAccount, newCompany, newJob, postsOf } from './helpers.js'
import { insertConnection } from './publish-helpers.js'

// F — conta própria conectada: o oficial é a fonte, o Apify só enriquece. Meta e Apify nunca chamados.

const BASIC = 'instagram_business_basic'
const INSIGHTS = 'instagram_business_manage_insights'

beforeAll(() => useTestKeys())
afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

async function connected(o: { scopes?: string[]; kind?: 'own' | 'rival'; platform?: 'instagram' | 'linkedin' } = {}) {
  const u = await newCompany()
  const accountId = await insertAccount(u, { kind: o.kind ?? 'own', platform: o.platform ?? 'instagram' })
  const connectionId = await insertConnection(u, accountId, o.platform ?? 'instagram', { scopes: o.scopes ?? [BASIC, INSIGHTS] })
  return { u, accountId, connectionId }
}

const page1 = (): IgMedia[] => official('ig-media-page-1').data.map((m: any) => ({
  id: m.id, shortcode: m.shortcode, permalink: m.permalink, timestamp: new Date(m.timestamp.replace(/\+0000$/, 'Z')),
  caption: m.caption ?? null, mediaType: m.media_type, mediaProductType: m.media_product_type ?? null,
  thumbnailUrl: m.thumbnail_url ?? null, mediaUrl: m.media_url ?? null, commentsCount: m.comments_count ?? null,
  likeCount: m.like_count ?? null, username: m.username ?? null, children: [],
}))

function depsWith(ig: ReturnType<typeof fakeInstagramOfficial>, instagram = fakeInstagram()) {
  return fakeDeps({ connections: fakeConnections({ ig }).deps, instagram })
}

const connStatus = async (id: string) =>
  (await adminSql<{ status: string }[]>`select status from platform_connection where id = ${id}`)[0]!.status

describe('ownSourceFor', () => {
  it('own + instagram + conexão ativa com o escopo básico → oficial', async () => {
    const { u, accountId } = await connected()
    const s = await ownSourceFor(depsWith(fakeInstagramOfficial()), { id: accountId, kind: 'own', platform: 'instagram', handle: 'ogabarbosa' })
    expect(s.kind).toBe('official')
    expect(u).toBeTruthy()
  })

  it('sem o escopo básico → Apify', async () => {
    const { accountId } = await connected({ scopes: ['instagram_business_content_publish'] })
    const s = await ownSourceFor(depsWith(fakeInstagramOfficial()), { id: accountId, kind: 'own', platform: 'instagram', handle: 'x' })
    expect(s.kind).toBe('apify')
  })

  it('sem conexão, rival, LinkedIn ou sem cliente configurado → Apify', async () => {
    const u = await newCompany()
    const bare = await insertAccount(u)
    const deps = depsWith(fakeInstagramOfficial())
    expect((await ownSourceFor(deps, { id: bare, kind: 'own', platform: 'instagram', handle: 'x' })).kind).toBe('apify')
    const rival = await connected({ kind: 'rival' })
    expect((await ownSourceFor(deps, { id: rival.accountId, kind: 'rival', platform: 'instagram', handle: 'x' })).kind).toBe('apify')
    const li = await connected({ platform: 'linkedin', scopes: ['w_member_social'] })
    expect((await ownSourceFor(deps, { id: li.accountId, kind: 'own', platform: 'linkedin', handle: 'x' })).kind).toBe('apify')
    const own = await connected()
    expect((await ownSourceFor(fakeDeps(), { id: own.accountId, kind: 'own', platform: 'instagram', handle: 'x' })).kind).toBe('apify')
  })
})

describe('collectAccount pelo oficial', () => {
  it('ingestão lê o oficial: sem fetchPosts do Apify, views dos novos pelos insights, snapshot official', async () => {
    const { u, accountId } = await connected()
    const ig = fakeInstagramOfficial({ listMedia: async () => page1() })
    const deps = depsWith(ig)
    const jobId = await newJob(u, accountId)
    await ingestAccount(deps, { accountId, companyId: u.companyId, jobId })

    expect(deps.instagram.calls.fetchPosts).toEqual([])
    const posts = await postsOf(u.companyId, accountId)
    expect(posts.map((p) => p.externalId).sort()).toEqual(['DRa1ImageCc', 'DRa3ReelAaa'])
    const insights = callsTo(ig, 'getMediaInsights')
    expect(insights.map((c) => c.args)).toEqual([
      ['17930000000000003', ['views', 'shares']],
      ['17930000000000001', ['views', 'shares']],
    ])
    const reel = posts.find((p) => p.externalId === 'DRa3ReelAaa')!
    expect(reel.views).toBe(official('ig-insights-feed').data.find((d: any) => d.name === 'views').values[0].value)
    expect(reel.likes).toBe(120)
    // Sem insights completos o sync não grava `official` (isso é do C2): grava `official_basic`.
    const snaps = await adminSql<{ source: string }[]>`select source from post_snapshot where post_id = ${reel.id}`
    expect(snaps.map((s) => s.source)).toEqual(['official_basic'])
    const [p] = await adminSql<{ official_metrics_at: Date | null }[]>`select official_metrics_at from post where id = ${reel.id}`
    expect(p!.official_metrics_at).toBeNull()
    const analyses = deps.enqueued.filter((e) => e.queue === 'analyze_post')
    expect(analyses).toHaveLength(2)
    expect(analyses.find((e) => e.data.postId === reel.id)!.data.media.videoUrl).toBe('https://scontent.cdninstagram.com/v3.mp4')
  })

  it('o sync oficial não faz o official_insights do mesmo dia pular o post', async () => {
    const { u, accountId } = await connected()
    const deps = depsWith(fakeInstagramOfficial({ listMedia: async () => page1() }))
    await ingestAccount(deps, { accountId, companyId: u.companyId, jobId: await newJob(u, accountId) })
    const ig = fakeInstagramOfficial({ listRecentMedia: async () => page1() })
    const r = await officialInsights(depsWith(ig), { companyId: u.companyId, accountId })
    expect(r.written).toBe(2)
    const latest = await adminSql<{ reach: number | null }[]>`
      select l.reach from post_latest_official l join post p on p.id = l.post_id where p.account_id = ${accountId}`
    expect(latest).toHaveLength(2)
    expect(latest.every((l) => l.reach !== null)).toBe(true)
  })

  it('sync seguinte não pede insights de post já existente', async () => {
    const { u, accountId } = await connected()
    const ig = fakeInstagramOfficial({ listMedia: async () => page1() })
    await ingestAccount(depsWith(ig), { accountId, companyId: u.companyId, jobId: await newJob(u, accountId) })
    const ig2 = fakeInstagramOfficial({ listMedia: async () => page1() })
    await syncAccount(depsWith(ig2), { accountId, companyId: u.companyId, jobId: await newJob(u, accountId, 'sync_account') })
    expect(callsTo(ig2, 'getMediaInsights')).toEqual([])
  })

  it('reel sem media_url pega o vídeo pelo Apify (fetchPost), uma vez', async () => {
    const { u, accountId } = await connected()
    const licensed = fixtureIgMediaNamed('ig-media-licensed-audio')
    const ig = fakeInstagramOfficial({ listMedia: async () => [licensed] })
    const apifyPost = { ...fixturePosts()[0]!, externalId: licensed.shortcode, media: { videoUrl: 'https://apify.test/v.mp4', slideUrls: [] } }
    const deps = depsWith(ig, fakeInstagram({ post: apifyPost }))
    await ingestAccount(deps, { accountId, companyId: u.companyId, jobId: await newJob(u, accountId) })
    expect(deps.instagram.calls.fetchPost).toEqual([licensed.permalink])
    const a = deps.enqueued.find((e) => e.queue === 'analyze_post')!
    expect(a.data.media.videoUrl).toBe('https://apify.test/v.mp4')
  })

  it('Apify devolve outro post ou nada: o post oficial fica sem vídeo', async () => {
    for (const post of [{ ...fixturePosts()[0]!, externalId: 'OUTRO' }, null]) {
      const { u, accountId } = await connected()
      const licensed = fixtureIgMediaNamed('ig-media-licensed-audio')
      const deps = depsWith(fakeInstagramOfficial({ listMedia: async () => [licensed] }), fakeInstagram({ post }))
      await ingestAccount(deps, { accountId, companyId: u.companyId, jobId: await newJob(u, accountId) })
      expect((await postsOf(u.companyId, accountId)).map((p) => p.externalId)).toEqual([licensed.shortcode])
      expect(deps.enqueued.find((e) => e.queue === 'analyze_post')!.data.media.videoUrl).toBeNull()
    }
  })

  it('erro auth na lista marca a conexão e coleta pelo Apify no mesmo run', async () => {
    const { u, accountId, connectionId } = await connected()
    const ig = fakeInstagramOfficial({
      listMedia: async () => {
        throw instagramError(400, official('ig-error-190-463'))
      },
    })
    const deps = depsWith(ig)
    await ingestAccount(deps, { accountId, companyId: u.companyId, jobId: await newJob(u, accountId) })
    expect(await connStatus(connectionId)).toBe('expired')
    expect(deps.instagram.calls.fetchPosts).toHaveLength(1)
    expect((await postsOf(u.companyId, accountId)).length).toBeGreaterThan(0)
  })

  it('erro transitório lança (retry do pg-boss)', async () => {
    const { u, accountId } = await connected()
    const ig = fakeInstagramOfficial({
      listMedia: async () => {
        throw instagramError(503, null)
      },
    })
    await expect(ingestAccount(depsWith(ig), { accountId, companyId: u.companyId, jobId: await newJob(u, accountId) })).rejects.toThrow()
  })

  it('mídia sem suporte a insights fica com views nulas', async () => {
    const { u, accountId } = await connected()
    const ig = fakeInstagramOfficial({
      listMedia: async () => page1(),
      getMediaInsights: async () => {
        throw instagramError(400, official('ig-error-100-unsupported'))
      },
    })
    await ingestAccount(depsWith(ig), { accountId, companyId: u.companyId, jobId: await newJob(u, accountId) })
    const posts = await postsOf(u.companyId, accountId)
    expect(posts.every((p) => p.views === null)).toBe(true)
  })
})

describe('refreshProfile pelo oficial', () => {
  it('junta o oficial (seguidores, nome, foto) e o Apify (bio, link, categoria); snapshot official', async () => {
    const { u, accountId } = await connected()
    const apify = { ...fixtureProfile(), handle: 'ogabarbosa', followers: 1, displayName: 'Nome do Apify', bio: 'Bio do Apify', category: 'Criador' }
    const deps = depsWith(fakeInstagramOfficial(), fakeInstagram({ profile: apify }))
    expect(await refreshProfile(deps, { companyId: u.companyId, accountId })).toBe('ok')
    const acc = await getAccount(accountId)
    expect(acc!.displayName).toBe('Gabriel Barbosa')
    expect(acc!.bio).toBe('Bio do Apify')
    expect(acc!.category).toBe('Criador')
    expect(acc!.avatarSourceId).toBe('p')
    const [snap] = await adminSql<{ followers: number; source: string; bio: string }[]>`
      select followers, source, bio from account_snapshot where account_id = ${accountId}`
    expect(snap).toEqual({ followers: 12873, source: 'official', bio: 'Bio do Apify' })
  })

  it('Apify nulo com a conexão ativa não marca not_found', async () => {
    const { u, accountId } = await connected()
    const deps = depsWith(fakeInstagramOfficial(), fakeInstagram({ profile: null }))
    expect(await refreshProfile(deps, { companyId: u.companyId, accountId })).toBe('ok')
    const acc = await getAccount(accountId)
    expect(acc!.status).toBe('active')
    expect(acc!.displayName).toBe('Gabriel Barbosa')
  })

  it('@ novo no /me troca o handle antes do Apify; só a caixa diferente não troca', async () => {
    const { u, accountId } = await connected()
    const renamed = fakeInstagramOfficial({
      getProfileStats: async () => ({ userId: '1', username: 'gabriel.novo', name: 'Gabriel', followers: 1, follows: 1, mediaCount: 1 }),
    })
    const deps = depsWith(renamed)
    await refreshProfile(deps, { companyId: u.companyId, accountId })
    expect(deps.instagram.calls.fetchProfile).toEqual(['gabriel.novo'])
    expect((await getAccount(accountId))!.handle).toBe('gabriel.novo')

    const b = await connected()
    const upper = fakeInstagramOfficial({
      getProfileStats: async () => ({ userId: '1', username: 'OGabarbosa', name: 'G', followers: 1, follows: 1, mediaCount: 1 }),
    })
    const deps2 = depsWith(upper)
    await refreshProfile(deps2, { companyId: b.u.companyId, accountId: b.accountId })
    expect((await getAccount(b.accountId))!.handle).toBe('ogabarbosa')
  })

  it('@ novo que já é de outra conta da company: mantém o @ antigo, loga e não falha', async () => {
    const { u, accountId } = await connected()
    await insertAccount(u, { kind: 'rival', handle: 'gabriel.novo' })
    await adminSql`update account set bio = 'Bio de antes', category = 'Criador' where id = ${accountId}`
    const renamed = fakeInstagramOfficial({
      getProfileStats: async () => ({ userId: '1', username: 'gabriel.novo', name: 'Gabriel', followers: 7, follows: 1, mediaCount: 1 }),
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const deps = depsWith(renamed)
    expect(await refreshProfile(deps, { companyId: u.companyId, accountId })).toBe('ok')
    expect((await getAccount(accountId))!.handle).toBe('ogabarbosa')
    // O @ antigo pode já ser de outra pessoa: sem enriquecimento do Apify até resolver.
    expect(deps.instagram.calls.fetchProfile).toEqual([])
    expect((await getAccount(accountId))!.platformData).toMatchObject({ handle_conflict: 'gabriel.novo' })
    // Sem o Apify, o que a conta já tinha (bio, categoria) fica.
    expect((await getAccount(accountId))!.bio).toBe('Bio de antes')
    expect((await getAccount(accountId))!.category).toBe('Criador')
    const [snap] = await adminSql<{ followers: number }[]>`select followers from account_snapshot where account_id = ${accountId}`
    expect(snap!.followers).toBe(7)
    // Segunda rodada com o conflito: continua sem Apify e não loga de novo.
    const deps2 = depsWith(renamed)
    await refreshProfile(deps2, { companyId: u.companyId, accountId })
    expect(deps2.instagram.calls.fetchProfile).toEqual([])
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('gabriel.novo'))).toHaveLength(1)
    // Resolvido (o rival saiu): troca o @, limpa a marca e volta a enriquecer.
    await adminSql`delete from account where company_id = ${u.companyId} and handle = 'gabriel.novo' and kind = 'rival'`
    const deps3 = depsWith(renamed)
    await refreshProfile(deps3, { companyId: u.companyId, accountId })
    const acc = (await getAccount(accountId))!
    expect(acc.handle).toBe('gabriel.novo')
    expect(acc.platformData).not.toHaveProperty('handle_conflict')
    expect(deps3.instagram.calls.fetchProfile).toEqual(['gabriel.novo'])
    warn.mockRestore()
  })

  it('conexão caída com a marca de @ em conflito: o Apify também não enriquece e a bio fica', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    await adminSql`
      update account set bio = 'Bio de antes', platform_data = '{"handle_conflict":"gabriel.novo"}'::jsonb where id = ${accountId}`
    const deps = fakeDeps()
    expect(await refreshProfile(deps, { companyId: u.companyId, accountId })).toBe('ok')
    expect(deps.instagram.calls.fetchProfile).toEqual([])
    const acc = (await getAccount(accountId))!
    expect(acc.bio).toBe('Bio de antes')
    expect(acc.status).toBe('active')
    expect(acc.platformData).toMatchObject({ handle_conflict: 'gabriel.novo' })
  })

  it('conexão caída com a marca de @ em conflito: a coleta não busca posts pelo @ antigo e o job fecha', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    await adminSql`update account set platform_data = '{"handle_conflict":"gabriel.novo"}'::jsonb where id = ${accountId}`
    const deps = fakeDeps()
    for (const kind of ['ingest_account', 'sync_account'] as const) {
      const jobId = await newJob(u, accountId, kind)
      await (kind === 'ingest_account' ? ingestAccount : syncAccount)(deps, { accountId, companyId: u.companyId, jobId })
      const [job] = await adminSql<{ status: string }[]>`select status from job where id = ${jobId}`
      expect(job!.status).toBe('succeeded')
    }
    expect(deps.instagram.calls.fetchPosts).toEqual([])
    expect(await postsOf(u.companyId, accountId)).toEqual([])
  })

  it('erro auth no oficial marca a conexão e segue pelo Apify', async () => {
    const { u, accountId, connectionId } = await connected()
    const ig = fakeInstagramOfficial({
      getProfileStats: async () => {
        throw instagramError(400, official('ig-error-190-463'))
      },
    })
    const deps = depsWith(ig)
    expect(await refreshProfile(deps, { companyId: u.companyId, accountId })).toBe('ok')
    expect(await connStatus(connectionId)).toBe('expired')
    const [snap] = await adminSql<{ source: string }[]>`select source from account_snapshot where account_id = ${accountId}`
    expect(snap!.source).toBe('apify')
  })
})

describe('reanalyzePost pelo oficial', () => {
  it('reel com áudio licenciado: o vídeo vem do Apify, como na ingestão', async () => {
    const { u, accountId } = await connected()
    const licensed = fixtureIgMediaNamed('ig-media-licensed-audio')
    const apifyPost = { ...fixturePosts()[0]!, externalId: licensed.shortcode, media: { videoUrl: 'https://apify.test/v.mp4', slideUrls: [] } }
    await ingestAccount(depsWith(fakeInstagramOfficial({ listMedia: async () => [licensed] }), fakeInstagram({ post: apifyPost })), {
      accountId, companyId: u.companyId, jobId: await newJob(u, accountId),
    })
    const [post] = await postsOf(u.companyId, accountId)
    const deps = depsWith(fakeInstagramOfficial({ getMedia: async () => licensed }), fakeInstagram({ post: apifyPost }))
    await reanalyzePost(deps, { companyId: u.companyId, jobId: await newJob(u, accountId, 'reanalyze_post'), postId: post!.id })
    expect(deps.instagram.calls.fetchPost).toEqual([licensed.permalink])
    expect(deps.enqueued.find((e) => e.queue === 'analyze_post')!.data.media.videoUrl).toBe('https://apify.test/v.mp4')
  })

  it('post com ig_media_id busca a mídia pelo oficial, não pelo Apify', async () => {
    const { u, accountId } = await connected()
    await ingestAccount(depsWith(fakeInstagramOfficial({ listMedia: async () => page1() })), {
      accountId, companyId: u.companyId, jobId: await newJob(u, accountId),
    })
    const reel = (await postsOf(u.companyId, accountId)).find((p) => p.externalId === 'DRa3ReelAaa')!
    const ig = fakeInstagramOfficial({ getMedia: async () => page1()[0]! })
    const deps = depsWith(ig)
    await reanalyzePost(deps, { companyId: u.companyId, jobId: await newJob(u, accountId, 'reanalyze_post'), postId: reel.id })
    expect(callsTo(ig, 'getMedia').map((c) => c.args[0])).toEqual(['17930000000000003'])
    expect(deps.instagram.calls.fetchPost).toEqual([])
    expect(deps.enqueued.find((e) => e.queue === 'analyze_post')!.data.media.videoUrl).toBe('https://scontent.cdninstagram.com/v3.mp4')
    // A reanálise não grava `official` nem renova `official_metrics_at` (o C2 não pode pular o post).
    const snaps = await adminSql<{ source: string }[]>`select source from post_snapshot where post_id = ${reel.id} order by captured_at`
    expect(snaps.map((s) => s.source).every((x) => x === 'official_basic')).toBe(true)
    const [p] = await adminSql<{ official_metrics_at: Date | null }[]>`select official_metrics_at from post where id = ${reel.id}`
    expect(p!.official_metrics_at).toBeNull()
  })
})

void FIXED_NOW

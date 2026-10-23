import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MEDIA_METRICS, OfficialApiError, instagramError, type IgMedia } from '@repo/integrations'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { dailyOfficialInsights } from '../src/handlers/daily.js'
import { officialInsights } from '../src/handlers/official-insights.js'
import { endTestSql, fakeDeps } from './fakes.js'
import { callsTo, fakeConnections, fakeInstagramOfficial, official, useTestKeys } from './fakes-official.js'
import { created, insertAccount, newCompany } from './helpers.js'
import { insertConnection } from './publish-helpers.js'

// Métricas oficiais do Instagram (C2). A Meta nunca é chamada: cliente falso com fixtures.

const NOW = new Date('2026-10-14T07:00:00.000Z') // 04h em São Paulo
const DAY = 86_400_000
const INSIGHTS = 'instagram_business_manage_insights'

beforeAll(() => useTestKeys())
afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

let seq = 0
const code = () => `C2SC${Date.now().toString(36)}${++seq}`

function media(o: Partial<IgMedia> & { shortcode: string }): IgMedia {
  return {
    id: `id-${o.shortcode}`,
    permalink: `https://www.instagram.com/p/${o.shortcode}/`,
    timestamp: new Date(NOW.getTime() - 3 * DAY),
    caption: null,
    mediaType: 'VIDEO',
    mediaProductType: 'REELS',
    commentsCount: null,
    thumbnailUrl: null,
    mediaUrl: null,
    ...o,
  }
}

async function insertPost(companyId: string, accountId: string, shortcode: string, format: 'reel' | 'carousel' = 'reel') {
  const [r] = await adminSql<{ id: string }[]>`
    insert into post (company_id, account_id, platform, external_id, format, posted_at, views)
    values (${companyId}, ${accountId}, 'instagram', ${shortcode}, ${format}::post_format, ${new Date(NOW.getTime() - 3 * DAY)}, 10)
    returning id`
  return r!.id
}

/** Company com conta own de Instagram conectada (escopo de insights) e os posts dos shortcodes. */
async function setup(o: { scopes?: string[]; status?: 'active' | 'paused' } = {}) {
  const u = await newCompany()
  const accountId = await insertAccount(u, { status: o.status })
  const connectionId = await insertConnection(u, accountId, 'instagram', { scopes: o.scopes ?? [INSIGHTS] })
  return { u, accountId, connectionId }
}

function depsWith(ig: ReturnType<typeof fakeInstagramOfficial>, now = NOW) {
  return fakeDeps({ connections: fakeConnections({ ig }).deps, now: () => now })
}

const officialSnaps = (postId: string) =>
  adminSql<Record<string, any>[]>`select * from post_snapshot where post_id = ${postId} and source = 'official' order by captured_at`
const accountSnaps = (accountId: string) =>
  adminSql<Record<string, any>[]>`select * from account_snapshot where account_id = ${accountId} and source = 'official'`

describe('officialInsights', () => {
  it('grava os snapshots oficiais de reel e carrossel, o post e a conta', async () => {
    const { u, accountId } = await setup()
    const reel = code()
    const carousel = code()
    const reelId = await insertPost(u.companyId, accountId, reel)
    const carId = await insertPost(u.companyId, accountId, carousel, 'carousel')
    const ig = fakeInstagramOfficial({
      listRecentMedia: async () => [
        media({ shortcode: reel }),
        media({ shortcode: carousel, mediaType: 'CAROUSEL_ALBUM', mediaProductType: 'FEED' }),
      ],
    })
    const r = await officialInsights(depsWith(ig), { companyId: u.companyId, accountId })
    expect(r).toEqual({ outcome: 'done', written: 2, skipped: 0, remaining: 0 })

    const [rs] = await officialSnaps(reelId)
    expect([rs!.views, rs!.reach, rs!.saves, rs!.avg_watch_ms, rs!.follows]).toEqual([48210, 31544, 312, 7412, null])
    expect(Number(rs!.total_watch_ms)).toBe(233811230)
    const [cs] = await officialSnaps(carId)
    expect([cs!.reach, cs!.follows, cs!.profile_visits, cs!.avg_watch_ms]).toEqual([8104, 41, 260, null])
    expect(callsTo(ig, 'getMediaInsights')[0]!.args).toEqual([`id-${reel}`, MEDIA_METRICS.REELS])

    const [p] = await adminSql<{ views: number; official_metrics_at: Date; metrics_updated_at: Date }[]>`
      select views, official_metrics_at, metrics_updated_at from post where id = ${reelId}`
    expect(p).toEqual({ views: 48210, official_metrics_at: NOW, metrics_updated_at: NOW })

    const acc = await accountSnaps(accountId)
    expect(acc).toHaveLength(1)
    expect([acc[0]!.followers, acc[0]!.following, acc[0]!.post_count, acc[0]!.display_name]).toEqual([12873, 412, 318, 'Gabriel Barbosa'])
    expect(acc[0]!.platform_data).toEqual({ source: 'official', ig_user_id: official('ig-profile-stats').user_id })
  })

  it('pula shortcode desconhecido, story e mídia fora da janela de 30 dias', async () => {
    const { u, accountId } = await setup()
    const known = code()
    const old = code()
    await insertPost(u.companyId, accountId, known)
    await insertPost(u.companyId, accountId, old)
    const ig = fakeInstagramOfficial({
      listRecentMedia: async () => [
        media({ shortcode: known }),
        media({ shortcode: code() }),
        media({ shortcode: code(), mediaProductType: 'STORY' }),
        media({ shortcode: old, timestamp: new Date(NOW.getTime() - 31 * DAY) }),
      ],
    })
    const r = await officialInsights(depsWith(ig), { companyId: u.companyId, accountId })
    expect(r.written).toBe(1)
    expect(callsTo(ig, 'getMediaInsights').map((c) => c.args[0])).toEqual([`id-${known}`])
  })

  it('mesmo shortcode em outra company (rival) não ganha snapshot', async () => {
    const { u, accountId } = await setup()
    const sc = code()
    const mine = await insertPost(u.companyId, accountId, sc)
    const other = await newCompany()
    const rival = await insertAccount(other, { kind: 'rival' })
    const theirs = await insertPost(other.companyId, rival, sc)
    const ig = fakeInstagramOfficial({ listRecentMedia: async () => [media({ shortcode: sc })] })
    await officialInsights(depsWith(ig), { companyId: u.companyId, accountId })
    expect(await officialSnaps(mine)).toHaveLength(1)
    expect(await officialSnaps(theirs)).toHaveLength(0)
  })

  it('rodar de novo no mesmo dia não duplica', async () => {
    const { u, accountId } = await setup()
    const sc = code()
    const id = await insertPost(u.companyId, accountId, sc)
    const ig = fakeInstagramOfficial({ listRecentMedia: async () => [media({ shortcode: sc })] })
    await officialInsights(depsWith(ig), { companyId: u.companyId, accountId })
    const again = await officialInsights(depsWith(ig, new Date(NOW.getTime() + 3600_000)), { companyId: u.companyId, accountId })
    expect(again).toMatchObject({ written: 0, skipped: 1 })
    expect(await officialSnaps(id)).toHaveLength(1)
    expect(await accountSnaps(accountId)).toHaveLength(1)
  })

  it('retry depois de falha transitória completa só o que faltou', async () => {
    const { u, accountId } = await setup()
    const scs = [code(), code(), code()]
    const ids = await Promise.all(scs.map((s) => insertPost(u.companyId, accountId, s)))
    const list = async () => scs.map((s) => media({ shortcode: s }))
    const base = fakeInstagramOfficial()
    const flaky = fakeInstagramOfficial({
      listRecentMedia: list,
      getMediaInsights: async (id, metrics) => {
        if (id === `id-${scs[1]}`) throw instagramError(503, null)
        return base.getMediaInsights(id, metrics)
      },
    })
    await expect(officialInsights(depsWith(flaky), { companyId: u.companyId, accountId })).rejects.toThrow(/transitória/)
    expect((await Promise.all(ids.map(officialSnaps))).map((s) => s.length)).toEqual([1, 0, 1])

    const ok = fakeInstagramOfficial({ listRecentMedia: list })
    await officialInsights(depsWith(ok, new Date(NOW.getTime() + 60_000)), { companyId: u.companyId, accountId })
    expect((await Promise.all(ids.map(officialSnaps))).map((s) => s.length)).toEqual([1, 1, 1])
    expect(callsTo(ok, 'getMediaInsights').map((c) => c.args[0])).toEqual([`id-${scs[1]}`])
    expect(await accountSnaps(accountId)).toHaveLength(1)
  })

  it('o "mesmo dia" é o de São Paulo', async () => {
    const { u, accountId } = await setup()
    const a = code()
    const b = code()
    const idA = await insertPost(u.companyId, accountId, a)
    const idB = await insertPost(u.companyId, accountId, b)
    // 02h30 UTC do dia 14 = 23h30 SP do dia 13 → não conta como hoje; 03h30 UTC = 00h30 SP do dia 14 → conta.
    await adminSql`insert into post_snapshot (company_id, post_id, captured_at, source) values
      (${u.companyId}, ${idA}, '2026-10-14T02:30:00Z', 'official'),
      (${u.companyId}, ${idB}, '2026-10-14T03:30:00Z', 'official')`
    const ig = fakeInstagramOfficial({ listRecentMedia: async () => [media({ shortcode: a }), media({ shortcode: b })] })
    await officialInsights(depsWith(ig), { companyId: u.companyId, accountId })
    expect(await officialSnaps(idA)).toHaveLength(2)
    expect(await officialSnaps(idB)).toHaveLength(1)
  })

  it('métrica sem suporte (100) pula só aquela mídia', async () => {
    const { u, accountId } = await setup()
    const bad = code()
    const good = code()
    await insertPost(u.companyId, accountId, bad)
    const goodId = await insertPost(u.companyId, accountId, good)
    const base = fakeInstagramOfficial()
    const ig = fakeInstagramOfficial({
      listRecentMedia: async () => [media({ shortcode: bad }), media({ shortcode: good })],
      getMediaInsights: async (id, metrics) => {
        if (id === `id-${bad}`) throw instagramError(400, official('ig-error-100-unsupported'))
        return base.getMediaInsights(id, metrics)
      },
    })
    const r = await officialInsights(depsWith(ig), { companyId: u.companyId, accountId })
    expect(r).toEqual({ outcome: 'done', written: 1, skipped: 1, remaining: 0 })
    expect(await officialSnaps(goodId)).toHaveLength(1)
  })

  it('mídia de antes da conversão para profissional (10/2108006) é pulada sem marcar a conexão', async () => {
    const { u, accountId, connectionId } = await setup()
    const old = code()
    const good = code()
    await insertPost(u.companyId, accountId, old)
    const goodId = await insertPost(u.companyId, accountId, good)
    const base = fakeInstagramOfficial()
    const ig = fakeInstagramOfficial({
      listRecentMedia: async () => [media({ shortcode: old }), media({ shortcode: good })],
      getMediaInsights: async (id, metrics) => {
        if (id === `id-${old}`) throw instagramError(400, official('ig-error-10-2108006'))
        return base.getMediaInsights(id, metrics)
      },
    })
    const r = await officialInsights(depsWith(ig), { companyId: u.companyId, accountId })
    expect(r).toEqual({ outcome: 'done', written: 1, skipped: 1, remaining: 0 })
    expect(await officialSnaps(goodId)).toHaveLength(1)
    const [c] = await adminSql<{ status: string; last_error: string | null }[]>`
      select status, last_error from platform_connection where id = ${connectionId}`
    expect(c).toEqual({ status: 'active', last_error: null })
  })

  it('token inválido (190) marca a conexão expired, sem lançar e sem o token no erro', async () => {
    const { u, accountId, connectionId } = await setup()
    const ig = fakeInstagramOfficial({
      getProfileStats: async () => {
        throw instagramError(400, official('ig-error-190-463'))
      },
    })
    const r = await officialInsights(depsWith(ig), { companyId: u.companyId, accountId })
    expect(r.outcome).toBe('connection_failed')
    const [c] = await adminSql<{ status: string; last_error: string }[]>`
      select status, last_error from platform_connection where id = ${connectionId}`
    expect(c!.status).toBe('expired')
    expect(c!.last_error).not.toContain('IGQ-')
  })

  it('permissão negada grava last_error e mantém a conexão ativa', async () => {
    const { u, accountId, connectionId } = await setup()
    const ig = fakeInstagramOfficial({
      getProfileStats: async () => {
        throw instagramError(400, { error: { code: 10, message: 'Application does not have permission' } })
      },
    })
    const r = await officialInsights(depsWith(ig), { companyId: u.companyId, accountId })
    expect(r.outcome).toBe('connection_failed')
    const [c] = await adminSql<{ status: string; last_error: string | null }[]>`
      select status, last_error from platform_connection where id = ${connectionId}`
    expect(c!.status).toBe('active')
    expect(c!.last_error).toMatch(/permission/)
  })

  it('sem o escopo de insights sai sem chamar a rede', async () => {
    const { u, accountId } = await setup({ scopes: ['instagram_business_content_publish'] })
    const ig = fakeInstagramOfficial()
    const r = await officialInsights(depsWith(ig), { companyId: u.companyId, accountId })
    expect(r.outcome).toBe('skipped')
    expect(ig.calls).toEqual([])
  })

  it('conta pausada ou sem connections configurado: skipped', async () => {
    const { u, accountId } = await setup({ status: 'paused' })
    const ig = fakeInstagramOfficial()
    expect((await officialInsights(depsWith(ig), { companyId: u.companyId, accountId })).outcome).toBe('skipped')
    const s = await setup()
    expect((await officialInsights(fakeDeps({ now: () => NOW }), { companyId: s.u.companyId, accountId: s.accountId })).outcome).toBe(
      'skipped',
    )
  })

  it('cota acima de 90% para a conta por hoje', async () => {
    const { u, accountId } = await setup()
    const scs = [code(), code()]
    await Promise.all(scs.map((s) => insertPost(u.companyId, accountId, s)))
    let insightsCalls = 0
    const base = fakeInstagramOfficial()
    const ig = fakeInstagramOfficial({
      listRecentMedia: async () => scs.map((s) => media({ shortcode: s })),
      getMediaInsights: async (id, m) => (insightsCalls++, base.getMediaInsights(id, m)),
      usage: () => ({ appPct: null, bucPct: insightsCalls >= 1 ? 95 : 40 }),
    })
    const r = await officialInsights(depsWith(ig), { companyId: u.companyId, accountId })
    expect(r).toEqual({ outcome: 'stopped', written: 1, skipped: 0, remaining: 1 })
  })

  it('rate limit numa mídia para por hoje sem lançar', async () => {
    const { u, accountId } = await setup()
    const sc = code()
    await insertPost(u.companyId, accountId, sc)
    const ig = fakeInstagramOfficial({
      listRecentMedia: async () => [media({ shortcode: sc })],
      getMediaInsights: async () => {
        throw instagramError(400, official('ig-error-80002'))
      },
    })
    const r = await officialInsights(depsWith(ig), { companyId: u.companyId, accountId })
    expect(r.outcome).toBe('stopped')
  })

  it('falha transitória ao listar lança (o pg-boss refaz)', async () => {
    const { u, accountId } = await setup()
    const ig = fakeInstagramOfficial({
      listRecentMedia: async () => {
        throw new OfficialApiError({ platform: 'instagram', status: 0, kind: 'transient', code: 'network' })
      },
    })
    await expect(officialInsights(depsWith(ig), { companyId: u.companyId, accountId })).rejects.toBeInstanceOf(OfficialApiError)
  })
})

describe('dailyOfficialInsights', () => {
  it('enfileira só own/instagram/active com conexão ativa e escopo de insights', async () => {
    const ok = await setup()
    const noScope = await setup({ scopes: ['instagram_business_content_publish'] })
    const paused = await setup({ status: 'paused' })
    const expired = await newCompany()
    const expiredAcc = await insertAccount(expired)
    await insertConnection(expired, expiredAcc, 'instagram', { scopes: [INSIGHTS], status: 'expired' })
    const rivalCo = await newCompany()
    await insertAccount(rivalCo, { kind: 'own' })
    const rival = await insertAccount(rivalCo, { kind: 'rival', handle: 'rival_x' })
    await insertConnection(rivalCo, rival, 'instagram', { scopes: [INSIGHTS] })
    const li = await newCompany()
    const liAcc = await insertAccount(li, { platform: 'linkedin', handle: 'li-x' })
    await insertConnection(li, liAcc, 'linkedin', { scopes: [INSIGHTS] })

    const deps = depsWith(fakeInstagramOfficial())
    const companyIds = [ok, noScope, paused].map((s) => s.u.companyId).concat([expired.companyId, rivalCo.companyId, li.companyId])
    const n = await dailyOfficialInsights(deps, { companyIds })
    expect(n).toBe(1)
    expect(deps.enqueued).toEqual([{ queue: 'official_insights', data: { companyId: ok.u.companyId, accountId: ok.accountId } }])
  })

  it('uma falha ao enfileirar não impede as outras; sem Instagram oficial não enfileira', async () => {
    const a = await setup()
    const b = await setup()
    let calls = 0
    const sent: unknown[] = []
    const deps = fakeDeps({
      connections: fakeConnections().deps,
      enqueue: async (_q, data) => {
        if (++calls === 1) throw new Error('boom')
        sent.push(data)
      },
    })
    expect(await dailyOfficialInsights(deps, { companyIds: [a.u.companyId, b.u.companyId] })).toBe(1)
    expect(sent).toHaveLength(1)
    expect(await dailyOfficialInsights(fakeDeps(), { companyIds: [a.u.companyId] })).toBe(0)
  })
})

import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import type { JobsPort } from '../../src/index.js'
import { resolveToolCompany } from '../../src/mcp/index.js'
import { makeCaller, type U } from './helpers.js'

// Tools com rede, pessoas e adaptação (Task 14).

let sql: Sql
let call: ReturnType<typeof makeCaller>
let u: U
const created: string[] = []
const queued: { kind: string; arg: unknown }[] = []

const jobs: JobsPort = {
  enqueueIngest: async (a) => (queued.push({ kind: 'ingest', arg: a }), { jobId: randomUUID() }),
  enqueueSync: async () => ({ jobId: randomUUID() }),
  enqueueAnalyzeUrl: async (a) => (queued.push({ kind: 'analyze', arg: a }), { jobId: randomUUID() }),
  enqueueResearch: async () => ({ jobId: randomUUID() }),
  enqueueReanalyze: async () => ({ jobId: randomUUID() }),
  enqueueSyncProfile: async () => ({ jobId: randomUUID() }),
  enqueueVoiceGuide: async () => ({ jobId: randomUUID() }),
  disconnectPlatform: async () => ({ disconnected: false }),
  requestPublish: async () => ({ jobId: randomUUID() }),
  schedulePublish: async () => {},
  cancelPublish: async () => {},
  enqueueCollectComments: async () => ({ jobId: randomUUID() }),
  enqueueRenderCarousel: async () => ({ jobId: randomUUID() }),
  cancelJob: async () => ({ canceled: false }),
  enqueueMatchLinkedIn: async () => {},
  attachConnectionAccount: async () => {},
  enqueueCollectKnowledge: async () => ({ jobId: randomUUID() }),
  enqueueCanvasImage: async () => ({ jobId: randomUUID() }),
}

const NINETY = ['a', 'b', 'c', 'd', 'e', 'f']
let liOwn: string
let igOwn: string
let liPostId: string
let liRival: string

async function posts(companyId: string, accountId: string, platform: 'instagram' | 'linkedin', base: string) {
  const ids: string[] = []
  for (const [i] of [...NINETY, 'g'].entries()) {
    const last = i === NINETY.length
    const [r] = await adminSql<{ id: string }[]>`
      insert into public.post (company_id, account_id, platform, external_id, format, url, posted_at, views, likes, comments, shares, analysis_status)
      values (${companyId}, ${accountId}, ${platform}, ${`${base}${i}`}, ${platform === 'linkedin' ? 'text' : 'reel'},
        ${platform === 'linkedin' ? `https://www.linkedin.com/feed/update/urn:li:activity:${base}${i}/` : `https://www.instagram.com/p/${base}${i}/`},
        now() - make_interval(days => ${last ? 1 : 10 + i}), ${platform === 'linkedin' ? null : 100}, ${last ? 500 : 10}, ${last ? 50 : 2}, ${last ? 20 : 1}, 'done')
      returning id`
    ids.push(r!.id)
  }
  return ids
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  call = makeCaller(sql, jobs)
  u = await createTestUser({ companyName: 'Multi Rede' })
  created.push(u.userId)
  const [creator] = await adminSql<{ id: string }[]>`
    insert into public.creator (company_id, kind, display_name, origin) values (${u.companyId}, 'own', 'Gabriel', 'web') returning id`
  const mk = async (kind: string, platform: string, handle: string, creatorId: string | null, extra: object = {}) =>
    (
      await adminSql<{ id: string }[]>`
        insert into public.account (company_id, creator_id, kind, platform, handle, display_name, bio, category, platform_data, origin)
        values (${u.companyId}, ${creatorId}, ${kind}, ${platform}, ${handle}, ${handle}, 'bio', 'cat', ${adminSql.json(extra as never)}, 'web') returning id`
    )[0]!.id
  igOwn = await mk('own', 'instagram', 'meuig', creator!.id)
  liOwn = await mk('own', 'linkedin', 'meu-li', creator!.id, {
    experience: [{ position: 'CEO', companyName: 'Acme', duration: '2 anos', startDate: 'jan 2024', endDate: null, description: 'Liderança' }],
  })
  await adminSql`insert into public.account_snapshot (company_id, account_id, captured_at, followers) values (${u.companyId}, ${liOwn}, now(), 4321)`
  liRival = await mk('rival', 'linkedin', 'rival-li', (await adminSql<{ id: string }[]>`
    insert into public.creator (company_id, kind, display_name, origin) values (${u.companyId}, 'rival', 'Fulano Rival', 'web') returning id`)[0]!.id)
  await posts(u.companyId, igOwn, 'instagram', 'IG')
  const li = await posts(u.companyId, liOwn, 'linkedin', '725000000000000000')
  liPostId = li[0]!
  await adminSql`insert into public.post_analysis (company_id, post_id, model, topic) values (${u.companyId}, ${liPostId}, 'm', 'Tema LI')`
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('filtro por rede', () => {
  it('top_outliers com platform linkedin só devolve posts linkedin com score_metric engagement', async () => {
    const res = await call('top_outliers', { platform: 'linkedin', min_tier: 'below_average' }, u)
    expect(res.isError).toBeUndefined()
    const list = res.structuredContent.posts as any[]
    expect(list.length).toBeGreaterThan(0)
    expect(list.every((p) => p.platform === 'linkedin' && p.score_metric === 'engagement')).toBe(true)
  })

  it('list_posts e list_accounts filtram por platform; posts de IG têm score_metric views', async () => {
    const ig = (await call('list_posts', { platform: 'instagram' }, u)).structuredContent.posts as any[]
    expect(ig.length).toBeGreaterThan(0)
    expect(ig.every((p) => p.platform === 'instagram' && p.score_metric === 'views')).toBe(true)
    const accs = (await call('list_accounts', { platform: 'linkedin' }, u)).structuredContent.accounts as any[]
    expect(accs.map((a) => a.handle).sort()).toEqual(['meu-li', 'rival-li'])
    expect(accs.every((a) => a.platform === 'linkedin')).toBe(true)
  })
})

describe('LinkedIn: nome solto, wording e hook', () => {
  it('nome solto com platform linkedin resolve o LinkedIn mesmo sendo um @ válido do Instagram; sem platform, o Instagram', async () => {
    await adminSql`insert into public.account (company_id, creator_id, kind, platform, handle, origin)
      values (${u.companyId}, null, 'reference', 'linkedin', 'johnsmith', 'web'), (${u.companyId}, null, 'reference', 'instagram', 'johnsmith', 'web')`
    const li = await call('get_account_overview', { account: 'johnsmith', platform: 'linkedin' }, u)
    expect(li.structuredContent).toMatchObject({ account: { platform: 'linkedin', handle: 'johnsmith' } })
    const ig = await call('get_account_overview', { account: 'johnsmith' }, u)
    expect(ig.structuredContent).toMatchObject({ account: { platform: 'instagram', handle: 'johnsmith' } })
  })

  it('posting_time_performance filtra por platform e cita as duas redes', async () => {
    const res = await call('posting_time_performance', { platform: 'linkedin', period_days: 365 }, u)
    expect(res.isError).toBeUndefined()
    expect((res.structuredContent as any).account.handle).toBe('meu-li')
    const def = (await import('../../src/mcp/index.js')).TOOLS.find((t) => t.name === 'posting_time_performance')!
    expect(def.description).toMatch(/Instagram ou do LinkedIn/)
    expect(def.description).toMatch(/`platform`/)
  })

  it('get_post do LinkedIn: hook cai no text_hook, texto fala engajamento e views têm o motivo da rede', async () => {
    await adminSql`update public.post_analysis set text_hook = 'Primeira linha do post' where post_id = ${liPostId}`
    const res = await call('get_post', { post_id: liPostId }, u)
    const d = res.structuredContent as any
    expect(d.spoken_hook).toBe('Primeira linha do post')
    expect(d.views_null_reason).toBe('not_exposed_by_platform')
    expect(res.content[0].text).toMatch(/engajamento/)
    expect(res.content[0].text).not.toMatch(/ views, /)
  })

  it('resumo de post traz estrutura do hook, formato visual, estrutura do conteúdo e duração', async () => {
    await adminSql`update public.post_analysis set hook_structure = 'Educational', visual_format = 'Screen Recording', content_structure = 'Step-by-Step' where post_id = ${liPostId}`
    await adminSql`update public.post set duration_seconds = 24.5 where id = ${liPostId}`
    const res = await call('list_posts', { platform: 'linkedin' }, u)
    const p = (res.structuredContent.posts as any[]).find((x) => x.id === liPostId)
    expect(p).toMatchObject({ hook_structure: 'Educational', visual_format: 'Screen Recording', content_structure: 'Step-by-Step', duration_seconds: 24.5 })
    expect(res.content[0].text).toContain('Educational · Screen Recording · Step-by-Step · 25 s')
  })

  it('get_post traz a avaliação da análise: tipo, nota do hook, pontos fortes e fracos', async () => {
    await adminSql`update public.post_analysis set content_type = 'Tutorial', hook_score = 8, strengths = ${['Gancho claro']}, weaknesses = ${[]}::text[] where post_id = ${liPostId}`
    const res = await call('get_post', { post_id: liPostId }, u)
    expect((res.structuredContent as any).analysis).toMatchObject({ content_type: 'Tutorial', hook_score: 8, strengths: ['Gancho claro'], weaknesses: [] })
    expect(res.content[0].text).toContain('(nota 8/10)')
    expect(res.content[0].text).toContain('Funciona: Gancho claro.')
  })

  it('get_account_overview conta só a rede da conta, sem somar as outras da mesma pessoa', async () => {
    await adminSql`insert into public.account_snapshot (company_id, account_id, captured_at, followers) values (${u.companyId}, ${igOwn}, now(), 1000)`
    const ig = (await call('get_account_overview', { account: 'meuig', period_days: 365 }, u)).structuredContent as any
    expect(ig.followers_end).toBe(1000)
    expect(ig.posts).toBe(7)
    const li = (await call('get_account_overview', { account: 'meu-li', platform: 'linkedin', period_days: 365 }, u)).structuredContent as any
    expect(li.followers_end).toBe(4321)
    expect(li.posts).toBe(7)
  })

  it('get_account_overview do LinkedIn traz engajamento e não imprime views', async () => {
    const res = await call('get_account_overview', { account: 'meu-li', platform: 'linkedin', period_days: 365 }, u)
    const d = res.structuredContent as any
    expect(d.engagement).toBeGreaterThan(0)
    expect(d.median_engagement).toBeGreaterThan(0)
    expect(d.views_null_reason).toBe('not_exposed_by_platform')
    expect(res.content[0].text).toMatch(/engajamento/)
    expect(res.content[0].text).not.toMatch(/ views; somas/)
  })
})

describe('get_post / analyze_post_url com LinkedIn', () => {
  it('get_post acha um post pela URL do LinkedIn', async () => {
    const res = await call('get_post', { url: 'https://www.linkedin.com/posts/fulano_x-activity-7250000000000000000-AbCd' }, u)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent).toMatchObject({ id: liPostId, platform: 'linkedin' })
  })

  it('analyze_post_url acha o post LinkedIn já analisado (dedupe) e enfileira um novo com a rede certa', async () => {
    const done = await call('analyze_post_url', { url: 'https://www.linkedin.com/feed/update/urn:li:activity:7250000000000000000/' }, u)
    expect(done.structuredContent).toMatchObject({ already_analyzed: true, post_id: liPostId })
    queued.length = 0
    const fresh = await call('analyze_post_url', { url: 'https://www.linkedin.com/feed/update/urn:li:share:7259999999999999999/' }, u)
    expect(fresh.structuredContent).toMatchObject({ already_analyzed: false })
    expect(queued[0]).toMatchObject({ kind: 'analyze', arg: { platform: 'linkedin', url: 'https://www.linkedin.com/feed/update/urn:li:share:7259999999999999999/' } })
  })
})

describe('company por conta própria do LinkedIn', () => {
  it('resolve a company pelo @ da conta linkedin própria', async () => {
    const u2 = await createTestUser({ companyName: 'Outra Multi' })
    created.push(u2.userId)
    await adminSql`insert into public.company_user (company_id, profile_id, role) values (${u.companyId}, ${u2.userId}, 'owner')`
    const ctx = await resolveToolCompany(sql, {
      userId: u2.userId,
      isPlatformAdmin: false,
      company: 'https://www.linkedin.com/in/meu-li/',
      action: 'teste',
      originDetail: null,
    })
    expect(ctx.companyId).toBe(u.companyId)
  })
})

describe('get_workspace', () => {
  it('traz platforms, o perfil do LinkedIn com experiência e rivais por pessoa', async () => {
    const res = await call('get_workspace', {}, u)
    const d = res.structuredContent as any
    expect(d.platforms).toEqual(['instagram', 'linkedin'])
    expect(d.me.display_name).toBe('Gabriel')
    const li = d.me.profiles.find((p: any) => p.platform === 'linkedin')
    expect(li).toMatchObject({ handle: 'meu-li', followers: 4321 })
    expect(li.experience[0]).toMatchObject({ position: 'CEO', company_name: 'Acme' })
    expect(d.me.profiles.find((p: any) => p.platform === 'instagram').experience).toBeUndefined()
    expect(d.rivals).toEqual([
      expect.objectContaining({ display_name: 'Fulano Rival', accounts: [expect.objectContaining({ platform: 'linkedin', handle: 'rival-li' })] }),
    ])
    expect(res.content[0].text).toContain('LinkedIn')
  })
})

describe('pessoas', () => {
  it('list_creators agrupa as contas por pessoa', async () => {
    const res = await call('list_creators', {}, u)
    const list = res.structuredContent.creators as any[]
    const me = list.find((c) => c.kind === 'own')
    expect(me.display_name).toBe('Gabriel')
    expect(me.accounts.map((a: any) => a.platform).sort()).toEqual(['instagram', 'linkedin'])
    expect(me.accounts.find((a: any) => a.platform === 'linkedin').followers).toBe(4321)
    expect(list.find((c) => c.display_name === 'Fulano Rival').accounts).toHaveLength(1)
  })

  it('add_account com URL do LinkedIn cria a conta, ligada à pessoa pelo nome', async () => {
    const ig = await call('add_account', { account: '@pessoa.ig', kind: 'rival' }, u)
    const name = (await call('list_creators', { kind: 'rival' }, u)).structuredContent.creators as any[]
    const person = name.find((c) => c.accounts.some((a: any) => a.handle === 'pessoa.ig'))
    expect(ig.isError).toBeUndefined()
    const res = await call('add_account', { account: 'https://www.linkedin.com/in/Novo-Rival-9/', kind: 'rival', creator: person.display_name }, u)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent).toMatchObject({ account: { handle: 'novo-rival-9', platform: 'linkedin', creator_id: person.id } })
    const after = (await call('list_creators', { kind: 'rival' }, u)).structuredContent.creators as any[]
    expect(after.find((c) => c.id === person.id).accounts.map((a: any) => a.platform).sort()).toEqual(['instagram', 'linkedin'])
  })

  it('add_account: pessoa que já tem a rede → account_exists; segunda own → own_exists', async () => {
    const dup = await call('add_account', { account: 'https://www.linkedin.com/in/outro-9/', kind: 'rival', creator: 'Fulano Rival' }, u)
    expect(dup.errorCode).toBe('account_exists')
    const own = await call('add_account', { account: 'https://www.linkedin.com/in/segundo-own/', kind: 'own' }, u)
    expect(own.errorCode).toBe('own_exists')
    expect(own.content[0].text).toMatch(/^\[own_exists\] /)
  })

  it('link_account_to_creator move a conta para outra pessoa', async () => {
    const mover = await call('add_account', { account: '@rival.ig', kind: 'rival' }, u)
    const id = (mover.structuredContent as any).account.id as string
    const res = await call('link_account_to_creator', { account: id, creator: 'Fulano Rival' }, u)
    expect(res.isError).toBeUndefined()
    const list = (await call('list_creators', {}, u)).structuredContent.creators as any[]
    expect(list.find((c) => c.display_name === 'Fulano Rival').accounts.map((a: any) => a.handle)).toContain('rival.ig')
  })
})

describe('cards por rede', () => {
  it('create_pipeline_card sem platform → invalid_body', async () => {
    const res = await call('create_pipeline_card', { title: 'x', format: 'reel' }, u)
    expect(res.errorCode).toBe('invalid_body')
  })

  it('linkedin + reel → invalid_format; linkedin + text cria o card linkedin', async () => {
    const bad = await call('create_pipeline_card', { title: 'x', platform: 'linkedin', format: 'reel' }, u)
    expect(bad.errorCode).toBe('invalid_format')
    expect(bad.content[0].text).toMatch(/^\[invalid_format\] /)
    expect(bad.structuredContent).toBeUndefined()
    const ok = await call('create_pipeline_card', { title: 'Post LI', platform: 'linkedin', format: 'text', content: { hook: 'g' } }, u)
    expect(ok.structuredContent).toMatchObject({ platform: 'linkedin', format: 'text' })
  })

  it('create_pipeline_cards exige platform em cada item', async () => {
    const res = await call('create_pipeline_cards', { cards: [{ title: 'a', format: 'reel' }] }, u)
    expect(res.errorCode).toBe('invalid_body')
    const ok = await call('create_pipeline_cards', { cards: [{ title: 'a', platform: 'instagram', format: 'reel' }] }, u)
    expect(ok.structuredContent.cards).toHaveLength(1)
  })

  it('adapt_pipeline_card cria o card irmão em outra rede', async () => {
    const base = await call('create_pipeline_card', { title: 'Ideia', platform: 'instagram', format: 'carousel' }, u)
    const id = (base.structuredContent as any).id as string
    const res = await call('adapt_pipeline_card', { card_id: id, platform: 'linkedin', format: 'document' }, u)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent).toMatchObject({ title: 'Ideia', platform: 'linkedin', format: 'document', status: 'idea' })
    const same = await call('adapt_pipeline_card', { card_id: id, platform: 'instagram', format: 'reel' }, u)
    expect(same.errorCode).toBe('invalid_format')
  })

  it('list_pipeline filtra por platform', async () => {
    const res = await call('list_pipeline', { platform: 'linkedin' }, u)
    expect((res.structuredContent.cards as any[]).every((c) => c.platform === 'linkedin')).toBe(true)
  })
})

import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { account, makeCaller, type U } from './helpers.js'
import { TOOLS } from '../../src/mcp/index.js'
import { baseline, card as resultCard, insertPost, ownAccount } from '../results-fixtures.js'

let sql: Sql
let call: ReturnType<typeof makeCaller>
let a: U
let b: U
let postId: string
let redditId: string
const cards: Record<string, string> = {}
const created: string[] = []

async function card(companyId: string, title: string, status: string, format: string, extra: Record<string, unknown> = {}) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into public.pipeline_card (company_id, title, status, format, source_type, source_post_id, source_reddit_post_id, content, origin, origin_detail)
    values (${companyId}, ${title}, ${status}, ${format}, ${(extra.source_type as string) ?? 'free'},
      ${(extra.source_post_id as string) ?? null}, ${(extra.source_reddit_post_id as string) ?? null},
      ${adminSql.json(((extra.content as Record<string, string | string[]>) ?? {}) as never)}, 'mcp', 'Claude')
    returning id`
  return r!.id
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  call = makeCaller(sql)
  a = await createTestUser({ companyName: 'Pipeline A' })
  b = await createTestUser({ companyName: `Pipeline B ${randomUUID().slice(0, 6)}` })
  created.push(a.userId, b.userId)
  const rival = await account(a.companyId, 'rival', 'rivalx')
  const [p] = await adminSql<{ id: string }[]>`
    insert into public.post (company_id, account_id, external_id, format, posted_at, views, likes, comments)
    values (${a.companyId}, ${rival}, ${randomUUID()}, 'reel', now() - interval '2 days', 4321, 10, 2) returning id`
  postId = p!.id
  await adminSql`
    insert into public.post_analysis (company_id, post_id, model, topic, spoken_hook, transcript)
    values (${a.companyId}, ${postId}, 'm', 'Tema do rival', 'Hook do rival', 'transcrição longa')`
  const [s] = await adminSql<{ id: string }[]>`insert into public.subreddit (company_id, name, origin) values (${a.companyId}, 'growth', 'web') returning id`
  const [r] = await adminSql<{ id: string }[]>`
    insert into public.reddit_post (company_id, subreddit_id, external_id, title, body, score, num_comments, url, posted_at)
    values (${a.companyId}, ${s!.id}, ${randomUUID()}, 'Título reddit', ${'y'.repeat(500)}, 77, 5, 'https://reddit.com/r', now()) returning id`
  redditId = r!.id

  cards.idea1 = await card(a.companyId, 'Ideia 1', 'idea', 'reel')
  cards.idea2 = await card(a.companyId, 'Ideia 2', 'idea', 'carousel')
  cards.script = await card(a.companyId, 'Roteiro', 'script', 'reel', {
    source_type: 'rival',
    source_post_id: postId,
    content: { spoken_hook: 'oi', on_screen_hook: 'x', beats: ['a'], cta: 'c', recording_notes: 'n' },
  })
  cards.reddit = await card(a.companyId, 'Do reddit', 'ready', 'reel', { source_type: 'reddit', source_reddit_post_id: redditId })
  cards.b = await card(b.companyId, 'Card do B', 'idea', 'reel')
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('list_pipeline', () => {
  it('lista sem content, filtra por status e formato e pagina', async () => {
    const all = await call('list_pipeline', {}, a)
    expect(all.isError).toBeUndefined()
    const list = all.structuredContent.cards as Record<string, any>[]
    expect(list).toHaveLength(4)
    expect(list.every((c) => !('content' in c))).toBe(true)
    expect(list.at(-1)!.id).toBe(cards.idea1)
    expect(list.find((c) => c.id === cards.script)).toMatchObject({
      title: 'Roteiro', status: 'script', format: 'reel', source_type: 'rival', origin: 'mcp', origin_detail: 'Claude',
    })
    expect(list[0]!.updated_at).toMatch(/-03:00$/)

    const ideas = await call('list_pipeline', { status: 'idea' }, a)
    expect((ideas.structuredContent.cards as { id: string }[]).map((c) => c.id).sort()).toEqual([cards.idea1, cards.idea2].sort())
    const li = await call('list_pipeline', { platform: 'linkedin' }, a)
    expect(li.structuredContent.cards).toEqual([])
    const ig = await call('list_pipeline', { platform: 'instagram' }, a)
    expect(ig.structuredContent.cards).toHaveLength(4)
    expect((ig.structuredContent.cards as { platform: string }[]).every((c) => c.platform === 'instagram')).toBe(true)
    const car = await call('list_pipeline', { format: 'carousel' }, a)
    expect((car.structuredContent.cards as { id: string }[]).map((c) => c.id)).toEqual([cards.idea2])

    const p1 = await call('list_pipeline', { limit: 3 }, a)
    const cur = p1.structuredContent.next_cursor as string
    expect(cur).toBeTruthy()
    const p2 = await call('list_pipeline', { limit: 3, cursor: cur }, a)
    expect((p2.structuredContent.cards as unknown[]).length).toBe(1)
    expect(p2.structuredContent.next_cursor).toBeNull()
  })

  it('só os cards da própria company', async () => {
    const res = await call('list_pipeline', {}, b)
    expect((res.structuredContent.cards as { id: string }[]).map((c) => c.id)).toEqual([cards.b])
  })
})

describe('calendário (planned_for)', () => {
  it('create e update gravam planned_for; list_pipeline filtra pelo período em ordem de data', async () => {
    const mk = async (title: string, planned?: string) =>
      (await call('create_pipeline_card', { title, platform: 'instagram', format: 'reel', ...(planned ? { planned_for: planned } : {}) }, a))
        .structuredContent as any
    const c1 = await mk('Cal seg', '2031-03-03T09:00:00-03:00')
    const c2 = await mk('Cal qua', '2031-03-05T18:00:00-03:00')
    const c3 = await mk('Cal fora', '2031-04-01T09:00:00-03:00')
    const c4 = await mk('Cal sem data')
    expect(c1.planned_for).toBe('2031-03-03T09:00:00-03:00')
    expect(c4.planned_for).toBeNull()

    const upd = await call('update_pipeline_card', { card_id: c4.id, planned_for: '2031-03-04T12:00:00-03:00' }, a)
    expect((upd.structuredContent as any).planned_for).toBe('2031-03-04T12:00:00-03:00')

    const res = await call('list_pipeline', { planned_from: '2031-03-01', planned_to: '2031-03-08' }, a)
    const cards = (res.structuredContent as any).cards as any[]
    expect(cards.map((c) => c.title)).toEqual(['Cal seg', 'Cal sem data', 'Cal qua'])
    expect(res.content[0].text).toContain('03/03 09:00')

    const off = await call('update_pipeline_card', { card_id: c3.id, planned_for: null }, a)
    expect((off.structuredContent as any).planned_for).toBeNull()

    const bad = await call('update_pipeline_card', { card_id: c2.id, planned_for: 'amanhã' }, a)
    expect(bad.isError).toBe(true)
  })

  it('reel e carrossel aceitam caption', async () => {
    const r = await call('create_pipeline_card', { title: 'Com legenda', platform: 'instagram', format: 'reel', content: { caption: 'Legenda curta.' } }, a)
    expect((r.structuredContent as any).content.caption).toBe('Legenda curta.')
  })
})

describe('get_pipeline_card', () => {
  it('traz o content e o resumo do post de origem (sem transcrição)', async () => {
    const res = await call('get_pipeline_card', { card_id: cards.script }, a)
    expect(res.isError).toBeUndefined()
    const d = res.structuredContent as Record<string, any>
    expect(d.content.spoken_hook).toBe('oi')
    expect(d.source_post).toMatchObject({ id: postId, account_handle: 'rivalx', views: 4321, topic: 'Tema do rival', spoken_hook: 'Hook do rival' })
    expect(d.source_post.transcript).toBeUndefined()
    expect(d.source_reddit_post).toBeNull()
    expect(res.content[0].text).toContain('Tema do rival')
  })

  it('traz o resumo do Reddit de origem com trecho de até 300 caracteres', async () => {
    const res = await call('get_pipeline_card', { card_id: cards.reddit }, a)
    const d = res.structuredContent as Record<string, any>
    expect(d.source_post).toBeNull()
    expect(d.source_reddit_post).toMatchObject({ id: redditId, title: 'Título reddit', subreddit: 'growth', score: 77 })
    expect(d.source_reddit_post.snippet).toHaveLength(300)
  })

  it('card de outra company ou inválido → not_found', async () => {
    expect((await call('get_pipeline_card', { card_id: cards.b }, a))._meta?.code).toBe('not_found')
    expect((await call('get_pipeline_card', { card_id: 'nao-uuid' }, a))._meta?.code).toBe('not_found')
    expect((await call('get_pipeline_card', { card_id: randomUUID() }, a))._meta?.code).toBe('not_found')
  })
})

describe('pesquisa e variações', () => {
  it('research só com espaços: has_research false no create, no get e no list; update_pipeline_card não é idempotentHint', async () => {
    const mk = await call('create_pipeline_card', { title: 'Vazio', platform: 'instagram', format: 'reel', research: '   ' }, a)
    expect(mk.structuredContent).toMatchObject({ has_research: false, research: '' })
    const id = mk.structuredContent.id as string
    const got = await call('get_pipeline_card', { card_id: id }, a)
    expect(got.structuredContent).toMatchObject({ has_research: false })
    const list = await call('list_pipeline', { limit: 50 }, a)
    expect((list.structuredContent.cards as Record<string, any>[]).find((c) => c.id === id)).toMatchObject({ has_research: false })
    // SQL: linha com espaços gravada por fora também conta como sem pesquisa
    await adminSql`update public.pipeline_card set research = '  ' where id = ${id}`
    const got2 = await call('get_pipeline_card', { card_id: id }, a)
    expect(got2.structuredContent).toMatchObject({ has_research: false })
    const list2 = await call('list_pipeline', { limit: 50 }, a)
    expect((list2.structuredContent.cards as Record<string, any>[]).find((c) => c.id === id)).toMatchObject({ has_research: false })
    expect(TOOLS.find((t) => t.name === 'update_pipeline_card')!.annotations.idempotentHint).toBeFalsy()
  })

  it('create com research e parent_card_id; update só acrescenta com append_research', async () => {
    const parent = await call(
      'create_pipeline_card',
      { title: 'Pai', platform: 'instagram', format: 'reel', research: '## Fatos\n- a' },
      a,
    )
    expect(parent.isError).toBeUndefined()
    expect(parent.structuredContent).toMatchObject({ research: '## Fatos\n- a', parent_card_id: null, has_research: true })
    const pid = parent.structuredContent.id as string

    const child = await call(
      'create_pipeline_card',
      { title: 'Variação', platform: 'instagram', format: 'reel', parent_card_id: pid },
      a,
    )
    expect(child.structuredContent).toMatchObject({ research: '', parent_card_id: pid, has_research: false })
    const cid = child.structuredContent.id as string

    const u1 = await call('update_pipeline_card', { card_id: cid, append_research: 'um' }, a)
    expect(u1.structuredContent.research).toBe('um')
    const u2 = await call('update_pipeline_card', { card_id: cid, append_research: 'dois' }, a)
    expect(u2.structuredContent.research).toBe('um\n\n---\n\ndois')

    // o MCP não aceita `research` no update: o campo nem existe no schema (é descartado)
    const upd = await call('update_pipeline_card', { card_id: cid, research: 'x' } as never, a)
    expect(upd.structuredContent?.research ?? '').toBe('um\n\n---\n\ndois')
    expect((await call('get_pipeline_card', { card_id: cid }, a)).structuredContent.research).toBe('um\n\n---\n\ndois')

    const got = await call('get_pipeline_card', { card_id: pid }, a)
    const d = got.structuredContent as Record<string, any>
    expect(d.research).toBe('## Fatos\n- a')
    expect(d.children).toEqual([{ id: cid, title: 'Variação', status: 'idea' }])
    expect(got.content[0].text).toContain('## Fatos')
    expect(got.content[0].text).toContain('Variações: 1')

    const gotChild = await call('get_pipeline_card', { card_id: cid }, a)
    expect(gotChild.structuredContent).toMatchObject({ parent_card_id: pid, children: [] })
    const noRes = await call('get_pipeline_card', { card_id: cards.idea1 }, a)
    expect(noRes.content[0].text).toContain('Sem pesquisa.')
    expect(noRes.content[0].text).toContain('Variações: 0')

    const list = await call('list_pipeline', { limit: 50 }, a)
    const items = list.structuredContent.cards as Record<string, any>[]
    expect(items.find((c) => c.id === pid)).toMatchObject({ has_research: true, parent_card_id: null })
    expect(items.find((c) => c.id === cid)).toMatchObject({ has_research: true, parent_card_id: pid })
    expect(items.find((c) => c.id === cards.idea1)).toMatchObject({ has_research: false })
  })

  it('parent_card_id de outra company → not_found', async () => {
    const res = await call(
      'create_pipeline_card',
      { title: 'X', platform: 'instagram', format: 'reel', parent_card_id: cards.b },
      a,
    )
    expect(res._meta?.code).toBe('not_found')
  })
})

// A — ciclo de aprendizado: resultado do post publicado nos cards.
describe('resultado do card', () => {
  let r: U
  const ids: Record<string, string> = {}

  beforeAll(async () => {
    r = await createTestUser({ companyName: `Resultado ${randomUUID().slice(0, 6)}` })
    created.push(r.userId)
    const ig = await ownAccount(r.companyId, 'instagram')
    await baseline(r.companyId, ig)
    ids.ig = await resultCard(r.companyId, { title: 'IG medido', publishedPostId: await insertPost(r.companyId, ig, 'instagram', 20, 12300) })
    ids.fresh = await resultCard(r.companyId, { title: 'IG novo', publishedPostId: await insertPost(r.companyId, ig, 'instagram', 3, 800) })
    ids.idea = await resultCard(r.companyId, { title: 'Só ideia', status: 'idea' })
    const li = await ownAccount(r.companyId, 'linkedin')
    await baseline(r.companyId, li, 'linkedin')
    ids.li = await resultCard(r.companyId, { title: 'LI medido', platform: 'linkedin', publishedPostId: await insertPost(r.companyId, li, 'linkedin', 20, 230) })
    const li2 = await ownAccount((await (async () => {
      const x = await createTestUser({ companyName: `Sem base ${randomUUID().slice(0, 6)}` })
      created.push(x.userId)
      ids.noBaseCompany = x.companyId
      ids.noBaseUser = x.userId
      return x
    })()).companyId, 'instagram')
    ids.noBase = await resultCard(ids.noBaseCompany!, { title: 'Sem base', publishedPostId: await insertPost(ids.noBaseCompany!, li2, 'instagram', 20, 500) })
  })

  it('list_pipeline traz result e a linha "rendeu"', async () => {
    const res = await call('list_pipeline', { limit: 50 }, r)
    const list = res.structuredContent.cards as Record<string, any>[]
    expect(list.find((c) => c.id === ids.idea)!.result).toBeNull()
    const ig = list.find((c) => c.id === ids.ig)!
    expect(ig.result).toMatchObject({ score_metric: 'views', views: 12300, maturing: false, outlier_tier: 'viral' })
    expect(ig.result.outlier_score).toBeCloseTo(12.3)
    const text = res.content[0].text
    expect(text).toContain('IG medido (instagram/reel, fonte free, id ' + ids.ig + ') · rendeu 12,3× viral (12.300 views)')
    expect(text).toContain('LI medido')
    expect(text).toMatch(/LI medido .* · rendeu [\d,]+× \w+ \(230 de engajamento\)/)
    expect(text).toMatch(/IG novo .* · rendeu [\d,]+× medindo \(800 views\)/)
  })

  it('get_pipeline_card: linha Resultado e aviso de que ainda mede', async () => {
    const fresh = await call('get_pipeline_card', { card_id: ids.fresh }, r)
    expect(fresh.structuredContent.result).toMatchObject({ maturing: true })
    expect(fresh.content[0].text).toContain('Resultado: ')
    expect(fresh.content[0].text).toContain('O post tem 3 dias: o número ainda sobe.')
    const li = await call('get_pipeline_card', { card_id: ids.li }, r)
    expect(li.structuredContent.result).toMatchObject({ score_metric: 'engagement', metric_value: 230 })
    expect(li.content[0].text).not.toContain('views)')
  })

  it('post sem base de comparação: sem multiplicador', async () => {
    const u = { userId: ids.noBaseUser!, companyId: ids.noBaseCompany! }
    const got = await call('get_pipeline_card', { card_id: ids.noBase }, u)
    expect(got.structuredContent.result).toMatchObject({ outlier_score: null, outlier_tier: null })
    expect(got.content[0].text).toContain('rendeu sem multiplicador (500 views)')
  })

  it('update_pipeline_card segue com a saída de antes (sem result)', async () => {
    const res = await call('update_pipeline_card', { card_id: ids.idea, title: 'Só ideia 2' }, r)
    expect(res.isError).toBeUndefined()
    expect('result' in res.structuredContent).toBe(false)
  })
})

describe('get_pipeline_results', () => {
  let r: U
  let empty: U

  beforeAll(async () => {
    r = await createTestUser({ companyName: `Resultados MCP ${randomUUID().slice(0, 6)}` })
    empty = await createTestUser({ companyName: `Resultados vazio ${randomUUID().slice(0, 6)}` })
    created.push(r.userId, empty.userId)
    const ig = await ownAccount(r.companyId, 'instagram')
    await baseline(r.companyId, ig)
    await resultCard(r.companyId, { title: 'IG', sourceType: 'research', publishedPostId: await insertPost(r.companyId, ig, 'instagram', 20, 3000) })
    await resultCard(r.companyId, { title: 'IG sem post' })
    const li = await ownAccount(r.companyId, 'linkedin')
    await baseline(r.companyId, li, 'linkedin')
    await resultCard(r.companyId, { title: 'LI', platform: 'linkedin', publishedPostId: await insertPost(r.companyId, li, 'linkedin', 20, 500) })
  })

  it('sem platform mistura as redes e avisa; com platform filtra', async () => {
    const all = await call('get_pipeline_results', {}, r)
    expect(all.isError).toBeUndefined()
    expect(all.structuredContent).toMatchObject({ platform: null, period_days: 90, totals: { published: 3, measured: 2, unlinked: 1 } })
    const text = all.content[0].text
    expect(text).toContain('3 cards publicados em 90 dias (2 medidos, 0 medindo, 1 sem post ligado — ligue com `update_pipeline_card` e `published_post_id`).')
    expect(text).toContain('juntos')
    expect(text).toContain('Por fonte:')
    expect(text).toMatch(/- Pesquisa do dia: 1 posts?, mediana 3,0×, 1 de 1 ≥2× \(amostra pequena\)/)

    const ig = await call('get_pipeline_results', { platform: 'instagram', period_days: 30 }, r)
    expect(ig.structuredContent).toMatchObject({ platform: 'instagram', period_days: 30, totals: { published: 2 } })
    expect(ig.content[0].text).not.toContain('juntos')
  })

  it('period_days fora da faixa é invalid_body', async () => {
    const res = await call('get_pipeline_results', { period_days: 6 }, r)
    expect(res.isError).toBe(true)
    expect(res.errorCode).toBe('invalid_body')
  })

  it('sem nenhum medido, a frase de "ainda não há"', async () => {
    const res = await call('get_pipeline_results', {}, empty)
    expect(res.content[0].text).toContain('Ainda não há card publicado medido; ligue os posts aos cards e volte depois de 14 dias.')
  })

  it('é leitura', () => {
    expect(TOOLS.find((t) => t.name === 'get_pipeline_results')!.annotations).toMatchObject({ readOnlyHint: true, idempotentHint: true })
  })
})

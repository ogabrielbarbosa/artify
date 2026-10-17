import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers, creatorFor } from '@repo/db/testing'
import type { ActionDeps, AiPort, JobsPort } from '../../src/index.js'
import { decodeCursor, encodeCursor, runTool, TOOLS, type ToolContext } from '../../src/mcp/index.js'
import type { TestToolResult } from './helpers.js'

type U = { userId: string; companyId: string }

let sql: Sql
let deps: ActionDeps
let a: U
let b: U
const created: string[] = []

// Leitura não enfileira: um port que falha se for chamado.
const noJobs = new Proxy({} as JobsPort, {
  get: () => () => Promise.reject(new Error('tool de leitura não enfileira')),
})

const DIM = 1536
const unit = (i: number) => Array.from({ length: DIM }, (_, k) => (k === i ? 1 : 0))
const vec = (v: number[]) => `[${v.join(',')}]`
const fakeAi: AiPort = { embed: async () => unit(0) }

const tool = (name: string) => {
  const def = TOOLS.find((t) => t.name === name)
  if (!def) throw new Error(`tool ${name} não existe`)
  return def
}

const tc = (u: U, over: Partial<ToolContext> = {}): ToolContext => ({
  deps,
  userId: u.userId,
  isPlatformAdmin: false,
  clientName: 'Claude',
  clientId: randomUUID(),
  ...over,
})

async function call(name: string, args: Record<string, unknown>, u: U, over: Partial<ToolContext> = {}) {
  const def = tool(name)
  const res = await runTool(def, args, tc(u, over))
  if (!res.isError) expect(def.output.safeParse(res.structuredContent).success).toBe(true)
  return res as unknown as TestToolResult
}

async function account(companyId: string, kind: 'own' | 'rival' | 'reference', handle: string) {
  const [row] = await adminSql<{ id: string }[]>`
    insert into public.account (company_id, creator_id, kind, handle, origin)
    values (${companyId}, ${await creatorFor(companyId, kind)}, ${kind}, ${handle}, 'web') returning id`
  return row!.id
}

type PostOpts = {
  daysAgo: number
  views: number | null
  likes?: number | null
  comments?: number | null
  format?: 'reel' | 'carousel' | 'image'
  code?: string
  status?: 'pending' | 'done' | 'failed'
}

async function post(companyId: string, accountId: string, o: PostOpts) {
  const code = o.code ?? `C${randomUUID().slice(0, 10)}`
  const [row] = await adminSql<{ id: string }[]>`
    insert into public.post (company_id, account_id, external_id, format, url, posted_at, views, likes, comments, analysis_status, caption)
    values (${companyId}, ${accountId}, ${code}, ${o.format ?? 'reel'}, ${`https://www.instagram.com/reel/${code}/`},
            now() - make_interval(days => ${o.daysAgo}), ${o.views}, ${o.likes === undefined ? 10 : o.likes},
            ${o.comments === undefined ? 2 : o.comments}, ${o.status ?? 'done'}, ${'legenda ' + code})
    returning id`
  return row!.id
}

// Cenário da company A:
// @fulano (rival): 5 posts de 100 views, depois 600 (viral 6x), 250 carrossel (hit 2,5x),
//   120 (1,2x), 100 (1x), 30 (0,3x, curtidas ocultas) — todos nos últimos 10 dias.
// @eu (own): 5 posts de 100 há ~50 dias, um viral de 1000 há 45 dias (fora dos 30) e um hit de 300 há 2 dias.
const P: Record<string, string> = {}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  deps = { sql, jobs: noJobs }
  a = await createTestUser({ companyName: 'Posts A' })
  b = await createTestUser({ companyName: 'Posts B' })
  created.push(a.userId, b.userId)

  const fulano = await account(a.companyId, 'rival', 'fulano')
  for (let i = 0; i < 5; i++) P[`base${i}`] = await post(a.companyId, fulano, { daysAgo: 10 - i, views: 100 })
  P.viral = await post(a.companyId, fulano, { daysAgo: 5, views: 600, likes: 80, code: 'CODEVIRAL' })
  P.hit = await post(a.companyId, fulano, { daysAgo: 4, views: 250, format: 'carousel' })
  P.p120 = await post(a.companyId, fulano, { daysAgo: 3, views: 120 })
  P.p100 = await post(a.companyId, fulano, { daysAgo: 2, views: 100 })
  P.low = await post(a.companyId, fulano, { daysAgo: 1, views: 30, likes: null })

  const eu = await account(a.companyId, 'own', 'eu')
  for (let i = 0; i < 5; i++) await post(a.companyId, eu, { daysAgo: 50 - i, views: 100 })
  P.oldViral = await post(a.companyId, eu, { daysAgo: 45, views: 1000 })
  P.ownHit = await post(a.companyId, eu, { daysAgo: 2, views: 300 })

  // Análises: duas versões do viral (a mais recente vale), slides no carrossel.
  await adminSql`
    insert into public.post_analysis (company_id, post_id, model, topic, spoken_hook, transcript, created_at, embedding)
    values (${a.companyId}, ${P.viral}, 'gemini-velho', 'tema velho', 'hook velho', 'transcrição velha', now() - interval '1 day', null),
           (${a.companyId}, ${P.viral}, 'gemini-novo', 'Preço de clareamento', 'Ninguém te conta isso', 'transcrição completa', now(), ${vec(unit(0))}::extensions.vector)`
  await adminSql`
    insert into public.post_analysis (company_id, post_id, model, topic, slides, embedding)
    values (${a.companyId}, ${P.hit}, 'gemini-novo', 'Carrossel de dicas',
            ${adminSql.json([{ index: 1, text: 'Slide um', role: 'hook' }, { index: 2, text: 'Slide dois', role: 'valor' }])},
            ${vec(unit(1))}::extensions.vector)`
  await adminSql`
    insert into public.post_snapshot (company_id, post_id, captured_at, views, likes, comments)
    values (${a.companyId}, ${P.viral}, now() - interval '4 days', 300, 40, 1),
           (${a.companyId}, ${P.viral}, now() - interval '1 day', 600, null, 5)`

  // Company B: um post com análise e embedding, que A nunca pode ver.
  const ciclano = await account(b.companyId, 'rival', 'ciclano')
  P.foreign = await post(b.companyId, ciclano, { daysAgo: 1, views: 999, code: 'CODEDOB' })
  await adminSql`
    insert into public.post_analysis (company_id, post_id, model, topic, embedding)
    values (${b.companyId}, ${P.foreign}, 'gemini-novo', 'segredo', ${vec(unit(0))}::extensions.vector)`
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

type Summary = {
  id: string
  account_handle: string
  outlier_score: number | null
  outlier_tier: string | null
  likes: number | null
  likes_null_reason: string | null
  views: number | null
  views_null_reason: string | null
  topic: string | null
  spoken_hook: string | null
  posted_at: string | null
}
const posts = (res: { structuredContent: Record<string, unknown> }) => res.structuredContent.posts as Summary[]

describe('cursor', () => {
  it('é base64url opaco e ida e volta preserva o valor; lixo → invalid_body', () => {
    const c = encodeCursor({ s: 'outlier', k: '6', t: '2026-10-10 12:00:00+00', id: 'x' })
    expect(c).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(decodeCursor(c)).toEqual({ s: 'outlier', k: '6', t: '2026-10-10 12:00:00+00', id: 'x' })
    expect(() => decodeCursor('não é cursor')).toThrow(/invalid_body/)
  })
})

describe('list_posts', () => {
  it('list_posts filtra por account (@) e ordena por outlier com cursor estável', async () => {
    const all = await call('list_posts', { account: '@FULANO', sort: 'outlier', limit: 50 }, a)
    expect(all.isError).toBeUndefined()
    const ids = posts(all).map((p) => p.id)
    expect(ids).toHaveLength(10)
    expect(posts(all).every((p) => p.account_handle === 'fulano')).toBe(true)
    expect(ids.slice(0, 5)).toEqual([P.viral, P.hit, P.p120, P.p100, P.low])
    expect(posts(all)[0]!.outlier_score).toBeCloseTo(6)
    expect(posts(all)[0]!.outlier_tier).toBe('viral')
    // Sem score (menos de 5 anteriores) vão por último, do mais recente ao mais antigo.
    expect(ids.slice(5)).toEqual([P.base4, P.base3, P.base2, P.base1, P.base0])
    expect(all.structuredContent.next_cursor).toBeNull()

    // Paginado de 3 em 3 dá a mesma sequência.
    const paged: string[] = []
    let cursor: string | null = null
    let first: string | null = null
    do {
      const res = await call('list_posts', { account: 'fulano', sort: 'outlier', limit: 3, ...(cursor ? { cursor } : {}) }, a)
      expect(res.isError).toBeUndefined()
      paged.push(...posts(res).map((p) => p.id))
      cursor = res.structuredContent.next_cursor as string | null
      if (!first) first = cursor
    } while (cursor)
    expect(paged).toEqual(ids)

    // Estável: um post novo no topo depois da 1ª página não desloca a 2ª.
    const extra = await post(a.companyId, (await adminSql`select id from account where company_id = ${a.companyId} and handle = 'fulano'`)[0]!.id, {
      daysAgo: 0,
      views: 5000,
    })
    const page2 = await call('list_posts', { account: 'fulano', sort: 'outlier', limit: 3, cursor: first }, a)
    expect(posts(page2).map((p) => p.id)).toEqual(ids.slice(3, 6))
    await adminSql`delete from post where id = ${extra}`

    // Cursor de outra ordenação ou adulterado → invalid_body.
    const wrongSort = await call('list_posts', { account: 'fulano', sort: 'views', cursor: first }, a)
    expect(wrongSort._meta).toMatchObject({ code: 'invalid_body' })
    const junk = await call('list_posts', { cursor: 'xxx' }, a)
    expect(junk._meta).toMatchObject({ code: 'invalid_body' })

    expect(all.content[0].text).toMatch(/@fulano/)
  })

  it('list_posts devolve likes null com null_reason hidden_by_account', async () => {
    const res = await call('list_posts', { account: 'fulano', sort: 'recent', limit: 1 }, a)
    const [p] = posts(res)
    expect(p!.id).toBe(P.low)
    expect(p).toMatchObject({ likes: null, likes_null_reason: 'hidden_by_account', views: 30, views_null_reason: null })
    expect(p!.posted_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/)
  })

  it('topic e spoken_hook da análise mais recente; carrossel usa o slide 1', async () => {
    const res = await call('list_posts', { account: 'fulano', sort: 'views', limit: 2 }, a)
    const [viral, hit] = posts(res)
    expect(viral).toMatchObject({ id: P.viral, topic: 'Preço de clareamento', spoken_hook: 'Ninguém te conta isso' })
    expect(hit).toMatchObject({ id: P.hit, topic: 'Carrossel de dicas', spoken_hook: 'Slide um' })
    expect(viral).not.toHaveProperty('transcript')
  })

  it('filtros kind, format, outlier_tier, since/until; nunca posts de outra company', async () => {
    const own = await call('list_posts', { kind: 'own', limit: 50 }, a)
    expect(posts(own).every((p) => p.account_handle === 'eu')).toBe(true)
    const carousels = await call('list_posts', { format: 'carousel' }, a)
    expect(posts(carousels).map((p) => p.id)).toEqual([P.hit])
    const viral = await call('list_posts', { outlier_tier: 'viral' }, a)
    expect(posts(viral).map((p) => p.id).sort()).toEqual([P.viral, P.oldViral].sort())
    const since = new Date(Date.now() - 2.5 * 86_400_000).toISOString()
    const recent = await call('list_posts', { since, kind: 'rival' }, a)
    expect(posts(recent).map((p) => p.id)).toEqual([P.low, P.p100])
    const until = await call('list_posts', { until: new Date(Date.now() - 40 * 86_400_000).toISOString(), limit: 50 }, a)
    expect(posts(until)).toHaveLength(6)
    const everything = await call('list_posts', { limit: 50 }, a)
    expect(posts(everything).map((p) => p.id)).not.toContain(P.foreign)
    const other = await call('list_posts', { account: 'ciclano' }, a)
    expect(other._meta).toMatchObject({ code: 'not_found' })
  })

  it('limit acima de 50 → invalid_body', async () => {
    const res = await call('list_posts', { limit: 51 }, a)
    expect(res._meta).toMatchObject({ code: 'invalid_body' })
  })
})

describe('get_post', () => {
  it('por id: snapshots, baseline_median, legenda e análise completa da mais recente', async () => {
    const res = await call('get_post', { post_id: P.viral }, a)
    expect(res.isError).toBeUndefined()
    const d = res.structuredContent as Record<string, any>
    expect(d).toMatchObject({
      id: P.viral,
      account_handle: 'fulano',
      caption: 'legenda CODEVIRAL',
      views: 600,
      likes: 80,
      outlier_tier: 'viral',
      baseline_median: 100,
    })
    expect(d.snapshots).toHaveLength(2)
    expect(d.snapshots[0]).toMatchObject({ views: 300, likes: 40 })
    expect(d.snapshots[1]).toMatchObject({ views: 600, likes: null, likes_null_reason: 'hidden_by_account' })
    expect(d.snapshots[0].captured_at).toMatch(/-03:00$/)
    expect(d.analysis).toMatchObject({
      model: 'gemini-novo',
      topic: 'Preço de clareamento',
      spoken_hook: 'Ninguém te conta isso',
      transcript: 'transcrição completa',
    })
    expect(d.analysis).not.toHaveProperty('embedding')
    expect(res.content[0].text).toMatch(/@fulano/)
  })

  it('por url (qualquer forma do link do post) → o mesmo post', async () => {
    const res = await call('get_post', { url: 'https://instagram.com/p/CODEVIRAL?igsh=abc' }, a)
    expect(res.structuredContent).toMatchObject({ id: P.viral })
  })

  it('get_post por url share do LinkedIn acha o post guardado com o id de atividade', async () => {
    const [acc] = await adminSql<{ id: string }[]>`
      insert into public.account (company_id, creator_id, platform, kind, handle, origin)
      values (${a.companyId}, ${await creatorFor(a.companyId, 'reference')}, 'linkedin', 'reference', 'li-share', 'web') returning id`
    const [row] = await adminSql<{ id: string }[]>`
      insert into public.post (company_id, account_id, platform, external_id, format, url, posted_at, analysis_status)
      values (${a.companyId}, ${acc!.id}, 'linkedin', '730000000000000008', 'text',
        'https://www.linkedin.com/feed/update/urn:li:share:7322222222222228/', now(), 'done') returning id`
    const res = await call('get_post', { url: 'https://www.linkedin.com/feed/update/urn:li:share:7322222222222228/' }, a)
    expect(res.structuredContent).toMatchObject({ id: row!.id })
  })

  it('get_post por url de post inexistente → not_found sugerindo analyze_post_url', async () => {
    const res = await call('get_post', { url: 'https://www.instagram.com/reel/NAOEXISTE/' }, a)
    expect(res.isError).toBe(true)
    expect(res._meta).toMatchObject({ code: 'not_found' })
    expect(res.content[0].text).toContain('analyze_post_url')
    const invalid = await call('get_post', { url: 'https://example.com/x' }, a)
    expect(invalid._meta).toMatchObject({ code: 'invalid_url' })
  })

  it('get_post de post de outra company → not_found', async () => {
    for (const args of [{ post_id: P.foreign }, { url: 'https://www.instagram.com/p/CODEDOB/' }, { post_id: 'nao-uuid' }]) {
      const res = await call('get_post', args, a)
      expect(res.isError).toBe(true)
      expect(res._meta).toMatchObject({ code: 'not_found' })
      expect(JSON.stringify(res)).not.toContain('segredo')
    }
  })

  it('sem post_id nem url → invalid_body', async () => {
    const res = await call('get_post', {}, a)
    expect(res._meta).toMatchObject({ code: 'invalid_body' })
  })
})

describe('search_posts', () => {
  it('sem Gemini → not_configured', async () => {
    const res = await call('search_posts', { query: 'clareamento' }, a)
    expect(res.isError).toBe(true)
    expect(res._meta).toMatchObject({ code: 'not_configured' })
  })

  it('com ai: resumo do post + similarity, só da company', async () => {
    const res = await call('search_posts', { query: 'clareamento', limit: 5 }, a, { deps: { sql, jobs: noJobs, ai: fakeAi } })
    expect(res.isError).toBeUndefined()
    const list = res.structuredContent.posts as (Summary & { similarity: number })[]
    expect(list.map((p) => p.id)).toEqual([P.viral, P.hit])
    expect(list[0]!.similarity).toBeCloseTo(1)
    expect(list[0]!.topic).toBe('Preço de clareamento')
    const own = await call('search_posts', { query: 'x', kind: 'own' }, a, { deps: { sql, jobs: noJobs, ai: fakeAi } })
    expect(own.structuredContent.posts).toEqual([])
  })
})

describe('top_outliers', () => {
  it('top_outliers kind all, min_tier hit traz viral e hit dos últimos 30 dias', async () => {
    const res = await call('top_outliers', {}, a)
    expect(res.isError).toBeUndefined()
    expect(posts(res).map((p) => p.id)).toEqual([P.viral, P.ownHit, P.hit])
    expect(res.content[0].text).toMatch(/1 viral/)
    expect(res.content[0].text).toMatch(/2 hit/)
  })

  it('kind, min_tier e period_days mudam o recorte', async () => {
    const rival = await call('top_outliers', { kind: 'rival', min_tier: 'viral' }, a)
    expect(posts(rival).map((p) => p.id)).toEqual([P.viral])
    const own = await call('top_outliers', { kind: 'own', period_days: 60 }, a)
    expect(posts(own).map((p) => p.id)).toEqual([P.oldViral, P.ownHit])
    const above = await call('top_outliers', { kind: 'rival', min_tier: 'average', limit: 3 }, a)
    expect(posts(above).map((p) => p.id)).toEqual([P.viral, P.hit, P.p120])
  })
})

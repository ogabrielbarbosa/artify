import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { account, makeCaller, type U } from './helpers.js'

// Curva do post (C1): `get_post.growth` e `list_posts` com `at_day`.
// Cenário próprio (company "Curva A"), conta @curva_eu no Instagram:
// - 5 anteriores (40–36 dias): dia 1 = 100..500 views, dia 3 = 0 views.
// - alvo (35 dias): dia 1 = 1200, dia 3 = 450, dia 14 com views nulas, sem coleta nos dias 7 e 28.
// - recente (2 dias): dia 1 = 80.

let sql: Sql
let call: ReturnType<typeof makeCaller>
let a: U
let b: U
const created: string[] = []
let eu: string
let alvo: string
let recente: string
const anteriores: string[] = []

async function post(companyId: string, accountId: string, daysAgo: number) {
  const code = `G${randomUUID().slice(0, 10)}`
  const [row] = await adminSql<{ id: string }[]>`
    insert into public.post (company_id, account_id, external_id, format, url, posted_at, views, likes, comments, analysis_status)
    values (${companyId}, ${accountId}, ${code}, 'reel', ${`https://www.instagram.com/reel/${code}/`},
            now() - make_interval(days => ${daysAgo}), 0, 1, 1, 'done')
    returning id`
  return row!.id
}

async function snap(companyId: string, postId: string, hours: number, views: number | null) {
  await adminSql`
    insert into public.post_snapshot (company_id, post_id, captured_at, views, likes, comments)
    select ${companyId}, id, posted_at + make_interval(hours => ${hours}), ${views}, 1, 1
    from public.post where id = ${postId}`
}

type Point = Record<string, unknown> & { day: number }
const growthOf = (res: { structuredContent: Record<string, unknown> }) =>
  (res.structuredContent.growth as { metric: string; points: Point[] })

beforeAll(async () => {
  sql = createSql(databaseUrl)
  call = makeCaller(sql)
  a = await createTestUser({ companyName: 'Curva A' })
  b = await createTestUser({ companyName: 'Curva B' })
  created.push(a.userId, b.userId)

  eu = await account(a.companyId, 'own', `curva_eu_${a.userId.slice(0, 6)}`)
  for (let i = 0; i < 5; i++) {
    const id = await post(a.companyId, eu, 40 - i)
    await snap(a.companyId, id, 23, (i + 1) * 100)
    await snap(a.companyId, id, 60, 0)
    anteriores.push(id)
  }
  alvo = await post(a.companyId, eu, 35)
  await snap(a.companyId, alvo, 23, 1200)
  await snap(a.companyId, alvo, 60, 450)
  await snap(a.companyId, alvo, 13 * 24, null)
  recente = await post(a.companyId, eu, 2)
  await snap(a.companyId, recente, 23, 80)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('get_post.growth', () => {
  it('growth: ponto com valor, idade, base e razão', async () => {
    const res = await call('get_post', { post_id: alvo }, a)
    expect(res.isError).toBeUndefined()
    const g = growthOf(res)
    expect(g.metric).toBe('views')
    expect(g.points.map((p) => p.day)).toEqual([1, 3, 7, 14, 28])
    expect(g.points[0]).toMatchObject({
      day: 1,
      value: 1200,
      age_hours: 23,
      missing: null,
      baseline_median: 300,
      baseline_posts: 5,
      ratio: 4,
    })
    expect(g.points[0]!.captured_at).toMatch(/-03:00$/)
  })

  it('growth: os quatro estados de missing', async () => {
    const g = growthOf(await call('get_post', { post_id: alvo }, a))
    expect(g.points.find((p) => p.day === 7)).toMatchObject({ value: null, captured_at: null, age_hours: null, missing: 'no_snapshot', baseline_posts: 0, baseline_median: null, ratio: null })
    expect(g.points.find((p) => p.day === 14)).toMatchObject({ value: null, missing: 'metric_null', age_hours: 312 })
    const r = growthOf(await call('get_post', { post_id: recente }, a))
    expect(r.points.find((p) => p.day === 1)).toMatchObject({ value: 80, missing: null, baseline_median: 350, ratio: 0.23 })
    expect(r.points.find((p) => p.day === 3)).toMatchObject({ value: null, missing: 'not_reached' })
  })

  it('base 0 → ratio nulo', async () => {
    const g = growthOf(await call('get_post', { post_id: alvo }, a))
    expect(g.points.find((p) => p.day === 3)).toMatchObject({ value: 450, baseline_median: 0, baseline_posts: 5, ratio: null })
  })

  it('resumo traz a linha da curva', async () => {
    const res = await call('get_post', { post_id: alvo }, a)
    expect(res.content[0].text).toContain(
      'Curva (views): 1d 1,2 mil (4x) · 3d 450 · 7d — (sem coleta) · 14d — (sem métrica) · 28d — (sem coleta).',
    )
    const rec = await call('get_post', { post_id: recente }, a)
    expect(rec.content[0].text).toContain('3d ainda não')
  })

  it('post de outra company → not_found (a curva nunca vaza)', async () => {
    const res = await call('get_post', { post_id: alvo }, b)
    expect(res.errorCode).toBe('not_found')
  })
})

describe('list_posts com at_day', () => {
  const ids = (res: { structuredContent: Record<string, unknown> }) =>
    (res.structuredContent.posts as { id: string }[]).map((p) => p.id)

  it('at_day filtra quem já tem a idade e traz at_day_value/at_day_ratio', async () => {
    const res = await call('list_posts', { account: eu, at_day: 7 }, a)
    expect(res.isError).toBeUndefined()
    expect(ids(res)).not.toContain(recente)
    expect(ids(res)).toContain(alvo)
    const posts = res.structuredContent.posts as Record<string, unknown>[]
    expect(posts.find((p) => p.id === alvo)).toMatchObject({
      at_day_value: null,
      at_day_value_null_reason: 'not_provided',
      at_day_ratio: null,
      at_day_ratio_null_reason: 'not_provided',
    })
    const d1 = await call('list_posts', { account: eu, at_day: 1 }, a)
    const p1 = (d1.structuredContent.posts as Record<string, unknown>[]).find((p) => p.id === alvo)
    expect(p1).toMatchObject({ at_day_value: 1200, at_day_value_null_reason: null, at_day_ratio: 4 })
  })

  it('sort at_day ordena pelo valor no marco, nulos por último, com cursor estável', async () => {
    const first = await call('list_posts', { account: eu, at_day: 1, sort: 'at_day', limit: 2 }, a)
    expect(ids(first)).toEqual([alvo, anteriores[4]])
    const cursor = first.structuredContent.next_cursor as string
    expect(cursor).toBeTruthy()
    const second = await call('list_posts', { account: eu, at_day: 1, sort: 'at_day', limit: 10, cursor }, a)
    expect(ids(second)).toEqual([anteriores[3], anteriores[2], anteriores[1], anteriores[0], recente])
    expect(second.structuredContent.next_cursor).toBeNull()
  })

  it('sort at_day sem at_day → invalid_body', async () => {
    const res = await call('list_posts', { account: eu, sort: 'at_day' }, a)
    expect(res.errorCode).toBe('invalid_body')
    expect(res.content[0].text).toContain('passe `at_day` para ordenar por idade')
  })

  it('cursor de outro marco → invalid_body', async () => {
    const first = await call('list_posts', { account: eu, at_day: 1, sort: 'at_day', limit: 2 }, a)
    const cursor = first.structuredContent.next_cursor as string
    const res = await call('list_posts', { account: eu, at_day: 7, sort: 'at_day', cursor }, a)
    expect(res.errorCode).toBe('invalid_body')
  })

  it('sem at_day os itens não têm at_day_value (contrato antigo intacto)', async () => {
    const res = await call('list_posts', { account: eu }, a)
    const posts = res.structuredContent.posts as Record<string, unknown>[]
    expect(posts.length).toBe(7)
    expect(posts.every((p) => !('at_day_value' in p))).toBe(true)
  })
})

// F — o sync da conta conectada grava `official_basic` (sem insights).
describe('get_post.growth com snapshot official_basic', () => {
  let basico: string
  beforeAll(async () => {
    const outra = await account(a.companyId, 'rival', `curva_basic_${a.userId.slice(0, 6)}`)
    basico = await post(a.companyId, outra, 20)
    // Marco 1 (conta conectada, sem Apify): official_basic do post novo com views (10 h) e o do sync
    // seguinte, mais recente (23 h), sem views.
    await adminSql`
      insert into public.post_snapshot (company_id, post_id, captured_at, views, likes, comments, source)
      select ${a.companyId}, id, posted_at + make_interval(hours => 10), 500, 2, 2, 'official_basic' from public.post where id = ${basico}`
    await adminSql`
      insert into public.post_snapshot (company_id, post_id, captured_at, views, likes, comments, source)
      select ${a.companyId}, id, posted_at + make_interval(hours => 23), null, 2, 2, 'official_basic' from public.post where id = ${basico}`
    // Marco 3: só official_basic, com views.
    await adminSql`
      insert into public.post_snapshot (company_id, post_id, captured_at, views, likes, comments, source)
      select ${a.companyId}, id, posted_at + make_interval(hours => 70), 300, 2, 2, 'official_basic' from public.post where id = ${basico}`
  })

  it('o get_post não quebra o schema de saída: official_basic sai como apify (métrica pública)', async () => {
    const res = await call('get_post', { post_id: basico }, a)
    expect(res.isError).toBeUndefined()
    expect(growthOf(res).points.find((p) => p.day === 3)).toMatchObject({ value: 300, source: 'apify' })
  })

  it('no desempate do marco o snapshot com views vence o mais recente sem views', async () => {
    const g = growthOf(await call('get_post', { post_id: basico }, a))
    expect(g.points.find((p) => p.day === 1)).toMatchObject({ value: 500, missing: null, source: 'apify' })
  })
})

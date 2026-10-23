import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '../src/testing.js'

// Curva do post (C1): post_growth, post_value_at_day, post_growth_baseline.
// Datas relativas a now(): post_growth decide `reached` pelo relógio do banco.

type TestUser = { userId: string; companyId: string }
type Platform = 'instagram' | 'linkedin'
type Metrics = { views?: number | null; likes?: number | null; comments?: number | null; shares?: number | null }

let sql: Sql
let a: TestUser
let b: TestUser
const created: string[] = []
let seq = 0
const uniq = (p: string) => `${p}_${a.userId.slice(0, 8)}_${++seq}`

async function newAccount(u: TestUser, platform: Platform = 'instagram'): Promise<string> {
  const creatorId = await creatorFor(u.companyId, 'rival', 'Curva')
  const [row] = await adminSql<{ id: string }[]>`
    insert into account (company_id, creator_id, kind, platform, handle, origin)
    values (${u.companyId}, ${creatorId}, 'rival', ${platform}::platform, ${uniq('curva')}, 'web')
    returning id`
  return row!.id
}

async function newPost(u: TestUser, accountId: string, daysAgo: number | null, platform: Platform = 'instagram') {
  const [row] = await adminSql<{ id: string }[]>`
    insert into post (company_id, account_id, platform, external_id, format, posted_at)
    values (${u.companyId}, ${accountId}, ${platform}::platform, ${uniq('post')},
            ${platform === 'linkedin' ? 'text' : 'reel'}::post_format,
            case when ${daysAgo}::int is null then null else now() - make_interval(days => ${daysAgo}::int) end)
    returning id`
  return row!.id
}

/** Snapshot `hours` horas depois da publicação. */
async function snap(u: TestUser, postId: string, hours: number, m: Metrics) {
  await adminSql`
    insert into post_snapshot (company_id, post_id, captured_at, views, likes, comments, shares)
    select ${u.companyId}, id, posted_at + make_interval(hours => ${hours}),
           ${m.views ?? null}, ${m.likes ?? null}, ${m.comments ?? null}, ${m.shares ?? null}
    from post where id = ${postId}`
}

type GrowthRow = {
  post_id: string
  day: number
  reached: boolean
  captured_at: string | null
  value: string | null
  views: number | null
  likes: number | null
}

const growthOf = (u: TestUser, ids: string[]) =>
  withUser(sql, u.userId, async (tx) => [
    ...(await tx.execute<GrowthRow>(
      dsql`select * from post_growth(${`{${ids.join(',')}}`}::uuid[]) order by post_id, day`,
    )),
  ])

const baselineOf = (u: TestUser, id: string) =>
  withUser(sql, u.userId, async (tx) =>
    [...(await tx.execute<{ day: number; baseline_median: string | null; posts: number }>(
      dsql`select * from post_growth_baseline(${id}::uuid) order by day`,
    ))].map((r) => ({ day: r.day, baseline_median: r.baseline_median === null ? null : Number(r.baseline_median), posts: r.posts })),
  )

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Curva A' })
  b = await createTestUser({ companyName: 'Curva B' })
  created.push(a.userId, b.userId)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('post_growth', () => {
  it('marco com snapshot na faixa: o mais recente da faixa vence', async () => {
    const acc = await newAccount(a)
    const p = await newPost(a, acc, 40)
    await snap(a, p, 20, { views: 100 })
    await snap(a, p, 23, { views: 150 })
    const rows = await growthOf(a, [p])
    expect(rows.map((r) => r.day)).toEqual([1, 3, 7, 14, 28])
    const d1 = rows[0]!
    expect(d1.reached).toBe(true)
    expect(Number(d1.value)).toBe(150)
    expect(d1.views).toBe(150)
    const [ref] = await adminSql<{ t: Date }[]>`select posted_at + interval '23 hours' as t from post where id = ${p}`
    expect(new Date(d1.captured_at!).getTime()).toBe(ref!.t.getTime())
  })

  it('snapshot fora da tolerância → nulo', async () => {
    const acc = await newAccount(a)
    const p = await newPost(a, acc, 40)
    // Faixa do dia 7: (5d, 7d]; exatamente 5 dias fica de fora.
    await snap(a, p, 5 * 24, { views: 999 })
    const d7 = (await growthOf(a, [p])).find((r) => r.day === 7)!
    expect(d7).toMatchObject({ reached: true, captured_at: null, value: null })
  })

  it('reached falso para marco no futuro', async () => {
    const acc = await newAccount(a)
    const p = await newPost(a, acc, 2)
    const rows = await growthOf(a, [p])
    expect(rows.map((r) => [r.day, r.reached])).toEqual([
      [1, true],
      [3, false],
      [7, false],
      [14, false],
      [28, false],
    ])
  })

  it('LinkedIn usa engajamento', async () => {
    const acc = await newAccount(a, 'linkedin')
    const p = await newPost(a, acc, 40, 'linkedin')
    await snap(a, p, 20, { likes: 10, comments: 2, shares: 1 })
    const d1 = (await growthOf(a, [p]))[0]!
    expect(Number(d1.value)).toBe(17)
    expect(d1.views).toBeNull()
  })

  it('post sem posted_at não devolve linha', async () => {
    const acc = await newAccount(a)
    const p = await newPost(a, acc, null)
    expect(await growthOf(a, [p])).toEqual([])
  })

  it('post_value_at_day devolve o mesmo valor da curva', async () => {
    const acc = await newAccount(a)
    const p = await newPost(a, acc, 40)
    await snap(a, p, 6 * 24 + 12, { views: 700 })
    const [r] = await withUser(sql, a.userId, (tx) =>
      tx.execute<{ d7: string | null; d14: string | null }>(
        dsql`select post_value_at_day(${p}::uuid, 7) as d7, post_value_at_day(${p}::uuid, 14) as d14`,
      ),
    )
    expect(Number(r!.d7)).toBe(700)
    expect(r!.d14).toBeNull()
  })
})

describe('post_growth_baseline', () => {
  it('baseline: < 5 anteriores com o marco → nulo; com 5+ → mediana', async () => {
    const acc = await newAccount(a)
    const values = [100, 200, 300, 400, 500]
    for (let i = 0; i < values.length; i++) {
      const q = await newPost(a, acc, 60 - i)
      await snap(a, q, 6 * 24 + 12, { views: values[i]! })
      if (i < 4) await snap(a, q, 27 * 24, { views: values[i]! * 10 })
    }
    // Anterior sem o ponto do dia 7: não entra na conta.
    await newPost(a, acc, 55)
    const target = await newPost(a, acc, 40)
    const base = await baselineOf(a, target)
    expect(base.find((r) => r.day === 7)).toEqual({ day: 7, baseline_median: 300, posts: 5 })
    expect(base.find((r) => r.day === 28)).toEqual({ day: 28, baseline_median: null, posts: 4 })
    expect(base.find((r) => r.day === 1)).toEqual({ day: 1, baseline_median: null, posts: 0 })
  })

  it('RLS: outra company não vê a curva nem a base', async () => {
    const acc = await newAccount(a)
    for (let i = 0; i < 5; i++) {
      const q = await newPost(a, acc, 60 - i)
      await snap(a, q, 20, { views: 100 })
    }
    const p = await newPost(a, acc, 40)
    await snap(a, p, 20, { views: 100 })
    expect(await growthOf(b, [p])).toEqual([])
    expect((await baselineOf(b, p)).map((r) => r.posts)).toEqual([0, 0, 0, 0, 0])
    expect((await baselineOf(a, p)).find((r) => r.day === 1)!.posts).toBe(5)
  })

  it('funções são security invoker com search_path fixo; anon não executa', async () => {
    const rows = await adminSql<{ proname: string; prosecdef: boolean; config: string[] | null; anon: boolean }[]>`
      select p.proname, p.prosecdef, p.proconfig as config,
             has_function_privilege('anon', p.oid, 'execute') as anon
      from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.proname in ('post_growth', 'post_growth_baseline', 'post_value_at_day', 'post_growth_tolerance')
      order by p.proname`
    expect(rows.map((r) => [r.proname, r.prosecdef, r.config, r.anon])).toEqual([
      ['post_growth', false, ['search_path=""'], false],
      ['post_growth_baseline', false, ['search_path=""'], false],
      ['post_growth_tolerance', false, ['search_path=""'], false],
      ['post_value_at_day', false, ['search_path=""'], false],
    ])
  })
})

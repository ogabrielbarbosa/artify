import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '../src/testing.js'

// Sugestão de perfis por vizinhança de companies (Jaccard), anônima e só para service_role.

type TestUser = { userId: string; companyId: string }
type Row = {
  social_profile_id: string
  platform: string
  handle: string
  display_name: string | null
  score: string
  company_count: number
}

let sql: Sql
let a: TestUser
let b: TestUser
let c: TestUser
let d: TestUser
let run: string
const created: string[] = []

const h = (n: string) => `${n}_${run}`

async function pgErrorOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    const err = e as Error & { cause?: Error }
    return err.cause?.message ?? err.message
  }
  throw new Error('esperava erro, mas a consulta passou')
}

async function add(
  u: TestUser,
  kind: 'own' | 'rival' | 'reference',
  handles: string[],
  platform: 'instagram' | 'linkedin' = 'instagram',
) {
  for (const handle of handles) {
    const creatorId = await creatorFor(u.companyId, kind)
    await adminSql`
      insert into account (company_id, creator_id, kind, platform, handle, origin, created_by)
      values (${u.companyId}, ${creatorId}, ${kind}, ${platform}, ${handle}, 'web', ${u.userId})`
  }
}

async function suggest(u: TestUser, platform: 'instagram' | 'linkedin' = 'instagram') {
  return adminSql<Row[]>`select * from public.suggest_social_profiles(${u.companyId}, ${platform}::public.platform, 50)`
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Sugestão A' })
  b = await createTestUser({ companyName: 'Sugestão B' })
  c = await createTestUser({ companyName: 'Sugestão C' })
  d = await createTestUser({ companyName: 'Sugestão D' })
  created.push(a.userId, b.userId, c.userId, d.userId)
  run = a.userId.slice(0, 8)
  const p = (...n: string[]) => n.map(h)
  await add(a, 'rival', p('p1', 'p2'))
  await add(b, 'rival', p('p1', 'p2', 'p3'))
  await add(c, 'rival', p('p1', 'p4', 'p3'))
  await add(d, 'rival', p('p5'))
  // LinkedIn equivalente: não pode aparecer ao pedir instagram.
  await add(a, 'rival', p('l1', 'l2'), 'linkedin')
  await add(b, 'rival', p('l1', 'l2', 'l3'), 'linkedin')
  await add(c, 'rival', p('l1', 'l4', 'l3'), 'linkedin')
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('suggest_social_profiles', () => {
  it('sugere p3 com company_count 2 e não sugere p4 (só 1 vizinha)', async () => {
    const rows = await suggest(a)
    const mine = rows.filter((r) => r.handle.endsWith(`_${run}`))
    const p3 = mine.find((r) => r.handle === h('p3'))
    expect(p3).toBeDefined()
    expect(p3!.company_count).toBe(2)
    expect(mine.find((r) => r.handle === h('p4'))).toBeUndefined()
  })

  it('score de p3 = jaccard(A,B) + jaccard(A,C)', async () => {
    const rows = await suggest(a)
    const p3 = rows.find((r) => r.handle === h('p3'))!
    expect(Number(p3.score)).toBeCloseTo(11 / 12, 4)
  })

  it('filtra pela rede', async () => {
    const rows = await suggest(a, 'instagram')
    expect(rows.find((r) => r.handle === h('l3'))).toBeUndefined()
    const li = await suggest(a, 'linkedin')
    expect(li.find((r) => r.handle === h('l3'))).toBeDefined()
    expect(li.find((r) => r.handle === h('p3'))).toBeUndefined()
  })

  it('saída não tem company', async () => {
    const rows = await suggest(a)
    expect(Object.keys(rows[0]!).sort()).toEqual([
      'company_count',
      'display_name',
      'handle',
      'platform',
      'score',
      'social_profile_id',
    ])
  })

  it('reference dos vizinhos não conta', async () => {
    await add(b, 'reference', [h('p6')])
    await add(c, 'reference', [h('p6')])
    const rows = await suggest(a)
    expect(rows.find((r) => r.handle === h('p6'))).toBeUndefined()
  })

  it('não sugere o que A já tem, nem como reference', async () => {
    await add(a, 'reference', [h('p3')])
    const rows = await suggest(a)
    expect(rows.find((r) => r.handle === h('p3'))).toBeUndefined()
  })

  it('app_user e authenticated não executam', async () => {
    const q = dsql`select * from public.suggest_social_profiles(${a.companyId}::uuid, 'instagram'::public.platform, 5)`
    const asApp = await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(q)))
    expect(asApp).toMatch(/permission denied for function/)
    const asAuth = await pgErrorOf(
      sql.begin(async (tx) => {
        await tx`set local role authenticated`
        await tx`select * from public.suggest_social_profiles(${a.companyId}::uuid, 'instagram'::public.platform, 5)`
      }),
    )
    expect(asAuth).toMatch(/permission denied for function/)
  })
})

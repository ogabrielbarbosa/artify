import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '../src/testing.js'

// followers_daily (C1): líquido de seguidores por dia de São Paulo e rede.

type TestUser = { userId: string; companyId: string }
type Platform = 'instagram' | 'linkedin'

let sql: Sql
let a: TestUser
let b: TestUser
const created: string[] = []
let seq = 0
const uniq = (p: string) => `${p}_${a.userId.slice(0, 8)}_${++seq}`

// Meia-noite de SP de 01/09 até a de 08/09.
const FROM = '2026-09-01T03:00:00Z'
const TO = '2026-09-08T03:00:00Z'

async function newAccount(u: TestUser, platform: Platform = 'instagram', creatorId?: string | null): Promise<string> {
  const creator = creatorId ?? (await creatorFor(u.companyId, 'rival', `Pessoa ${uniq('p')}`))
  const [row] = await adminSql<{ id: string }[]>`
    insert into account (company_id, creator_id, kind, platform, handle, origin)
    values (${u.companyId}, ${creator}, 'rival', ${platform}::platform, ${uniq('seg')}, 'web')
    returning id`
  return row!.id
}

async function snapshot(u: TestUser, accountId: string, capturedAt: string, followers: number) {
  await adminSql`
    insert into account_snapshot (company_id, account_id, captured_at, followers)
    values (${u.companyId}, ${accountId}, ${capturedAt}, ${followers})`
}

type Row = { day: string; platform: Platform; followers: number; net: number | null; days_since_previous: number | null }

const daily = (u: TestUser, accountId: string, from = FROM, to = TO, platform: Platform | null = null) =>
  withUser(sql, u.userId, async (tx) =>
    [
      ...(await tx.execute<Row>(
        dsql`select day::text as day, platform, followers, net, days_since_previous
             from followers_daily(${accountId}::uuid, ${from}::timestamptz, ${to}::timestamptz, ${platform}::public.platform)`,
      )),
    ].map((r) => ({ ...r })),
  )

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Seguidores A' })
  b = await createTestUser({ companyName: 'Seguidores B' })
  created.push(a.userId, b.userId)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('followers_daily', () => {
  it('líquido por dia: um ponto por dia de SP (último do dia)', async () => {
    const acc = await newAccount(a)
    await snapshot(a, acc, '2026-09-02T12:00:00Z', 1000)
    await snapshot(a, acc, '2026-09-03T10:00:00Z', 1030)
    await snapshot(a, acc, '2026-09-03T20:00:00Z', 1037)
    expect(await daily(a, acc)).toEqual([
      { day: '2026-09-02', platform: 'instagram', followers: 1000, net: null, days_since_previous: null },
      { day: '2026-09-03', platform: 'instagram', followers: 1037, net: 37, days_since_previous: 1 },
    ])
  })

  it('lacuna de 2 dias: days_since_previous 2', async () => {
    const acc = await newAccount(a)
    await snapshot(a, acc, '2026-09-02T12:00:00Z', 1000)
    await snapshot(a, acc, '2026-09-04T12:00:00Z', 1052)
    const rows = await daily(a, acc)
    expect(rows[1]).toMatchObject({ day: '2026-09-04', followers: 1052, net: 52, days_since_previous: 2 })
  })

  it('ponto anterior a p_from dá o líquido do primeiro dia', async () => {
    const acc = await newAccount(a)
    await snapshot(a, acc, '2026-08-30T12:00:00Z', 980)
    await snapshot(a, acc, '2026-09-02T12:00:00Z', 1000)
    expect(await daily(a, acc)).toEqual([
      { day: '2026-09-02', platform: 'instagram', followers: 1000, net: 20, days_since_previous: 3 },
    ])
  })

  it('ponto anterior no mesmo dia de SP não conta', async () => {
    const acc = await newAccount(a)
    await snapshot(a, acc, '2026-09-01T12:00:00Z', 970)
    // Antes de p_from, mas no mesmo dia de SP do começo do período.
    await snapshot(a, acc, '2026-09-02T13:00:00Z', 990)
    await snapshot(a, acc, '2026-09-02T20:00:00Z', 1000)
    expect(await daily(a, acc, '2026-09-02T15:00:00Z')).toEqual([
      { day: '2026-09-02', platform: 'instagram', followers: 1000, net: 30, days_since_previous: 1 },
    ])
  })

  it('por rede: Instagram e LinkedIn da mesma pessoa têm séries separadas; p_platform filtra', async () => {
    const creator = await creatorFor(a.companyId, 'rival', `Duas redes ${uniq('c')}`)
    const ig = await newAccount(a, 'instagram', creator)
    const li = await newAccount(a, 'linkedin', creator)
    await snapshot(a, ig, '2026-09-02T12:00:00Z', 1000)
    await snapshot(a, ig, '2026-09-03T12:00:00Z', 1010)
    await snapshot(a, li, '2026-09-02T12:00:00Z', 300)
    await snapshot(a, li, '2026-09-03T12:00:00Z', 295)
    expect(await daily(a, ig)).toEqual([
      { day: '2026-09-02', platform: 'instagram', followers: 1000, net: null, days_since_previous: null },
      { day: '2026-09-02', platform: 'linkedin', followers: 300, net: null, days_since_previous: null },
      { day: '2026-09-03', platform: 'instagram', followers: 1010, net: 10, days_since_previous: 1 },
      { day: '2026-09-03', platform: 'linkedin', followers: 295, net: -5, days_since_previous: 1 },
    ])
    expect((await daily(a, ig, FROM, TO, 'linkedin')).map((r) => r.net)).toEqual([null, -5])
  })

  it('security invoker, search_path fixo, anon não executa; outra company não vê', async () => {
    const [fn] = await adminSql<{ prosecdef: boolean; config: string[] | null; anon: boolean }[]>`
      select p.prosecdef, p.proconfig as config, has_function_privilege('anon', p.oid, 'execute') as anon
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'followers_daily'`
    expect(fn).toEqual({ prosecdef: false, config: ['search_path=""'], anon: false })

    const acc = await newAccount(a)
    await snapshot(a, acc, '2026-09-02T12:00:00Z', 1000)
    expect(await daily(b, acc)).toEqual([])
  })
})

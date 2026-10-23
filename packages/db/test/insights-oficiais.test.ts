import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '../src/testing.js'

// Métricas oficiais do Instagram (C2): colunas de fonte, post_latest_official,
// official_summary e a preferência de fonte na curva e nos seguidores.

type TestUser = { userId: string; companyId: string }
type Platform = 'instagram' | 'linkedin'
type Snap = {
  source?: 'apify' | 'official'
  views?: number | null
  likes?: number | null
  reach?: number | null
  saves?: number | null
  avg_watch_ms?: number | null
}

let sql: Sql
let a: TestUser
let b: TestUser
const created: string[] = []
let seq = 0
const uniq = (p: string) => `${p}_${a.userId.slice(0, 8)}_${++seq}`

async function newAccount(u: TestUser, platform: Platform = 'instagram'): Promise<string> {
  const creatorId = await creatorFor(u.companyId, 'rival', 'Oficial')
  const [row] = await adminSql<{ id: string }[]>`
    insert into account (company_id, creator_id, kind, platform, handle, origin)
    values (${u.companyId}, ${creatorId}, 'rival', ${platform}::platform, ${uniq('oficial')}, 'web')
    returning id`
  return row!.id
}

async function newPost(u: TestUser, accountId: string, daysAgo: number) {
  const [row] = await adminSql<{ id: string }[]>`
    insert into post (company_id, account_id, platform, external_id, format, posted_at)
    values (${u.companyId}, ${accountId}, 'instagram', ${uniq('post')}, 'reel', now() - make_interval(days => ${daysAgo}::int))
    returning id`
  return row!.id
}

/** Snapshot `hours` horas depois da publicação. */
async function snap(u: TestUser, postId: string, hours: number, m: Snap) {
  await adminSql`
    insert into post_snapshot (company_id, post_id, captured_at, source, views, likes, reach, saves, avg_watch_ms)
    select ${u.companyId}, id, posted_at + make_interval(hours => ${hours}), ${m.source ?? 'apify'},
           ${m.views ?? null}, ${m.likes ?? null}, ${m.reach ?? null}, ${m.saves ?? null}, ${m.avg_watch_ms ?? null}
    from post where id = ${postId}`
}

const asUser = <T>(u: TestUser, q: ReturnType<typeof dsql>) =>
  withUser(sql, u.userId, async (tx) => [...(await tx.execute<T & Record<string, unknown>>(q))])

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Oficial A' })
  b = await createTestUser({ companyName: 'Oficial B' })
  created.push(a.userId, b.userId)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('colunas de fonte', () => {
  it('post_snapshot.source padrão apify e só aceita apify/official', async () => {
    const acc = await newAccount(a)
    const p = await newPost(a, acc, 5)
    await adminSql`insert into post_snapshot (company_id, post_id, captured_at) values (${a.companyId}, ${p}, now())`
    const [r] = await adminSql<{ source: string }[]>`select source from post_snapshot where post_id = ${p}`
    expect(r!.source).toBe('apify')
    await expect(
      adminSql`insert into post_snapshot (company_id, post_id, captured_at, source) values (${a.companyId}, ${p}, now(), 'x')`,
    ).rejects.toThrow(/post_snapshot_source_check/)
  })

  it('account_snapshot.source padrão apify e check', async () => {
    const acc = await newAccount(a)
    await adminSql`insert into account_snapshot (company_id, account_id, captured_at, followers) values (${a.companyId}, ${acc}, now(), 10)`
    const [r] = await adminSql<{ source: string }[]>`select source from account_snapshot where account_id = ${acc}`
    expect(r!.source).toBe('apify')
    await expect(
      adminSql`insert into account_snapshot (company_id, account_id, captured_at, source) values (${a.companyId}, ${acc}, now(), 'x')`,
    ).rejects.toThrow(/account_snapshot_source_check/)
  })
})

describe('post_latest_official', () => {
  it('o oficial mais recente por post, ignorando o apify', async () => {
    const acc = await newAccount(a)
    const p = await newPost(a, acc, 5)
    await snap(a, p, 24, { source: 'official', views: 100, reach: 80, saves: 3 })
    await snap(a, p, 48, { source: 'official', views: 200, reach: 150, saves: 7, avg_watch_ms: 5200 })
    await snap(a, p, 72, { source: 'apify', views: 260 })
    const rows = await asUser<{ post_id: string; views: number; reach: number; saves: number; avg_watch_ms: number }>(
      a,
      dsql`select * from post_latest_official where post_id = ${p}::uuid`,
    )
    expect(rows).toHaveLength(1)
    expect([rows[0]!.views, rows[0]!.reach, rows[0]!.saves, rows[0]!.avg_watch_ms]).toEqual([200, 150, 7, 5200])
  })

  it('outra company não vê', async () => {
    const acc = await newAccount(a)
    const p = await newPost(a, acc, 5)
    await snap(a, p, 24, { source: 'official', reach: 80 })
    const rows = await asUser(b, dsql`select * from post_latest_official where post_id = ${p}::uuid`)
    expect(rows).toHaveLength(0)
  })

  it('é security_invoker', async () => {
    const [r] = await adminSql<{ opts: string[] | null }[]>`
      select reloptions as opts from pg_class where relname = 'post_latest_official' and relnamespace = 'public'::regnamespace`
    expect(r!.opts).toContain('security_invoker=true')
  })
})

describe('official_summary', () => {
  const summary = (u: TestUser, acc: string, fromDays = 30) =>
    asUser<{
      posts_with_data: number
      reach: string | null
      saves: string | null
      median_reach: string | null
      median_avg_watch_ms: string | null
      last_captured_at: string | null
    }>(
      u,
      dsql`select * from official_summary(${acc}::uuid, now() - make_interval(days => ${fromDays}::int), now())`,
    )

  it('soma e medianas dos posts do período com oficial', async () => {
    const acc = await newAccount(a)
    const p1 = await newPost(a, acc, 10)
    const p2 = await newPost(a, acc, 8)
    await newPost(a, acc, 6) // sem oficial
    const old = await newPost(a, acc, 60) // fora do período
    await snap(a, p1, 24, { source: 'official', reach: 1000, saves: 5, avg_watch_ms: 4000 })
    await snap(a, p2, 24, { source: 'official', reach: 3000, saves: 2 })
    await snap(a, old, 24, { source: 'official', reach: 99999 })
    const [s] = await summary(a, acc)
    expect(s!.posts_with_data).toBe(2)
    expect(Number(s!.reach)).toBe(4000)
    expect(Number(s!.saves)).toBe(7)
    expect(Number(s!.median_reach)).toBe(2000)
    expect(Number(s!.median_avg_watch_ms)).toBe(4000)
    expect(s!.last_captured_at).not.toBeNull()
  })

  it('sem oficial: uma linha com 0 e somas nulas', async () => {
    const acc = await newAccount(a)
    const p = await newPost(a, acc, 3)
    await snap(a, p, 24, { views: 10 })
    const rows = await summary(a, acc)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.posts_with_data).toBe(0)
    expect(rows[0]!.reach).toBeNull()
  })

  it('outra company: 0', async () => {
    const acc = await newAccount(a)
    const p = await newPost(a, acc, 3)
    await snap(a, p, 24, { source: 'official', reach: 10 })
    const [s] = await summary(b, acc)
    expect(s!.posts_with_data).toBe(0)
  })

  it('security invoker com search_path fixo; anon não executa', async () => {
    const [r] = await adminSql<{ prosecdef: boolean; config: string[] | null; anon: boolean }[]>`
      select p.prosecdef, p.proconfig as config, has_function_privilege('anon', p.oid, 'execute') as anon
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'official_summary'`
    expect([r!.prosecdef, r!.config, r!.anon]).toEqual([false, ['search_path=""'], false])
  })
})

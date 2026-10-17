import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import {
  adminSql,
  asAuthenticated,
  createTestUser,
  creatorFor,
  databaseUrl,
  deleteTestUsers,
  makePlatformAdmin,
} from '../src/testing.js'

type TestUser = { userId: string; companyId: string }

let sql: Sql
let a: TestUser
let b: TestUser
let admin: TestUser
const created: string[] = []

// Período de referência: 7 dias; o anterior é [2026-08-25, 2026-09-01).
const FROM = '2026-09-01T00:00:00Z'
const TO = '2026-09-08T00:00:00Z'

let seq = 0
const uniq = (p: string) => `${p}_${a.userId.slice(0, 8)}_${++seq}`

async function newAccount(
  u: TestUser,
  kind: 'own' | 'rival' | 'reference',
  handle?: string,
  platform: 'instagram' | 'linkedin' = 'instagram',
): Promise<string> {
  const creatorId = await creatorFor(u.companyId, kind, `Nome ${kind}`)
  const [row] = await adminSql<{ id: string }[]>`
    insert into account (company_id, creator_id, kind, platform, handle, display_name, origin, created_by)
    values (${u.companyId}, ${creatorId}, ${kind}::account_kind, ${platform}::platform, ${handle ?? uniq(kind)}, ${`Nome ${kind}`}, 'web', ${u.userId})
    returning id`
  return row!.id
}

async function newPost(
  u: TestUser,
  accountId: string,
  p: { postedAt: string | null; views?: number | null; likes?: number | null; comments?: number | null; status?: string },
): Promise<string> {
  const [row] = await adminSql<{ id: string }[]>`
    insert into post (company_id, account_id, platform, external_id, format, posted_at, views, likes, comments, analysis_status)
    values (${u.companyId}, ${accountId}, 'instagram', ${uniq('post')}, 'reel', ${p.postedAt},
            ${p.views ?? null}, ${p.likes ?? null}, ${p.comments ?? null}, ${p.status ?? 'pending'}::analysis_status)
    returning id`
  return row!.id
}

async function snapshot(u: TestUser, accountId: string, capturedAt: string, followers: number) {
  await adminSql`
    insert into account_snapshot (company_id, account_id, captured_at, followers)
    values (${u.companyId}, ${accountId}, ${capturedAt}, ${followers})`
}

/** Vetor de 1536 posições com os valores dados no começo e zeros no resto. */
function vec(...head: number[]): string {
  const v = new Array<number>(1536).fill(0)
  head.forEach((x, i) => (v[i] = x))
  return `[${v.join(',')}]`
}

async function analysis(u: TestUser, postId: string, model: string, embedding: string) {
  await adminSql`
    insert into post_analysis (company_id, post_id, model, embedding)
    values (${u.companyId}, ${postId}, ${model}, ${embedding}::extensions.vector)`
}

/** Erro do Postgres; o drizzle embrulha o original em `cause`. */
async function pgErrorOf(p: Promise<unknown>): Promise<{ message: string; code?: string }> {
  try {
    await p
  } catch (e) {
    const err = e as Error & { code?: string; cause?: Error & { code?: string } }
    return { message: err.cause?.message ?? err.message, code: err.cause?.code ?? err.code }
  }
  throw new Error('esperava erro, mas a consulta passou')
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Frontend A' })
  b = await createTestUser({ companyName: 'Frontend B' })
  admin = await createTestUser({ companyName: 'Frontend Admin' })
  created.push(a.userId, b.userId, admin.userId)
  await makePlatformAdmin(admin.userId)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

type Summary = {
  followers_now: number | null
  followers_start: number | null
  views: string | null
  likes: string | null
  comments: string | null
  prev_views: string | null
  prev_likes: string | null
  prev_comments: string | null
  posts: number
}

const summaryOf = (u: TestUser, accountId: string) =>
  withUser(sql, u.userId, (tx) =>
    tx.execute<Summary>(dsql`select * from dashboard_summary(${accountId}, ${FROM}::timestamptz, ${TO}::timestamptz)`),
  )

describe('dashboard_summary', () => {
  let accountId: string

  beforeAll(async () => {
    accountId = await newAccount(a, 'own')
    await newPost(a, accountId, { postedAt: '2026-09-02T12:00:00Z', views: 100, likes: null, comments: 5 })
    await newPost(a, accountId, { postedAt: '2026-09-06T12:00:00Z', views: 200, likes: null, comments: null })
    await newPost(a, accountId, { postedAt: '2026-08-28T12:00:00Z', views: 50, likes: 10, comments: 2 })
    await newPost(a, accountId, { postedAt: '2026-07-01T12:00:00Z', views: 999, likes: 99, comments: 9 })
    await newPost(a, accountId, { postedAt: '2026-09-10T12:00:00Z', views: 999, likes: 99, comments: 9 })
    await snapshot(a, accountId, '2026-08-31T12:00:00Z', 1000)
    await snapshot(a, accountId, '2026-09-03T12:00:00Z', 1100)
    await snapshot(a, accountId, '2026-09-07T20:00:00Z', 1200)
    await snapshot(a, accountId, '2026-09-09T12:00:00Z', 1300)
  })

  it('dashboard_summary soma métricas do período e do anterior, ignorando nulos', async () => {
    const [r] = await summaryOf(a, accountId)
    expect(r).toMatchObject({
      views: '300',
      likes: null,
      comments: '5',
      prev_views: '50',
      prev_likes: '10',
      prev_comments: '2',
      posts: 2,
    })
  })

  it('dashboard_summary: followers_now e followers_start dos snapshots', async () => {
    const [r] = await summaryOf(a, accountId)
    expect(r).toMatchObject({ followers_now: 1200, followers_start: 1000 })

    // Sem snapshot antes de p_from: o início é o primeiro do período.
    const other = await newAccount(a, 'rival')
    await snapshot(a, other, '2026-09-02T12:00:00Z', 500)
    await snapshot(a, other, '2026-09-05T12:00:00Z', 600)
    const [r2] = await summaryOf(a, other)
    expect(r2).toMatchObject({ followers_now: 600, followers_start: 500, posts: 0, views: null })
  })
})

describe('filtro por rede', () => {
  let c: TestUser
  let ig: string
  let li: string

  beforeAll(async () => {
    c = await createTestUser({ companyName: 'Frontend Redes' })
    created.push(c.userId)
    ig = await newAccount(c, 'own', undefined, 'instagram')
    li = await newAccount(c, 'own', undefined, 'linkedin')
    await snapshot(c, ig, '2026-09-03T12:00:00Z', 1000)
    await snapshot(c, li, '2026-09-03T12:00:00Z', 300)
  })

  it('dashboard_summary filtra por rede', async () => {
    const [all] = await summaryOf(c, ig)
    expect(all).toMatchObject({ followers_now: 1300 })
    const [only] = await withUser(sql, c.userId, (tx) =>
      tx.execute<Summary>(
        dsql`select * from dashboard_summary(${ig}, ${FROM}::timestamptz, ${TO}::timestamptz, 'linkedin')`,
      ),
    )
    expect(only).toMatchObject({ followers_now: 300 })
  })

  it('dashboard_summary soma shares do período e do anterior (engajamento do LinkedIn)', async () => {
    const li = await newAccount(c, 'rival', uniq('rival_li_sh'), 'linkedin')
    for (const [day, shares] of [['2026-09-02', 4], ['2026-09-03', null], ['2026-08-28', 7]] as const) {
      await adminSql`
        insert into post (company_id, account_id, platform, external_id, format, posted_at, likes, comments, shares, analysis_status)
        values (${c.companyId}, ${li}, 'linkedin', ${uniq('sh')}, 'text', ${`${day}T12:00:00Z`}, 1, 1, ${shares}, 'pending')`
    }
    const [r] = await withUser(sql, c.userId, (tx) =>
      tx.execute<{ shares: string | null; prev_shares: string | null }>(
        dsql`select * from dashboard_summary(${li}, ${FROM}::timestamptz, ${TO}::timestamptz, 'linkedin')`,
      ),
    )
    expect(Number(r!.shares)).toBe(4)
    expect(Number(r!.prev_shares)).toBe(7)
  })

  it('followers_series devolve uma série por rede', async () => {
    const rows = await withUser(sql, c.userId, (tx) =>
      tx.execute<{ platform: string; followers: number }>(
        dsql`select platform, followers from followers_series(${ig}, ${FROM}::timestamptz, ${TO}::timestamptz)`,
      ),
    )
    expect(rows.map((r) => ({ ...r })).sort((x, y) => x.platform.localeCompare(y.platform))).toEqual([
      { platform: 'instagram', followers: 1000 },
      { platform: 'linkedin', followers: 300 },
    ])
  })

  it('admin_companies soma seguidores das contas own de todas as redes', async () => {
    const rows = await asAuthenticated(sql, admin.userId, (tx) => tx`select * from admin_companies()`)
    const mine = rows.find((r) => r.company_id === c.companyId)
    expect(mine!.own_followers).toBe(1300)
  })
})

describe('followers_series', () => {
  it('followers_series devolve um ponto por dia (último snapshot do dia em SP)', async () => {
    const acc = await newAccount(a, 'rival')
    await snapshot(a, acc, '2026-09-02T12:00:00Z', 900)
    await snapshot(a, acc, '2026-09-03T10:00:00Z', 1100)
    await snapshot(a, acc, '2026-09-03T20:00:00Z', 1150)
    // 02:00Z do dia 4 ainda é 23:00 do dia 3 em São Paulo.
    await snapshot(a, acc, '2026-09-04T02:00:00Z', 1170)
    await snapshot(a, acc, '2026-09-20T12:00:00Z', 5000)
    const rows = await withUser(sql, a.userId, (tx) =>
      tx.execute<{ day: string; followers: number }>(
        dsql`select day::text as day, followers from followers_series(${acc}, ${FROM}::timestamptz, ${TO}::timestamptz)`,
      ),
    )
    expect(rows.map((r) => ({ ...r }))).toEqual([
      { day: '2026-09-02', followers: 900 },
      { day: '2026-09-03', followers: 1170 },
    ])
  })
})

describe('posting_heatmap', () => {
  it('posting_heatmap agrupa por dia e faixa de 3 h em SP', async () => {
    const acc = await newAccount(a, 'rival')
    for (let d = 1; d <= 5; d++) {
      await newPost(a, acc, { postedAt: `2026-08-0${d}T12:00:00Z`, views: 100 })
    }
    // Segunda 01:00Z = domingo 22:00 SP; 5 anteriores com mediana 100 → score 5.
    await newPost(a, acc, { postedAt: '2026-09-07T01:00:00Z', views: 500 })
    // Segunda 02:30Z = domingo 23:30 SP; anteriores 100×5 e 500 → mediana 100 → score 3.
    await newPost(a, acc, { postedAt: '2026-09-07T02:30:00Z', views: 300 })
    // Terça 15:00Z = terça 12:00 SP; sem views → score nulo.
    await newPost(a, acc, { postedAt: '2026-09-08T15:00:00Z', views: null })
    const rows = await withUser(sql, a.userId, (tx) =>
      tx.execute<{ dow: number; bucket: number; median_score: string | null; posts: number }>(
        dsql`select * from posting_heatmap(${acc}, '2026-09-06T00:00:00Z'::timestamptz, '2026-09-13T00:00:00Z'::timestamptz)
             order by dow, bucket`,
      ),
    )
    expect(rows.map((r) => ({ ...r, median_score: r.median_score === null ? null : Number(r.median_score) }))).toEqual([
      { dow: 0, bucket: 7, median_score: 4, posts: 2 },
      { dow: 2, bucket: 4, median_score: null, posts: 1 },
    ])
  })
})

describe('rivals_summary', () => {
  it('rivals_summary: LinkedIn tem mediana de engajamento (views nulas) e Instagram a de views', async () => {
    const c = await createTestUser({ companyName: 'Rivais Redes' })
    created.push(c.userId)
    const ig = await newAccount(c, 'rival', uniq('rival_ig'), 'instagram')
    const li = await newAccount(c, 'rival', uniq('rival_li'), 'linkedin')
    await newPost(c, ig, { postedAt: '2026-09-02T12:00:00Z', views: 10, likes: 1 })
    await newPost(c, ig, { postedAt: '2026-09-03T12:00:00Z', views: 30, likes: 1 })
    for (const [day, likes, comments] of [[2, 10, 0], [3, 10, 5], [4, 20, 10]] as const) {
      await adminSql`
        insert into post (company_id, account_id, platform, external_id, format, posted_at, likes, comments, shares, analysis_status)
        values (${c.companyId}, ${li}, 'linkedin', ${uniq('lp')}, 'text', ${`2026-09-0${day}T12:00:00Z`}, ${likes}, ${comments}, 1, 'pending')`
    }
    const rows = await withUser(sql, c.userId, (tx) =>
      tx.execute<{ account_id: string; median_views: string | null; median_score_metric: string | null; score_metric: string }>(
        dsql`select * from rivals_summary(${c.companyId}, ${FROM}::timestamptz, ${TO}::timestamptz)`,
      ),
    )
    const byId = Object.fromEntries(rows.map((r) => [r.account_id, r]))
    expect(byId[ig]).toMatchObject({ score_metric: 'views' })
    expect(Number(byId[ig]!.median_score_metric)).toBe(20)
    expect(byId[li]).toMatchObject({ median_views: null, score_metric: 'engagement' })
    // likes + 2*comments + 3*shares: 13, 23, 43 -> mediana 23
    expect(Number(byId[li]!.median_score_metric)).toBe(23)
  })

  it('rivals_summary só traz kind rival da company pedida', async () => {
    // Company própria para não misturar com as contas rival dos outros testes.
    const c = await createTestUser({ companyName: 'Rivais C' })
    created.push(c.userId)
    await newAccount(c, 'own', uniq('own_c'))
    await newAccount(c, 'reference', uniq('ref_c'))
    const r1 = await newAccount(c, 'rival', uniq('rival_c'))
    const r2 = await newAccount(c, 'rival', uniq('rival_vazio'))
    await snapshot(c, r1, '2026-08-30T12:00:00Z', 1500)
    await snapshot(c, r1, '2026-09-06T12:00:00Z', 2000)
    await newPost(c, r1, { postedAt: '2026-09-02T12:00:00Z', views: 10 })
    await newPost(c, r1, { postedAt: '2026-09-03T12:00:00Z', views: 20 })
    await newPost(c, r1, { postedAt: '2026-09-04T12:00:00Z', views: 30 })
    await newPost(c, r1, { postedAt: '2026-08-20T12:00:00Z', views: 999 })
    await newAccount(b, 'rival')

    const rows = await withUser(sql, c.userId, (tx) =>
      tx.execute<{
        account_id: string
        handle: string
        display_name: string
        followers: number | null
        followers_growth: number | null
        posts: number
        median_views: string | null
      }>(dsql`select * from rivals_summary(${c.companyId}, ${FROM}::timestamptz, ${TO}::timestamptz)`),
    )
    const byId = Object.fromEntries(rows.map((r) => [r.account_id, r]))
    expect(Object.keys(byId).sort()).toEqual([r1, r2].sort())
    expect(byId[r1]).toMatchObject({ followers: 2000, followers_growth: 500, posts: 3, display_name: 'Nome rival' })
    expect(Number(byId[r1]!.median_views)).toBe(20)
    expect(byId[r2]).toMatchObject({ followers: null, followers_growth: null, posts: 0, median_views: null })
  })
})

describe('search_posts', () => {
  it('search_posts ordena por similaridade e filtra por kind', async () => {
    const c = await createTestUser({ companyName: 'Busca C' })
    created.push(c.userId)
    const own = await newAccount(c, 'own', uniq('own_busca'))
    const rival = await newAccount(c, 'rival', uniq('rival_busca'))
    const p1 = await newPost(c, own, { postedAt: '2026-09-01T00:00:00Z', status: 'done' })
    const p2 = await newPost(c, rival, { postedAt: '2026-09-01T00:00:00Z', status: 'done' })
    const p3 = await newPost(c, rival, { postedAt: '2026-09-01T00:00:00Z', status: 'done' })
    const pending = await newPost(c, own, { postedAt: '2026-09-01T00:00:00Z', status: 'pending' })
    await analysis(c, p1, 'modelo-a', vec(1))
    await analysis(c, p1, 'modelo-b', vec(0, 1))
    await analysis(c, p2, 'modelo-a', vec(0.8, 0.6))
    await analysis(c, p3, 'modelo-a', vec(0, 1))
    await analysis(c, pending, 'modelo-a', vec(1))

    const search = (kind: string | null, limit = 10) =>
      withUser(sql, c.userId, (tx) =>
        tx.execute<{ post_id: string; similarity: number }>(
          dsql`select * from search_posts(${c.companyId}, ${vec(1)}::extensions.vector, ${kind}::account_kind, ${limit})`,
        ),
      )

    const all = await search(null)
    expect(all.map((r) => r.post_id)).toEqual([p1, p2, p3])
    expect(all.map((r) => Math.round(r.similarity * 100) / 100)).toEqual([1, 0.8, 0])

    const rivals = await search('rival')
    expect(rivals.map((r) => r.post_id)).toEqual([p2, p3])

    expect((await search(null, 1)).map((r) => r.post_id)).toEqual([p1])
  })
})

describe('isolamento', () => {
  it('B não enxerga nada de A pelas funções (security invoker)', async () => {
    const acc = await newAccount(a, 'rival')
    await snapshot(a, acc, '2026-09-02T12:00:00Z', 700)
    const p = await newPost(a, acc, { postedAt: '2026-09-02T12:00:00Z', views: 100, status: 'done' })
    await analysis(a, p, 'modelo-a', vec(1))

    const [s] = await summaryOf(b, acc)
    expect(s).toMatchObject({ followers_now: null, followers_start: null, views: null, posts: 0 })

    const run = (q: ReturnType<typeof dsql>) => withUser(sql, b.userId, (tx) => tx.execute(q))
    expect(await run(dsql`select * from followers_series(${acc}, ${FROM}::timestamptz, ${TO}::timestamptz)`)).toHaveLength(0)
    expect(await run(dsql`select * from posting_heatmap(${acc}, ${FROM}::timestamptz, ${TO}::timestamptz)`)).toHaveLength(0)
    expect(await run(dsql`select * from rivals_summary(${a.companyId}, ${FROM}::timestamptz, ${TO}::timestamptz)`)).toHaveLength(0)
    expect(
      await run(dsql`select * from search_posts(${a.companyId}, ${vec(1)}::extensions.vector, null, 10)`),
    ).toHaveLength(0)

    // authenticated (web) também executa, com a mesma RLS.
    const viaWeb = await asAuthenticated(
      sql,
      b.userId,
      (tx) => tx`select * from followers_series(${acc}, ${FROM}::timestamptz, ${TO}::timestamptz)`,
    )
    expect(viaWeb).toHaveLength(0)
    const own = await asAuthenticated(
      sql,
      a.userId,
      (tx) => tx`select * from followers_series(${acc}, ${FROM}::timestamptz, ${TO}::timestamptz)`,
    )
    expect(own).toHaveLength(1)
  })

  it('funções de leitura são security invoker com search_path fixo; anon não executa', async () => {
    const rows = await adminSql<{ proname: string; prosecdef: boolean; config: string[] | null; anon: boolean }[]>`
      select p.proname, p.prosecdef, p.proconfig as config,
             has_function_privilege('anon', p.oid, 'execute') as anon
      from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.proname in ('dashboard_summary', 'followers_series', 'posting_heatmap', 'rivals_summary', 'search_posts', 'admin_companies')
      order by p.proname`
    expect(rows.map((r) => [r.proname, r.prosecdef, r.config, r.anon])).toEqual([
      ['admin_companies', true, ['search_path=""'], false],
      ['dashboard_summary', false, ['search_path=""'], false],
      ['followers_series', false, ['search_path=""'], false],
      ['posting_heatmap', false, ['search_path=""'], false],
      ['rivals_summary', false, ['search_path=""'], false],
      ['search_posts', false, ['search_path=""'], false],
    ])
  })
})

describe('admin_companies', () => {
  it('admin_companies recusa quem não é superadmin e lista para o superadmin', async () => {
    const err = await pgErrorOf(asAuthenticated(sql, a.userId, (tx) => tx`select * from admin_companies()`))
    expect(err.code).toBe('42501')

    // app_user (core/MCP `list_companies`) também executa, com a mesma checagem de superadmin.
    const appUser = await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(dsql`select * from admin_companies()`)))
    expect(appUser.code).toBe('42501')
    const viaCore = await withUser(sql, admin.userId, (tx) => tx.execute(dsql`select company_id from admin_companies()`))
    expect([...viaCore].some((r) => r.company_id === a.companyId)).toBe(true)

    const handle = uniq('own_admin')
    const own = await newAccount(b, 'own', handle)
    await adminSql`update account set status = 'paused' where id = ${own}`
    const rival = await newAccount(b, 'rival')
    await newPost(b, own, { postedAt: '2026-09-02T12:00:00Z', views: 1 })
    await newPost(b, rival, { postedAt: '2026-09-02T12:00:00Z', views: 1 })
    await adminSql`
      insert into job (company_id, kind, origin, created_at)
      values (${b.companyId}, 'sync_account', 'web', '2026-09-05T12:00:00Z')`
    await adminSql`update auth.users set last_sign_in_at = '2026-09-06T12:00:00Z' where id = ${b.userId}`

    const rows = await asAuthenticated(sql, admin.userId, (tx) => tx`select * from admin_companies()`)
    const mine = rows.find((r) => r.company_id === b.companyId)
    expect(mine).toMatchObject({
      name: 'Frontend B',
      owner_email: `fulano-${b.userId}@teste.dev`,
      own_handle: handle,
      own_status: 'paused',
      posts: 2,
    })
    expect(mine!.rivals).toBeGreaterThanOrEqual(1)
    // createSql devolve timestamptz como texto.
    expect(new Date(mine!.last_job_at)).toEqual(new Date('2026-09-05T12:00:00Z'))
    expect(new Date(mine!.owner_last_sign_in_at)).toEqual(new Date('2026-09-06T12:00:00Z'))
    expect(rows.some((r) => r.company_id === a.companyId)).toBe(true)
  })
})

describe('delete de post', () => {
  it('app_user apaga post da própria company e o cascade leva snapshots e análises', async () => {
    const acc = await newAccount(a, 'rival')
    const p = await newPost(a, acc, { postedAt: '2026-09-02T12:00:00Z', views: 1 })
    await adminSql`insert into post_snapshot (company_id, post_id, captured_at, views) values (${a.companyId}, ${p}, now(), 1)`
    await analysis(a, p, 'modelo-a', vec(1))

    const deleted = await withUser(sql, a.userId, (tx) =>
      tx.execute<{ id: string }>(dsql`delete from post where id = ${p} returning id`),
    )
    expect(deleted.map((r) => r.id)).toEqual([p])
    const [left] = await adminSql<{ snaps: number; analyses: number }[]>`
      select (select count(*)::int from post_snapshot where post_id = ${p}) as snaps,
             (select count(*)::int from post_analysis where post_id = ${p}) as analyses`
    expect(left).toEqual({ snaps: 0, analyses: 0 })
  })

  it('app_user não apaga post de outra company', async () => {
    const acc = await newAccount(b, 'rival')
    const p = await newPost(b, acc, { postedAt: '2026-09-02T12:00:00Z', views: 1 })
    const deleted = await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`delete from post where id = ${p} returning id`),
    )
    expect(deleted).toHaveLength(0)
    const [row] = await adminSql<{ n: number }[]>`select count(*)::int as n from post where id = ${p}`
    expect(row!.n).toBe(1)
  })
})

describe('job e realtime', () => {
  it('job aceita kind reanalyze_post', async () => {
    const [row] = await adminSql<{ kind: string }[]>`
      insert into job (company_id, kind, origin) values (${a.companyId}, 'reanalyze_post', 'web') returning kind`
    expect(row!.kind).toBe('reanalyze_post')
    const err = await pgErrorOf(adminSql`insert into job (company_id, kind, origin) values (${a.companyId}, 'outro', 'web')`)
    expect(err.message).toMatch(/violates check constraint/)
  })

  it('account está na publicação do realtime', async () => {
    const rows = await adminSql<{ tablename: string }[]>`
      select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'`
    expect(rows.map((r) => r.tablename)).toEqual(expect.arrayContaining(['account', 'job', 'post']))
  })

  it('post tem replica identity full (DELETE chega ao canal filtrado por company_id)', async () => {
    const [row] = await adminSql<{ relreplident: string }[]>`
      select relreplident from pg_class where oid = 'public.post'::regclass`
    expect(row!.relreplident).toBe('f')
  })
})

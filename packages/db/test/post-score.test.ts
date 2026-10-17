import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '../src/testing.js'

type Row = { score_metric?: string; external_id: string; baseline_median: string | null; outlier_score: string | null; outlier_tier: string | null }

let sql: Sql
let a: { userId: string; companyId: string }
let b: { userId: string; companyId: string }
const created: string[] = []
const T0 = Date.UTC(2026, 0, 1)

async function newAccount(companyId: string, userId: string, handle: string): Promise<string> {
  const creatorId = await creatorFor(companyId, 'rival')
  const [row] = await adminSql`
    insert into account (company_id, creator_id, kind, platform, handle, origin, created_by)
    values (${companyId}, ${creatorId}, 'rival', 'instagram', ${handle}, 'web', ${userId}) returning id`
  return row!.id
}

/** Insere posts na ordem, um por dia a partir de `startDay`; `views: null` = sem métrica. */
async function insertPosts(
  companyId: string,
  accountId: string,
  prefix: string,
  views: (number | null)[],
  startDay = 0,
): Promise<void> {
  for (const [i, v] of views.entries()) {
    const day = startDay + i
    await adminSql`
      insert into post (company_id, account_id, platform, external_id, format, posted_at, views)
      values (${companyId}, ${accountId}, 'instagram', ${`${prefix}_${day}`}, 'reel',
              ${new Date(T0 + day * 86_400_000)}, ${v})`
  }
}

async function scoresOf(userId: string, accountId: string): Promise<Row[]> {
  return withUser(sql, userId, (tx) =>
    tx.execute<Row>(dsql`
      select external_id, score_metric, baseline_median, outlier_score, outlier_tier
      from post_with_score where account_id = ${accountId} order by posted_at`),
  ) as Promise<Row[]>
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Score A' })
  b = await createTestUser({ companyName: 'Score B' })
  created.push(a.userId, b.userId)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function newLinkedin(companyId: string, userId: string, handle: string): Promise<string> {
  const creatorId = await creatorFor(companyId, 'rival')
  const [row] = await adminSql`
    insert into account (company_id, creator_id, kind, platform, handle, origin, created_by)
    values (${companyId}, ${creatorId}, 'rival', 'linkedin', ${handle}, 'web', ${userId}) returning id`
  return row!.id
}

async function insertLinkedin(companyId: string, accountId: string, prefix: string, eng: [number, number, number][]) {
  for (const [i, [l, c, s]] of eng.entries()) {
    await adminSql`
      insert into post (company_id, account_id, platform, external_id, format, posted_at, likes, comments, shares)
      values (${companyId}, ${accountId}, 'linkedin', ${`${prefix}_${i}`}, 'text',
              ${new Date(T0 + i * 86_400_000)}, ${l}, ${c}, ${s})`
  }
}

describe('post_with_score', () => {
  it('score do LinkedIn usa engajamento', async () => {
    const acc = await newLinkedin(a.companyId, a.userId, 'score_li')
    await insertLinkedin(a.companyId, acc, 'li', [...Array<[number, number, number]>(20).fill([10, 0, 0]), [10, 5, 0]])
    const rows = await scoresOf(a.userId, acc)
    const last = rows[20]!
    expect(Number(last.baseline_median)).toBe(10)
    expect(Number(last.outlier_score)).toBe(2)
    expect(last.score_metric).toBe('engagement')
  })

  it('mediana zero dá score nulo', async () => {
    const acc = await newLinkedin(a.companyId, a.userId, 'score_li_zero')
    await insertLinkedin(a.companyId, acc, 'liz', [...Array<[number, number, number]>(20).fill([0, 0, 0]), [5, 0, 0]])
    const rows = await scoresOf(a.userId, acc)
    expect(rows[20]!.outlier_score).toBeNull()
  })

  it('instagram continua por views', async () => {
    const acc = await newAccount(a.companyId, a.userId, 'score_ig_metric')
    await insertPosts(a.companyId, acc, 'igm', [100, 100, 100, 100, 100, 500])
    const rows = await scoresOf(a.userId, acc)
    expect(rows[5]!.score_metric).toBe('views')
    expect(Number(rows[5]!.outlier_score)).toBe(5)
  })

  it('6º post com 5 anteriores de 100 views → score 5, viral', async () => {
    const acc = await newAccount(a.companyId, a.userId, 'score_basico')
    await insertPosts(a.companyId, acc, 'basico', [100, 100, 100, 100, 100, 500])
    const rows = await scoresOf(a.userId, acc)
    expect(rows).toHaveLength(6)
    expect(Number(rows[5]!.baseline_median)).toBe(100)
    expect(Number(rows[5]!.outlier_score)).toBe(5)
    expect(rows[5]!.outlier_tier).toBe('viral')
  })

  it('posts com menos de 5 anteriores → score null', async () => {
    const acc = await newAccount(a.companyId, a.userId, 'score_poucos')
    await insertPosts(a.companyId, acc, 'poucos', [100, 100, 100, 100, 100, 500])
    const rows = await scoresOf(a.userId, acc)
    for (const r of rows.slice(0, 5)) {
      expect(r.outlier_score).toBeNull()
      expect(r.outlier_tier).toBeNull()
    }
  })

  it('usa só os 20 anteriores', async () => {
    const acc = await newAccount(a.companyId, a.userId, 'score_janela')
    // 25 antigos com 1000, depois 20 com 10, depois o alvo com 100.
    await insertPosts(a.companyId, acc, 'janela', [...Array(25).fill(1000), ...Array(20).fill(10), 100])
    const rows = await scoresOf(a.userId, acc)
    const last = rows[rows.length - 1]!
    expect(Number(last.baseline_median)).toBe(10) // com histórico inteiro seria 1000
    expect(Number(last.outlier_score)).toBe(10)
    expect(last.outlier_tier).toBe('viral')
  })

  it('janela é exatamente 20: um post a mais ou a menos muda a mediana', async () => {
    const acc = await newAccount(a.companyId, a.userId, 'score_vinte')
    // Anteriores ao alvo, do mais antigo ao mais novo: 1000, 10×10, 10×100.
    // 20 anteriores (sem o 1000) → mediana (10 + 100) / 2 = 55.
    // Com 21 (entra o 1000) ou 19 (sai também um 10) a mediana seria 100.
    await insertPosts(a.companyId, acc, 'vinte', [1000, ...Array(10).fill(10), ...Array(10).fill(100), 110])
    const rows = await scoresOf(a.userId, acc)
    const last = rows[rows.length - 1]!
    expect(Number(last.baseline_median)).toBe(55)
    expect(Number(last.outlier_score)).toBe(2)
    expect(last.outlier_tier).toBe('hit') // 2.0 exato é hit
  })

  it('limites exatos: 2.0 é hit, 0.5 é average', async () => {
    const accHit = await newAccount(a.companyId, a.userId, 'score_limite_hit')
    await insertPosts(a.companyId, accHit, 'limite_hit', [100, 100, 100, 100, 100, 200])
    const hit = (await scoresOf(a.userId, accHit))[5]!
    expect(Number(hit.outlier_score)).toBe(2)
    expect(hit.outlier_tier).toBe('hit')

    const accAvg = await newAccount(a.companyId, a.userId, 'score_limite_avg')
    await insertPosts(a.companyId, accAvg, 'limite_avg', [100, 100, 100, 100, 100, 50])
    const avg = (await scoresOf(a.userId, accAvg))[5]!
    expect(Number(avg.outlier_score)).toBe(0.5)
    expect(avg.outlier_tier).toBe('average')
  })

  it('ignora posts sem views na janela e na contagem', async () => {
    const acc = await newAccount(a.companyId, a.userId, 'score_nulos')
    await insertPosts(a.companyId, acc, 'nulos', [100, null, 100, null, 100, 100, 200])
    const rows = await scoresOf(a.userId, acc)
    // alvo (200) tem só 4 anteriores com views → null
    expect(rows[6]!.outlier_score).toBeNull()
    // post sem views não tem score
    expect(rows[1]!.outlier_score).toBeNull()
    await insertPosts(a.companyId, acc, 'nulos', [100, 300], 7)
    const after = await scoresOf(a.userId, acc)
    expect(Number(after[8]!.baseline_median)).toBe(100) // 5 anteriores com views; nulos fora
    expect(Number(after[8]!.outlier_score)).toBe(3)
    expect(after[8]!.outlier_tier).toBe('hit')
  })

  it('mediana 0 → score null', async () => {
    const acc = await newAccount(a.companyId, a.userId, 'score_zero')
    await insertPosts(a.companyId, acc, 'zero', [0, 0, 0, 0, 0, 50])
    const rows = await scoresOf(a.userId, acc)
    expect(Number(rows[5]!.baseline_median)).toBe(0)
    expect(rows[5]!.outlier_score).toBeNull()
    expect(rows[5]!.outlier_tier).toBeNull()
  })

  it('faixas: 1.5 above_average, 1 average, 0.4 below_average', async () => {
    const acc = await newAccount(a.companyId, a.userId, 'score_faixas')
    await insertPosts(a.companyId, acc, 'faixas', [100, 100, 100, 100, 100, 150])
    // a janela muda a cada post; confere só o 6º
    expect(((await scoresOf(a.userId, acc))[5]!).outlier_tier).toBe('above_average')
    const acc2 = await newAccount(a.companyId, a.userId, 'score_faixas2')
    await insertPosts(a.companyId, acc2, 'faixas2', [100, 100, 100, 100, 100, 100])
    expect(((await scoresOf(a.userId, acc2))[5]!).outlier_tier).toBe('average')
    const acc3 = await newAccount(a.companyId, a.userId, 'score_faixas3')
    await insertPosts(a.companyId, acc3, 'faixas3', [100, 100, 100, 100, 100, 40])
    expect(((await scoresOf(a.userId, acc3))[5]!).outlier_tier).toBe('below_average')
  })

  it('B não vê scores de A pela view', async () => {
    const accA = await newAccount(a.companyId, a.userId, 'score_iso')
    await insertPosts(a.companyId, accA, 'iso', [100, 100, 100, 100, 100, 500])
    const rows = await withUser(sql, b.userId, (tx) =>
      tx.execute<{ company_id: string }>(dsql`select company_id from post_with_score`),
    )
    expect(rows.filter((r) => r.company_id === a.companyId)).toHaveLength(0)
  })

  it('anon não lê a view; authenticated e app_user leem', async () => {
    const [row] = await adminSql<{ anon: boolean; authenticated: boolean; app_user: boolean }[]>`
      select has_table_privilege('anon', 'public.post_with_score', 'select') as anon,
             has_table_privilege('authenticated', 'public.post_with_score', 'select') as authenticated,
             has_table_privilege('app_user', 'public.post_with_score', 'select') as app_user`
    expect(row).toEqual({ anon: false, authenticated: true, app_user: true })
  })
})

import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, asAuthenticated, createTestUser, databaseUrl, deleteTestUsers } from '../src/testing.js'

// I — coletas: status `canceled`, `cancel_job` e `job_item`.

type TestUser = { userId: string; companyId: string }
type JobRow = {
  id: string | null
  status: string | null
  progress: number | null
  finished_at: Date | null
  canceled_at: Date | null
  canceled_by: string | null
}

let sql: Sql
let a: TestUser
let b: TestUser
const created: string[] = []

async function pgErrorOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    const err = e as Error & { cause?: Error }
    return err.cause?.message ?? err.message
  }
  throw new Error('esperava erro, mas a consulta passou')
}

async function newJob(u: TestUser, status = 'running', total: number | null = 3): Promise<string> {
  const [row] = await adminSql<{ id: string }[]>`
    insert into job (company_id, kind, status, total, origin, created_by)
    values (${u.companyId}, 'ingest_account', ${status}::job_status, ${total}, 'web', ${u.userId}) returning id`
  return row!.id
}

const cancel = async (id: string, by: string | null) => {
  const [row] = await adminSql<JobRow[]>`select * from cancel_job(${id}, ${by})`
  return row!
}

async function newItem(u: TestUser, jobId: string): Promise<string> {
  const [row] = await adminSql<{ id: string }[]>`
    insert into job_item (company_id, job_id, position, external_id, fate, raw, source)
    values (${u.companyId}, ${jobId}, 0, 'abc', 'new', ${adminSql.json({ shortCode: 'abc' })}, 'apify') returning id`
  return row!.id
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Coletas A' })
  b = await createTestUser({ companyName: 'Coletas B' })
  created.push(a.userId, b.userId)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('cancel_job', () => {
  it('cancela job running: status, canceled_at, finished_at e canceled_by', async () => {
    const id = await newJob(a, 'running')
    const r = await cancel(id, a.userId)
    expect(r.status).toBe('canceled')
    expect(r.canceled_at).not.toBeNull()
    expect(r.finished_at).not.toBeNull()
    expect(r.canceled_by).toBe(a.userId)
  })

  it('cancela job queued', async () => {
    const id = await newJob(a, 'queued')
    expect((await cancel(id, null)).status).toBe('canceled')
  })

  it('job já fechado não muda (devolve nulo)', async () => {
    const id = await newJob(a, 'succeeded')
    const r = await cancel(id, a.userId)
    expect(r.id).toBeNull()
    const [row] = await adminSql<JobRow[]>`select * from job where id = ${id}`
    expect(row!.status).toBe('succeeded')
    expect(row!.canceled_at).toBeNull()
  })

  it('increment_job_progress não soma em job cancelado', async () => {
    const id = await newJob(a, 'running', 2)
    await cancel(id, a.userId)
    const [r] = await adminSql<JobRow[]>`select * from increment_job_progress(${id})`
    expect(r!.id).toBeNull()
    const [row] = await adminSql<JobRow[]>`select * from job where id = ${id}`
    expect(row!.status).toBe('canceled')
    expect(row!.progress).toBe(0)
  })

  it('authenticated e app_user não executam', async () => {
    const id = await newJob(a, 'running')
    await expect(asAuthenticated(sql, a.userId, (tx) => tx`select * from cancel_job(${id}, ${a.userId})`)).rejects.toThrow(
      /permission denied/,
    )
    const msg = await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(dsql`select * from cancel_job(${id}, ${a.userId})`)))
    expect(msg).toMatch(/permission denied/)
  })
})

describe('job_item', () => {
  it('a company lê os próprios itens e não os de outra', async () => {
    const jobA = await newJob(a)
    const jobB = await newJob(b)
    const itemA = await newItem(a, jobA)
    await newItem(b, jobB)
    const seen = await asAuthenticated(sql, a.userId, (tx) => tx<{ id: string }[]>`select id from job_item`)
    expect(seen.map((r) => r.id)).toEqual([itemA])
    const viaApp = await withUser(sql, a.userId, (tx) => tx.execute<{ id: string }>(dsql`select id from job_item`))
    expect([...viaApp].map((r) => r.id)).toEqual([itemA])
  })

  it('authenticated e app_user não escrevem', async () => {
    const jobA = await newJob(a)
    await expect(
      asAuthenticated(
        sql,
        a.userId,
        (tx) => tx`insert into job_item (company_id, job_id, position, fate, raw, source)
          values (${a.companyId}, ${jobA}, 0, 'new', '{}', 'apify')`,
      ),
    ).rejects.toThrow(/permission denied/)
    const msg = await pgErrorOf(
      withUser(sql, a.userId, (tx) =>
        tx.execute(dsql`insert into job_item (company_id, job_id, position, fate, raw, source)
          values (${a.companyId}, ${jobA}, 0, 'new', '{}', 'apify')`),
      ),
    )
    expect(msg).toMatch(/permission denied/)
  })

  it('fate e source fora da lista são rejeitados', async () => {
    const jobA = await newJob(a)
    const bad = (fate: string, source: string) =>
      pgErrorOf(adminSql`insert into job_item (company_id, job_id, position, fate, raw, source)
        values (${a.companyId}, ${jobA}, 0, ${fate}, '{}', ${source})`)
    expect(await bad('analyzed', 'apify')).toMatch(/violates check constraint/)
    expect(await bad('new', 'meta')).toMatch(/violates check constraint/)
  })

  it('apagar o job apaga os itens', async () => {
    const jobA = await newJob(a)
    const item = await newItem(a, jobA)
    await adminSql`delete from job where id = ${jobA}`
    const rows = await adminSql`select 1 from job_item where id = ${item}`
    expect(rows).toHaveLength(0)
  })
})

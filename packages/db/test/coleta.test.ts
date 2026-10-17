import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, asAuthenticated, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '../src/testing.js'

type TestUser = { userId: string; companyId: string }
type JobRow = { id: string; status: string; progress: number; total: number | null; finished_at: Date | null; started_at: Date | null }

let sql: Sql
let a: TestUser
const created: string[] = []

/** Mensagem do erro do Postgres; o drizzle embrulha o erro original em `cause`. */
async function pgErrorOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    const err = e as Error & { cause?: Error }
    return err.cause?.message ?? err.message
  }
  throw new Error('esperava erro, mas a consulta passou')
}

async function newJob(total: number | null, status = 'queued'): Promise<string> {
  const [row] = await adminSql<{ id: string }[]>`
    insert into job (company_id, kind, status, total, origin, created_by)
    values (${a.companyId}, 'ingest_account', ${status}::job_status, ${total}, 'web', ${a.userId}) returning id`
  return row!.id
}

const increment = async (id: string) => {
  const [row] = await adminSql<JobRow[]>`select * from increment_job_progress(${id})`
  return row!
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Coleta A' })
  created.push(a.userId)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('increment_job_progress', () => {
  it('fecha o job no último item', async () => {
    const id = await newJob(2)
    const first = await increment(id)
    expect(first.progress).toBe(1)
    expect(first.status).not.toBe('succeeded')
    expect(first.finished_at).toBeNull()
    const second = await increment(id)
    expect(second.progress).toBe(2)
    expect(second.status).toBe('succeeded')
    expect(second.finished_at).not.toBeNull()
  })

  it('total nulo: incrementa sem fechar', async () => {
    const id = await newJob(null)
    const r = await increment(id)
    expect(r.progress).toBe(1)
    expect(r.status).not.toBe('succeeded')
    expect(r.finished_at).toBeNull()
  })

  it('job queued vira running ao receber progresso', async () => {
    const id = await newJob(5)
    const r = await increment(id)
    expect(r.status).toBe('running')
    expect(r.started_at).not.toBeNull()
  })

  it('não reabre nem altera status de job já failed ou succeeded', async () => {
    const failed = await newJob(1, 'failed')
    const r = await increment(failed)
    expect(r.status).toBe('failed')
    expect(r.finished_at).toBeNull()
    const done = await newJob(1)
    const first = await increment(done)
    expect(first.status).toBe('succeeded')
    const again = await increment(done)
    expect(again.status).toBe('succeeded')
    expect(again.finished_at).toEqual(first.finished_at)
  })

  it('chamadas concorrentes fecham exatamente uma vez', async () => {
    const id = await newJob(10)
    const results = await Promise.all(Array.from({ length: 10 }, () => increment(id)))
    expect(results.map((r) => r.progress).sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(results.filter((r) => r.status === 'succeeded')).toHaveLength(1)
    const [row] = await adminSql<JobRow[]>`select * from job where id = ${id}`
    expect(row!.status).toBe('succeeded')
    expect(row!.progress).toBe(10)
  })

  it('job inexistente devolve nulo', async () => {
    const [row] = await adminSql<JobRow[]>`select * from increment_job_progress(gen_random_uuid())`
    expect(row!.id).toBeNull()
  })

  it('authenticated não executa', async () => {
    const id = await newJob(2)
    await expect(
      asAuthenticated(sql, a.userId, (tx) => tx`select * from increment_job_progress(${id})`),
    ).rejects.toThrow(/permission denied/)
  })

  it('app_user (withUser) não executa', async () => {
    const id = await newJob(2)
    const msg = await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(dsql`select * from increment_job_progress(${id})`)))
    expect(msg).toMatch(/permission denied/)
  })

  it('anon e public não executam', async () => {
    const [r] = await adminSql<{ anon: boolean; pub: boolean }[]>`
      select has_function_privilege('anon', 'public.increment_job_progress(uuid)', 'execute') as anon,
             has_function_privilege('public', 'public.increment_job_progress(uuid)', 'execute') as pub`
    expect(r).toEqual({ anon: false, pub: false })
  })
})

describe('realtime', () => {
  it('job e post estão na publicação do realtime', async () => {
    const rows = await adminSql<{ tablename: string }[]>`
      select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'`
    const names = rows.map((r) => r.tablename)
    expect(names).toEqual(expect.arrayContaining(['job', 'post']))
  })
})

describe('normalização de handle e subreddit', () => {
  const insertAccount = async (handle: string) => {
    const creatorId = await creatorFor(a.companyId, 'rival')
    return withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`insert into account (company_id, creator_id, kind, platform, handle, origin, created_by)
        values (${a.companyId}, ${creatorId}, 'rival', 'instagram', ${handle}, 'web', ${a.userId})`),
    )
  }
  const insertSub = (name: string) =>
    withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`insert into subreddit (company_id, name, origin, created_by)
        values (${a.companyId}, ${name}, 'web', ${a.userId})`),
    )

  it.each(['Maiusculo', '@arroba', '@Misto'])('account.handle %s é rejeitado', async (h) => {
    expect(await pgErrorOf(insertAccount(h))).toMatch(/violates check constraint/)
  })

  it('account.handle minúsculo sem @ passa', async () => {
    await insertAccount(`ok_handle_${a.userId.slice(0, 6)}`)
  })

  it('update de handle para valor inválido é rejeitado', async () => {
    const [acc] = await adminSql<{ id: string }[]>`
      insert into account (company_id, kind, platform, handle, origin)
      values (${a.companyId}, 'reference', 'instagram', ${`upd_${a.userId.slice(0, 6)}`}, 'web') returning id`
    const msg = await pgErrorOf(
      withUser(sql, a.userId, (tx) => tx.execute(dsql`update account set handle = '@Novo' where id = ${acc!.id}`)),
    )
    expect(msg).toMatch(/violates check constraint/)
  })

  it.each(['Fitness', 'r/fitness', '/r/fitness', '/r/Fitness'])('subreddit.name %s é rejeitado', async (n) => {
    expect(await pgErrorOf(insertSub(n))).toMatch(/violates check constraint/)
  })

  it('subreddit.name minúsculo sem prefixo passa', async () => {
    await insertSub(`fitness_${a.userId.slice(0, 6)}`)
  })
})

describe('default privileges futuros', () => {
  it('tabela e sequência novas não ganham MAINTAIN nem privilégios de sequência', async () => {
    const ROLLBACK = new Error('rollback')
    await expect(
      adminSql.begin(async (tx) => {
        await tx`create table public.__acl_probe2 (id serial)`
        const rows = await tx<{ role: string; priv: string }[]>`
          select r.role, p.priv
          from (values ('authenticated'), ('anon'), ('app_user')) r(role)
          cross join (values ('MAINTAIN')) p(priv)
          where has_table_privilege(r.role, 'public.__acl_probe2', p.priv)`
        expect(rows).toEqual([])
        const seq = await tx<{ role: string; priv: string }[]>`
          select r.role, p.priv
          from (values ('authenticated'), ('anon'), ('app_user')) r(role)
          cross join (values ('USAGE'), ('SELECT'), ('UPDATE')) p(priv)
          where has_sequence_privilege(r.role, 'public.__acl_probe2_id_seq', p.priv)`
        expect(seq).toEqual([])
        throw ROLLBACK
      }),
    ).rejects.toBe(ROLLBACK)
  })
})

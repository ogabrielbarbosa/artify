import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, asAuthenticated, createTestUser, databaseUrl, deleteTestUsers } from '../src/testing.js'

type U = { userId: string; companyId: string }

let sql: Sql
let a: U
let b: U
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

const insert = (companyId: string, profileId: string | null) =>
  dsql`insert into mcp_audit_log (company_id, profile_id, client_id, client_name, tool, duration_ms, error_code)
    values (${companyId}, ${profileId}, 'cli', 'Claude', 'get_workspace', 12, null) returning id`

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Auditoria A' })
  b = await createTestUser({ companyName: 'Auditoria B' })
  created.push(a.userId, b.userId)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('mcp_audit_log', () => {
  it('tem duration_ms e error_code', async () => {
    const rows = await adminSql<{ column_name: string }[]>`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'mcp_audit_log'`
    expect(rows.map((r) => r.column_name)).toEqual(expect.arrayContaining(['duration_ms', 'error_code']))
  })

  it('tem índice (profile_id, client_id, created_at) para o histórico por app conectado', async () => {
    const rows = await adminSql<{ indexdef: string }[]>`
      select indexdef from pg_indexes
      where schemaname = 'public' and tablename = 'mcp_audit_log'
        and indexname = 'mcp_audit_log_profile_client_created_idx'`
    expect(rows).toHaveLength(1)
    expect(rows[0]!.indexdef).toContain('(profile_id, client_id, created_at)')
  })

  it('app_user insere em mcp_audit_log só para si e para a própria company', async () => {
    const ok = await withUser(sql, a.userId, (tx) => tx.execute(insert(a.companyId, a.userId)))
    expect(ok).toHaveLength(1)
    // company alheia
    expect(await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(insert(b.companyId, a.userId))))).toMatch(
      /row-level security/,
    )
    // profile_id de outro usuário
    expect(await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(insert(a.companyId, b.userId))))).toMatch(
      /row-level security/,
    )
    // profile_id nulo
    expect(await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(insert(a.companyId, null))))).toMatch(
      /row-level security/,
    )
  })

  it('app_user não altera nem apaga o registro; authenticated não insere', async () => {
    const upd = await pgErrorOf(
      withUser(sql, a.userId, (tx) => tx.execute(dsql`update mcp_audit_log set tool = 'x' where company_id = ${a.companyId}`)),
    )
    expect(upd).toMatch(/permission denied/)
    const del = await pgErrorOf(
      withUser(sql, a.userId, (tx) => tx.execute(dsql`delete from mcp_audit_log where company_id = ${a.companyId}`)),
    )
    expect(del).toMatch(/permission denied/)
    const ins = await pgErrorOf(
      asAuthenticated(sql, a.userId, (tx) =>
        tx`insert into mcp_audit_log (company_id, profile_id, tool) values (${a.companyId}, ${a.userId}, 'x')`,
      ),
    )
    expect(ins).toMatch(/permission denied/)
  })
})

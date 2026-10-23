import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '../src/testing.js'

// A — ciclo de aprendizado: impressão digital do brief automático e índice de card parado.

let sql: Sql
let a: { userId: string; companyId: string }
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

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Ciclo A' })
  created.push(a.userId)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('ciclo de aprendizado', () => {
  it('content_brief.input_fingerprint existe e é text nulo', async () => {
    const [c] = await adminSql`
      select data_type, is_nullable from information_schema.columns
      where table_schema = 'public' and table_name = 'content_brief' and column_name = 'input_fingerprint'`
    expect({ ...c }).toEqual({ data_type: 'text', is_nullable: 'YES' })
  })

  it('app_user não atualiza input_fingerprint', async () => {
    const [b] = await adminSql<{ id: string }[]>`
      insert into public.content_brief (company_id, platform, body, origin, origin_detail, input_fingerprint)
      values (${a.companyId}, 'instagram', 'brief', 'automation', 'weekly_brief', 'abc') returning id`
    const msg = await pgErrorOf(
      withUser(sql, a.userId, (tx) =>
        tx.execute(dsql`update public.content_brief set input_fingerprint = 'x' where id = ${b!.id}::uuid`),
      ),
    )
    expect(msg).toMatch(/permission denied/)
  })

  it('índice parcial pipeline_card_open_updated_idx existe', async () => {
    const [i] = await adminSql<{ indexdef: string }[]>`
      select indexdef from pg_indexes where indexname = 'pipeline_card_open_updated_idx'`
    expect(i?.indexdef).toMatch(/\(company_id, updated_at\) WHERE .*idea.*script.*ready/)
  })
})

import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '../src/testing.js'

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
async function card() {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, origin) values (${a.companyId}, 'Card', 'web') returning id`
  return r!.id
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser()
  created.push(a.userId)
})
afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('publicação no pipeline_card', () => {
  it('padrão none e app_user não muda as colunas de publicação', async () => {
    const id = await card()
    const [r] = await adminSql`select publish_status, auto_publish, publish_state from pipeline_card where id = ${id}`
    expect(r).toMatchObject({ publish_status: 'none', auto_publish: false, publish_state: {} })
    for (const set of [dsql`publish_status = 'published'`, dsql`published_at = now()`, dsql`publish_state = '{}'`]) {
      expect(
        await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(dsql`update pipeline_card set ${set} where id = ${id}`))),
      ).toMatch(/permission denied/)
    }
  })

  it('agendado exige auto_publish e planned_for', async () => {
    const id = await card()
    expect(await pgErrorOf(adminSql`update pipeline_card set publish_status = 'scheduled' where id = ${id}`)).toMatch(
      /pipeline_card_scheduled_check/,
    )
    await adminSql`update pipeline_card set publish_status = 'scheduled', auto_publish = true, planned_for = now() where id = ${id}`
  })

  it('job_kind_check com a lista única', async () => {
    for (const kind of ['publish_card', 'render_carousel', 'voice_guide', 'collect_comments']) {
      await adminSql`insert into job (company_id, kind, origin) values (${a.companyId}, ${kind}, 'web')`
    }
    expect(await pgErrorOf(adminSql`insert into job (company_id, kind, origin) values (${a.companyId}, 'xyz', 'web')`)).toMatch(
      /job_kind_check/,
    )
  })

  it('week_quota conta published_at primeiro (se a função de B existir)', async () => {
    const [{ has }] = (await adminSql`select to_regprocedure('public.week_quota(uuid)') is not null as has`) as unknown as [
      { has: boolean },
    ]
    if (!has) return
    await adminSql`
      insert into pipeline_card (company_id, title, status, planned_for, published_at, origin)
      values (${a.companyId}, 'Publicado', 'published', now() - interval '8 days', now(), 'web')`
    const [q] = await adminSql`select * from public.week_quota(${a.companyId})`
    expect(q!.published).toBe(1)
  })
})

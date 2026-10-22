import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, schema, withUser, type Sql } from '../src/index.js'
import { adminSql, asAuthenticated, createTestUser, databaseUrl, makePlatformAdmin, deleteTestUsers } from '../src/testing.js'

let sql: Sql
let a: { userId: string; companyId: string }
let b: { userId: string; companyId: string }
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

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Perfil A' })
  b = await createTestUser({ companyName: 'Perfil B' })
  created.push(a.userId, b.userId)
  await adminSql`insert into business_profile (company_id, what_you_do) values (${b.companyId}, 'b')`
  await adminSql`update business_profile set updated_by = ${b.userId} where company_id = ${b.companyId}`
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('business_profile', () => {
  it('app_user inserts and updates own company row', async () => {
    await withUser(sql, a.userId, (tx) =>
      tx.insert(schema.businessProfile).values({ companyId: a.companyId, whatYouDo: 'x', updatedBy: a.userId }),
    )
    await withUser(sql, a.userId, (tx) =>
      tx
        .update(schema.businessProfile)
        .set({ whatYouDo: 'y', tones: ['a'] })
        .where(eq(schema.businessProfile.companyId, a.companyId)),
    )
    const [row] = await adminSql`select what_you_do, tones from business_profile where company_id = ${a.companyId}`
    expect(row!.what_you_do).toBe('y')
    expect(row!.tones).toEqual(['a'])
  })

  it('app_user cannot write another company', async () => {
    const msg = await pgErrorOf(
      withUser(sql, a.userId, (tx) =>
        tx.insert(schema.businessProfile).values({ companyId: b.companyId, whatYouDo: 'x' }),
      ),
    )
    expect(msg).toMatch(/row-level security/)
  })

  it('authenticated reads own, not other', async () => {
    const rows = await asAuthenticated(adminSql, a.userId, (tx) =>
      tx.unsafe('select company_id from business_profile'),
    )
    expect(rows.map((r) => r.company_id)).toEqual([a.companyId])
  })

  it('authenticated cannot write', async () => {
    const msg = await pgErrorOf(
      asAuthenticated(adminSql, a.userId, (tx) =>
        tx.unsafe(`update business_profile set what_you_do = 'z'`),
      ),
    )
    expect(msg).toMatch(/permission denied/)
    const msg2 = await pgErrorOf(
      asAuthenticated(adminSql, a.userId, (tx) =>
        tx.unsafe(`insert into business_profile (company_id) values ('${a.companyId}')`),
      ),
    )
    expect(msg2).toMatch(/permission denied/)
  })

  it('updated_by must be the caller', async () => {
    const msg = await pgErrorOf(
      withUser(sql, a.userId, (tx) =>
        tx
          .update(schema.businessProfile)
          .set({ updatedBy: b.userId })
          .where(eq(schema.businessProfile.companyId, a.companyId)),
      ),
    )
    expect(msg).toMatch(/row-level security/)
  })

  it('checks enums and list sizes', async () => {
    const upd = (set: Partial<typeof schema.businessProfile.$inferInsert>) =>
      withUser(sql, a.userId, (tx) =>
        tx.update(schema.businessProfile).set(set).where(eq(schema.businessProfile.companyId, a.companyId)),
      )
    expect(await pgErrorOf(upd({ market: 'x' }))).toMatch(/business_profile_market_check/)
    expect(await pgErrorOf(upd({ tones: ['a', 'b', 'c', 'd'] }))).toMatch(/business_profile_tones_check/)
  })

  it('another member can update a row last written by someone else', async () => {
    const c = await createTestUser({ companyName: 'Perfil C' })
    created.push(c.userId)
    await makePlatformAdmin(c.userId)
    await withUser(sql, c.userId, (tx) =>
      tx
        .update(schema.businessProfile)
        .set({ whatYouDo: 'por admin', updatedBy: c.userId })
        .where(eq(schema.businessProfile.companyId, b.companyId)),
    )
    const [row] = await adminSql`select what_you_do, updated_by from business_profile where company_id = ${b.companyId}`
    expect(row!.what_you_do).toBe('por admin')
    expect(row!.updated_by).toBe(c.userId)
  })

  it('cascade on company delete', async () => {
    await adminSql`delete from company where id = ${b.companyId}`
    const rows = await adminSql`select 1 from business_profile where company_id = ${b.companyId}`
    expect(rows.length).toBe(0)
  })
})

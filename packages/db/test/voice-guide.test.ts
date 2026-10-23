import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, schema, withUser, type Sql } from '../src/index.js'
import { adminSql, asAuthenticated, createTestUser, databaseUrl, deleteTestUsers } from '../src/testing.js'

let sql: Sql
let a: { userId: string; companyId: string }
let b: { userId: string; companyId: string }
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
  a = await createTestUser({ companyName: 'Voz A' })
  b = await createTestUser({ companyName: 'Voz B' })
  created.push(a.userId, b.userId)
  await adminSql`insert into business_profile (company_id, voice_guide, voice_guide_source) values (${b.companyId}, 'de b', 'auto')`
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('business_profile.voice_guide', () => {
  it('app_user edita voice_guide/source/updated_at da própria company', async () => {
    await withUser(sql, a.userId, (tx) =>
      tx.insert(schema.businessProfile).values({ companyId: a.companyId, updatedBy: a.userId }),
    )
    const at = new Date('2026-10-23T12:00:00Z')
    await withUser(sql, a.userId, (tx) =>
      tx
        .update(schema.businessProfile)
        .set({ voiceGuide: 'Fala direto.', voiceGuideSource: 'manual', voiceGuideUpdatedAt: at })
        .where(eq(schema.businessProfile.companyId, a.companyId)),
    )
    const [row] = await adminSql`
      select voice_guide, voice_guide_source, voice_guide_updated_at from business_profile where company_id = ${a.companyId}`
    expect(row!.voice_guide).toBe('Fala direto.')
    expect(row!.voice_guide_source).toBe('manual')
    expect(new Date(row!.voice_guide_updated_at).toISOString()).toBe(at.toISOString())
  })

  it('app_user não escreve voice_guide de outra company', async () => {
    const res = await withUser(sql, a.userId, (tx) =>
      tx
        .update(schema.businessProfile)
        .set({ voiceGuide: 'invadido' })
        .where(eq(schema.businessProfile.companyId, b.companyId))
        .returning({ id: schema.businessProfile.companyId }),
    )
    expect(res).toHaveLength(0)
    const [row] = await adminSql`select voice_guide from business_profile where company_id = ${b.companyId}`
    expect(row!.voice_guide).toBe('de b')
  })

  it('authenticated não escreve', async () => {
    const msg = await pgErrorOf(
      asAuthenticated(adminSql, a.userId, (tx) => tx.unsafe(`update business_profile set voice_guide = 'z'`)),
    )
    expect(msg).toMatch(/permission denied/)
  })

  it('app_user não grava voice_guide_post_count', async () => {
    const msg = await pgErrorOf(
      withUser(sql, a.userId, (tx) =>
        tx
          .update(schema.businessProfile)
          .set({ voiceGuidePostCount: 7 })
          .where(eq(schema.businessProfile.companyId, a.companyId)),
      ),
    )
    expect(msg).toMatch(/permission denied/)

    const c = await createTestUser({ companyName: 'Voz C' })
    created.push(c.userId)
    await withUser(sql, c.userId, (tx) =>
      tx.insert(schema.businessProfile).values({ companyId: c.companyId, voiceGuidePostCount: 7 }),
    )
    const [row] = await adminSql`select voice_guide_post_count from business_profile where company_id = ${c.companyId}`
    expect(row!.voice_guide_post_count).toBe(0)
  })

  it('worker (conexão privilegiada) grava voice_guide_post_count', async () => {
    await adminSql`update business_profile set voice_guide_post_count = 12 where company_id = ${b.companyId}`
    const [row] = await adminSql`select voice_guide_post_count from business_profile where company_id = ${b.companyId}`
    expect(row!.voice_guide_post_count).toBe(12)
  })

  it('check de 4000 caracteres e da fonte', async () => {
    const upd = (set: Partial<typeof schema.businessProfile.$inferInsert>) =>
      withUser(sql, a.userId, (tx) =>
        tx.update(schema.businessProfile).set(set).where(eq(schema.businessProfile.companyId, a.companyId)),
      )
    expect(await pgErrorOf(upd({ voiceGuide: 'x'.repeat(4001) }))).toMatch(/business_profile_voice_guide_check/)
    expect(await pgErrorOf(upd({ voiceGuideSource: 'outro' }))).toMatch(/business_profile_voice_guide_source_check/)
    await upd({ voiceGuide: 'x'.repeat(4000) })
  })

  it('job aceita kind voice_guide', async () => {
    const [row] = await adminSql`
      insert into job (company_id, kind, origin) values (${a.companyId}, 'voice_guide', 'automation') returning kind`
    expect(row!.kind).toBe('voice_guide')
  })
})

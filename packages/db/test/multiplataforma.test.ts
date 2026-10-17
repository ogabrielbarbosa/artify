import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, asAuthenticated, createTestUser, databaseUrl, deleteTestUsers } from '../src/testing.js'

type TestUser = { userId: string; companyId: string }

let sql: Sql
let a: TestUser
let b: TestUser
const created: string[] = []

/** Mensagem do erro do Postgres; o drizzle embrulha o erro original em `cause`. */
async function pgError(p: Promise<unknown>): Promise<{ code?: string; message: string }> {
  try {
    await p
  } catch (e) {
    const err = e as Error & { cause?: Error & { code?: string }; code?: string }
    return { code: err.cause?.code ?? err.code, message: err.cause?.message ?? err.message }
  }
  throw new Error('esperava erro, mas a consulta passou')
}

async function newCreator(companyId: string, kind: 'own' | 'rival', name = 'Pessoa') {
  const [c] = await adminSql`
    insert into creator (company_id, kind, display_name, origin) values (${companyId}, ${kind}, ${name}, 'web')
    returning id`
  return c!.id as string
}

let n = 0
const handle = () => `h_${Date.now()}_${n++}`

async function newAccount(companyId: string, creatorId: string, kind: 'own' | 'rival', platform: 'instagram' | 'linkedin') {
  return adminSql`
    insert into account (company_id, creator_id, kind, platform, handle, origin)
    values (${companyId}, ${creatorId}, ${kind}, ${platform}, ${handle()}, 'web') returning id`
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  const ua = await createTestUser({ companyName: 'Multi A' })
  const ub = await createTestUser({ companyName: 'Multi B' })
  created.push(ua.userId, ub.userId)
  a = ua
  b = ub
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('multiplataforma', () => {
  it('migra cada own/rival para um creator e deixa referência sem creator', async () => {
    const rollback = new Error('rollback')
    try {
      await adminSql.begin(async (tx) => {
        await tx`alter table account drop constraint account_creator_required`
        await tx`alter table account disable trigger account_kind_matches_creator`
        await tx`drop index account_one_own_per_platform`
        const ins = (kind: string, h: string, dn: string | null) => tx`
          insert into account (company_id, kind, platform, handle, display_name, origin)
          values (${a.companyId}, ${kind}, 'instagram', ${h}, ${dn}, 'web') returning id`
        const [own] = await ins('own', 'bf_own', 'Dono')
        const [r1] = await ins('rival', 'bf_r1', null)
        const [r2] = await ins('rival', 'bf_r2', 'Rival Dois')
        const [ref] = await ins('reference', 'bf_ref', 'Ref')
        await tx`select public._backfill_creators()`
        await tx`select public._backfill_creators()` // idempotente
        const cs = await tx`select id, kind, display_name from creator where company_id = ${a.companyId} order by display_name`
        expect(cs.length).toBe(3)
        const byId = new Map(cs.map((c) => [c.id, c]))
        expect(byId.get(own!.id)).toMatchObject({ kind: 'own', display_name: 'Dono' })
        expect(byId.get(r1!.id)).toMatchObject({ kind: 'rival', display_name: 'bf_r1' })
        expect(byId.get(r2!.id)).toMatchObject({ kind: 'rival', display_name: 'Rival Dois' })
        const accs = await tx`select id, creator_id from account where company_id = ${a.companyId}`
        for (const acc of accs) {
          if (acc.id === ref!.id) expect(acc.creator_id).toBeNull()
          else expect(acc.creator_id).toBe(acc.id)
        }
        throw rollback
      })
    } catch (e) {
      if (e !== rollback) throw e
    }
  })

  it('_backfill_creators não é executável por public/authenticated/app_user', async () => {
    const rows = await adminSql`
      select has_function_privilege('authenticated', 'public._backfill_creators()', 'execute') as auth,
             has_function_privilege('app_user', 'public._backfill_creators()', 'execute') as app`
    expect(rows[0]).toMatchObject({ auth: false, app: false })
  })

  it('uma conta própria por rede', async () => {
    const c = await newCreator(a.companyId, 'own', 'Dono A')
    await newAccount(a.companyId, c, 'own', 'instagram')
    await newAccount(a.companyId, c, 'own', 'linkedin')
    const err = await pgError(newAccount(a.companyId, c, 'own', 'instagram'))
    expect(err.code).toBe('23505')
  })

  it('uma conta por pessoa por rede', async () => {
    const c = await newCreator(b.companyId, 'rival', 'Rival')
    await newAccount(b.companyId, c, 'rival', 'instagram')
    const err = await pgError(newAccount(b.companyId, c, 'rival', 'instagram'))
    expect(err.code).toBe('23505')
    expect(err.message).toContain('account_one_per_creator_platform')
  })

  it('kind da conta segue o creator', async () => {
    const [u] = await adminSql`select id from creator where company_id = ${a.companyId} and kind = 'own'`
    const err = await pgError(newAccount(a.companyId, u!.id, 'rival', 'linkedin'))
    expect(err.code).toBe('P0001')
    expect(err.message).toContain('account_kind_matches_creator')
  })

  it('um creator próprio por company', async () => {
    const err = await pgError(newCreator(a.companyId, 'own', 'Outro'))
    expect(err.code).toBe('23505')
  })

  it('referência exige creator nulo; own/rival exige creator', async () => {
    const c = await newCreator(b.companyId, 'rival', 'Rival X')
    const e1 = await pgError(adminSql`
      insert into account (company_id, creator_id, kind, handle, origin)
      values (${b.companyId}, ${c}, 'reference', ${handle()}, 'web')`)
    expect(['23514', 'P0001']).toContain(e1.code) // o trigger de kind roda antes da check
    const e2 = await pgError(adminSql`
      insert into account (company_id, kind, handle, origin)
      values (${b.companyId}, 'rival', ${handle()}, 'web')`)
    expect(e2.code).toBe('23514')
  })

  it('RLS do creator', async () => {
    const [cb] = await adminSql`select id from creator where company_id = ${b.companyId} limit 1`
    const rows = await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`select id from creator where company_id = ${b.companyId}`),
    )
    expect(rows.length).toBe(0)
    const upd = await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`update creator set notes = 'x' where id = ${cb!.id} returning id`),
    )
    expect(upd.length).toBe(0)
    const err = await pgError(
      withUser(sql, a.userId, (tx) =>
        tx.execute(dsql`insert into creator (company_id, kind, display_name, origin)
          values (${b.companyId}, 'rival', 'Invasor', 'web')`),
      ),
    )
    expect(err.message).toMatch(/row-level security/)
    const own = await withUser(sql, a.userId, (tx) => tx.execute(dsql`select id from creator`))
    expect(own.length).toBeGreaterThan(0)
    const authErr = await pgError(
      asAuthenticated(adminSql, a.userId, (tx) =>
        tx`insert into creator (company_id, kind, display_name, origin) values (${a.companyId}, 'rival', 'Z', 'web')`,
      ),
    )
    expect(authErr.code).toBe('42501')
  })

  it('card do LinkedIn aceita só text/image/document/video', async () => {
    const ins = (platform: string, format: string) => adminSql`
      insert into pipeline_card (company_id, platform, format, title, origin)
      values (${a.companyId}, ${platform}, ${format}, 't', 'web')`
    expect((await pgError(ins('linkedin', 'reel'))).code).toBe('23514')
    expect((await pgError(ins('instagram', 'text'))).code).toBe('23514')
    await ins('linkedin', 'document')
    await ins('instagram', 'reel')
  })

  it('post_media_kind', async () => {
    const k = async (p: string, f: string) =>
      (await adminSql`select public.post_media_kind(${p}::platform, ${f}::post_format) as k`)[0]!.k
    expect(await k('instagram', 'reel')).toBe('video')
    expect(await k('linkedin', 'video')).toBe('video')
    expect(await k('instagram', 'carousel')).toBe('slides')
    expect(await k('linkedin', 'document')).toBe('slides')
    expect(await k('linkedin', 'image')).toBe('slides')
    expect(await k('linkedin', 'text')).toBe('text')
  })
})

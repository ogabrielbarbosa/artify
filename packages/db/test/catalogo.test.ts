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
} from '../src/testing.js'

// Catálogo global de perfis: toda account (qualquer company, qualquer kind) liga
// a uma linha de social_profile, que nunca é apagada e só o banco/worker lê.

type TestUser = { userId: string; companyId: string }

let sql: Sql
let a: TestUser
let b: TestUser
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

async function insertAccount(
  u: TestUser,
  kind: 'own' | 'rival' | 'reference',
  handle: string,
  platform: 'instagram' | 'linkedin' = 'instagram',
): Promise<{ id: string; social_profile_id: string | null }> {
  const creatorId = await creatorFor(u.companyId, kind)
  const [row] = await adminSql<{ id: string; social_profile_id: string | null }[]>`
    insert into account (company_id, creator_id, kind, platform, handle, origin, created_by)
    values (${u.companyId}, ${creatorId}, ${kind}, ${platform}, ${handle}, 'web', ${u.userId})
    returning id, social_profile_id`
  return row!
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Catálogo A' })
  b = await createTestUser({ companyName: 'Catálogo B' })
  created.push(a.userId, b.userId)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('catálogo global de perfis', () => {
  it('insert de account cria social_profile e liga', async () => {
    const handle = `cat_${a.userId.slice(0, 8)}`
    const acc = await insertAccount(a, 'rival', handle)
    expect(acc.social_profile_id).not.toBeNull()
    const [sp] = await adminSql`select platform, handle from social_profile where id = ${acc.social_profile_id}`
    expect(sp).toMatchObject({ platform: 'instagram', handle })
  })

  it('outra company com o mesmo perfil reaproveita a linha, mesmo com outro kind', async () => {
    const handle = `cat_x_${a.userId.slice(0, 8)}`
    const own = await insertAccount(a, 'own', handle)
    const rival = await insertAccount(b, 'rival', handle)
    expect(rival.social_profile_id).toBe(own.social_profile_id)
    const [row] = await adminSql`select count(*)::int as n from social_profile where handle = ${handle}`
    expect(row!.n).toBe(1)
  })

  it('mesmo handle em redes diferentes são perfis diferentes', async () => {
    const handle = `cat_net_${a.userId.slice(0, 8)}`
    const ig = await insertAccount(a, 'reference', handle, 'instagram')
    const li = await insertAccount(a, 'reference', handle, 'linkedin')
    expect(ig.social_profile_id).not.toBeNull()
    expect(li.social_profile_id).not.toBeNull()
    expect(li.social_profile_id).not.toBe(ig.social_profile_id)
  })

  it('mudar o handle liga a conta ao perfil do handle novo', async () => {
    const acc = await insertAccount(a, 'reference', `cat_old_${a.userId.slice(0, 8)}`)
    const novo = `cat_new_${a.userId.slice(0, 8)}`
    const [row] = await adminSql`update account set handle = ${novo} where id = ${acc.id} returning social_profile_id`
    expect(row!.social_profile_id).not.toBe(acc.social_profile_id)
    const [sp] = await adminSql`select handle from social_profile where id = ${row!.social_profile_id}`
    expect(sp).toMatchObject({ handle: novo })
  })

  it('apagar a account e a company mantém o social_profile', async () => {
    const u = await createTestUser({ companyName: 'Catálogo efêmero' })
    const handle = `cat_del_${u.userId.slice(0, 8)}`
    const acc = await insertAccount(u, 'rival', handle)
    await adminSql`delete from account where id = ${acc.id}`
    await deleteTestUsers([u.userId])
    const rows = await adminSql`select id from social_profile where id = ${acc.social_profile_id}`
    expect(rows.length).toBe(1)
  })

  it('authenticated e app_user não leem social_profile', async () => {
    const asApp = await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(dsql`select * from social_profile`)))
    expect(asApp).toMatch(/permission denied/)
    const asAuth = await pgErrorOf(asAuthenticated(sql, a.userId, (tx) => tx`select * from social_profile`))
    expect(asAuth).toMatch(/permission denied/)
  })

  it('app_user não escreve social_profile_id', async () => {
    const acc = await insertAccount(a, 'reference', `cat_w_${a.userId.slice(0, 8)}`)
    const msg = await pgErrorOf(
      withUser(sql, a.userId, (tx) =>
        tx.execute(dsql`update account set social_profile_id = null where id = ${acc.id}`),
      ),
    )
    expect(msg).toMatch(/permission denied/)
  })
})

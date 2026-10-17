import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '../src/testing.js'

type TestUser = { userId: string; companyId: string }

let sql: Sql
let a: TestUser & { accountId: string }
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

beforeAll(async () => {
  sql = createSql(databaseUrl)
  const ua = await createTestUser({ companyName: 'Perfil A' })
  const ub = await createTestUser({ companyName: 'Perfil B' })
  created.push(ua.userId, ub.userId)
  const ownCreator = await creatorFor(ua.companyId, 'own')
  const [account] = await adminSql`
    insert into account (company_id, creator_id, kind, platform, handle, origin, created_by)
    values (${ua.companyId}, ${ownCreator}, 'own', 'instagram', ${`perfil_${ua.userId.slice(0, 8)}`}, 'web', ${ua.userId})
    returning id`
  a = { ...ua, accountId: account!.id }
  b = ub
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('perfil da conta', () => {
  it('account e account_snapshot têm as colunas do perfil', async () => {
    await adminSql`
      update account set bio = 'minha bio', external_url = 'https://x.com', is_verified = true,
        is_business = true, category = 'Creator', avatar_path = 'a/b.jpg', avatar_source_id = 'src1'
      where id = ${a.accountId}`
    await adminSql`
      insert into account_snapshot (company_id, account_id, captured_at, display_name, bio, external_url,
        is_verified, is_business, category, avatar_path)
      values (${a.companyId}, ${a.accountId}, now(), 'Nome', 'bio snap', 'https://y.com', true, false, 'Cat', 'a/c.jpg')`
    const [acc] = await adminSql`select bio, is_verified, avatar_path, avatar_source_id from account where id = ${a.accountId}`
    expect(acc).toMatchObject({ bio: 'minha bio', is_verified: true, avatar_path: 'a/b.jpg', avatar_source_id: 'src1' })
    const [snap] = await adminSql`select display_name, bio, is_verified, avatar_path from account_snapshot where account_id = ${a.accountId}`
    expect(snap).toMatchObject({ display_name: 'Nome', bio: 'bio snap', is_verified: true, avatar_path: 'a/c.jpg' })
  })

  it('is_verified e is_business da account são false por padrão', async () => {
    const rival = await creatorFor(a.companyId, 'rival')
    const [acc] = await adminSql`
      insert into account (company_id, creator_id, kind, platform, handle, origin, created_by)
      values (${a.companyId}, ${rival}, 'rival', 'instagram', ${`padrao_${a.userId.slice(0, 8)}`}, 'web', ${a.userId})
      returning is_verified, is_business`
    expect(acc).toMatchObject({ is_verified: false, is_business: false })
  })

  it('is_verified e is_business do snapshot ficam null quando não informados', async () => {
    const [snap] = await adminSql`
      insert into account_snapshot (company_id, account_id, captured_at)
      values (${a.companyId}, ${a.accountId}, now()) returning is_verified, is_business`
    expect(snap).toMatchObject({ is_verified: null, is_business: null })
  })

  it('outra company não lê bio nem avatar_path', async () => {
    const accounts = await withUser(sql, b.userId, (tx) =>
      tx.execute(dsql`select bio, avatar_path from account where id = ${a.accountId}`),
    )
    expect(accounts.length).toBe(0)
    const snaps = await withUser(sql, b.userId, (tx) =>
      tx.execute(dsql`select bio, avatar_path from account_snapshot where account_id = ${a.accountId}`),
    )
    expect(snaps.length).toBe(0)
  })

  it('app_user não atualiza as colunas do perfil', async () => {
    const msg = await pgErrorOf(
      withUser(sql, a.userId, (tx) => tx.execute(dsql`update account set bio = 'x' where id = ${a.accountId}`)),
    )
    expect(msg).toMatch(/permission denied/)
  })

  it('job aceita sync_profile', async () => {
    const rows = await adminSql`
      insert into job (company_id, kind, origin, created_by)
      values (${a.companyId}, 'sync_profile', 'web', ${a.userId}) returning kind`
    expect(rows.map((r) => r.kind)).toEqual(['sync_profile'])
  })

  it('bucket avatars é público e restrito a imagem', async () => {
    const [bucket] = await adminSql`
      select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'avatars'`
    expect(bucket).toMatchObject({
      public: true,
      file_size_limit: '5242880', // bigint volta como string
      allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'],
    })
  })
})

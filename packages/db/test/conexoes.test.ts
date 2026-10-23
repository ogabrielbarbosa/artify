import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, asAuthenticated, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '../src/testing.js'

let sql: Sql
let a: { userId: string; companyId: string }
let b: { userId: string; companyId: string }
let accountA: string
let accountALi: string
let accountB: string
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

async function ownAccount(companyId: string, platform: 'instagram' | 'linkedin', handle: string) {
  const [row] = await adminSql<{ id: string }[]>`
    insert into account (company_id, creator_id, kind, platform, handle, origin)
    values (${companyId}, ${await creatorFor(companyId, 'own')}, 'own', ${platform}, ${handle}, 'web')
    returning id`
  return row!.id
}

async function connect(
  companyId: string,
  accountId: string,
  o: { platform?: 'instagram' | 'linkedin'; scopes?: string[]; expiresIn?: string; by?: string } = {},
) {
  const [row] = await adminSql<{ id: string }[]>`
    insert into platform_connection (company_id, platform, account_id, external_user_id, username, scopes,
      token_ciphertext, token_key_id, expires_at, connected_by, origin, origin_detail)
    values (${companyId}, ${o.platform ?? 'instagram'}, ${accountId}, 'ext-1', 'ogabarbosa', ${o.scopes ?? []},
      'v1.k.iv.ct.tag', 'k', now() + ${o.expiresIn ?? '60 days'}::interval, ${o.by ?? null}, 'web', 'instagram_oauth')
    on conflict (company_id, platform) do update set scopes = excluded.scopes, expires_at = excluded.expires_at,
      connected_by = excluded.connected_by, status = 'active'
    returning id`
  return row!.id
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Conexão A', name: 'Fulano' })
  b = await createTestUser({ companyName: 'Conexão B' })
  created.push(a.userId, b.userId)
  accountA = await ownAccount(a.companyId, 'instagram', 'ogabarbosa')
  accountALi = await ownAccount(a.companyId, 'linkedin', 'gabriel-li')
  accountB = await ownAccount(b.companyId, 'instagram', 'outra')
  await connect(a.companyId, accountA, { by: a.userId })
  await connect(b.companyId, accountB)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('platform_connection', () => {
  it('authenticated não lê token_ciphertext', async () => {
    expect(
      await pgErrorOf(asAuthenticated(adminSql, a.userId, (tx) => tx`select token_ciphertext from platform_connection`)),
    ).toMatch(/permission denied/)
    expect(await pgErrorOf(asAuthenticated(adminSql, a.userId, (tx) => tx`select * from platform_connection`))).toMatch(
      /permission denied/,
    )
  })

  it('app_user não lê segredo nem escreve', async () => {
    expect(
      await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(dsql`select token_key_id from platform_connection`))),
    ).toMatch(/permission denied/)
    expect(
      await pgErrorOf(
        withUser(sql, a.userId, (tx) =>
          tx.execute(dsql`update platform_connection set status = 'revoked' where company_id = ${a.companyId}`),
        ),
      ),
    ).toMatch(/permission denied/)
    expect(
      await pgErrorOf(
        withUser(sql, a.userId, (tx) =>
          tx.execute(dsql`delete from platform_connection where company_id = ${a.companyId}`),
        ),
      ),
    ).toMatch(/permission denied/)
    expect(
      await pgErrorOf(
        withUser(sql, a.userId, (tx) =>
          tx.execute(dsql`insert into platform_connection (company_id, platform, account_id, external_user_id, origin)
            values (${a.companyId}, 'linkedin', ${accountALi}, 'x', 'web')`),
        ),
      ),
    ).toMatch(/permission denied/)
  })

  it('colunas sem segredo respeitam a RLS', async () => {
    const rows = await asAuthenticated(
      adminSql,
      a.userId,
      (tx) => tx`select id, company_id, status from platform_connection where company_id in (${a.companyId}, ${b.companyId})`,
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]!.company_id).toBe(a.companyId)
  })

  it('a view calcula status e flags', async () => {
    const read = async () => {
      const rows = await asAuthenticated(
        adminSql,
        a.userId,
        (tx) => tx`select * from platform_connection_public where company_id = ${a.companyId} order by platform`,
      )
      return rows
    }
    await connect(a.companyId, accountA, {
      scopes: ['instagram_business_content_publish'],
      expiresIn: '-1 minute',
      by: a.userId,
    })
    let [ig] = await read()
    expect(ig!.status).toBe('expired')
    expect(ig!.can_publish).toBe(false)
    expect(ig!).not.toHaveProperty('token_ciphertext')

    await connect(a.companyId, accountA, {
      scopes: ['instagram_business_content_publish', 'instagram_business_manage_insights'],
      expiresIn: '3 days',
      by: a.userId,
    })
    await connect(a.companyId, accountALi, { platform: 'linkedin', scopes: ['openid', 'w_member_social'] })
    const rows = await read()
    ig = rows.find((r) => r.platform === 'instagram')
    const li = rows.find((r) => r.platform === 'linkedin')!
    expect(ig!.status).toBe('active')
    expect(ig!.expiring_soon).toBe(true)
    expect(ig!.can_publish).toBe(true)
    expect(ig!.can_read_insights).toBe(true)
    expect(ig!.can_manage_comments).toBe(false)
    expect(ig!.connected_by_name).toBe('Fulano')
    expect(li.can_publish).toBe(true)
    expect(li.can_read_insights).toBe(false)
    expect(li.expiring_soon).toBe(false)
  })

  it('a view não mostra outra company', async () => {
    const rows = await asAuthenticated(
      adminSql,
      a.userId,
      (tx) => tx`select id from platform_connection_public where company_id = ${b.companyId}`,
    )
    expect(rows).toHaveLength(0)
  })

  it('apagar a conta própria apaga a conexão', async () => {
    const acc = await ownAccount(b.companyId, 'linkedin', 'b-li')
    const id = await connect(b.companyId, acc, { platform: 'linkedin' })
    await adminSql`delete from account where id = ${acc}`
    expect(await adminSql`select 1 from platform_connection where id = ${id}`).toHaveLength(0)
  })

  it('fica fora do realtime', async () => {
    const rows = await adminSql`
      select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'platform_connection'`
    expect(rows).toHaveLength(0)
  })
})

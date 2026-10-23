import { randomBytes } from 'node:crypto'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { OfficialApiError } from '@repo/integrations'
import { configureConnectionKeys, decryptToken, encryptToken } from '../src/connections/crypto.js'
import { refreshConnections } from '../src/connections/refresh.js'
import { endTestSql } from './fakes.js'
import { callsTo, fakeConnections, fakeInstagramOAuth, fakeLinkedInOAuth, TEST_KEY } from './fakes-official.js'
import { created, insertAccount, newCompany } from './helpers.js'

const OLD = randomBytes(32).toString('base64')
const NOW = new Date()
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString()
const hours = (n: number) => new Date(NOW.getTime() + n * 3_600_000).toISOString()

beforeEach(() => configureConnectionKeys({ current: TEST_KEY }))
afterEach(() => vi.restoreAllMocks())
afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

async function conn(o: {
  platform?: 'instagram' | 'linkedin'
  expiresAt: string
  lastRefreshedAt?: string | null
  refresh?: boolean
  refreshExpiresAt?: string | null
}) {
  const platform = o.platform ?? 'instagram'
  const u = await newCompany()
  const accountId = await insertAccount(u, { platform, handle: `h${Math.random().toString(36).slice(2, 8)}` })
  const aad = { companyId: u.companyId, platform }
  const access = encryptToken('old-access', { ...aad, slot: 'access' })
  const refresh = o.refresh ? encryptToken('old-refresh', { ...aad, slot: 'refresh' }).ciphertext : null
  await adminSql`
    insert into platform_connection (company_id, platform, account_id, external_user_id, scopes, token_ciphertext,
      token_key_id, refresh_token_ciphertext, expires_at, refresh_expires_at, last_refreshed_at, connected_at, origin)
    values (${u.companyId}, ${platform}, ${accountId}, 'x', '{}', ${access.ciphertext}, ${access.keyId}, ${refresh},
      ${o.expiresAt}, ${o.refreshExpiresAt ?? null}, ${o.lastRefreshedAt === undefined ? days(-2) : o.lastRefreshedAt},
      ${days(-50)}, 'web')`
  return u
}
const row = async (companyId: string) =>
  (await adminSql`select * from platform_connection where company_id = ${companyId}`)[0]!

describe('refreshConnections', () => {
  it('Instagram vencendo em 10 dias é renovado', async () => {
    const u = await conn({ expiresAt: days(10) })
    const f = fakeConnections()
    const r = await refreshConnections({ sql: f.deps.sql, now: () => NOW, connections: f.deps }, { companyIds: [u.companyId] })
    expect(r.refreshed.instagram).toBe(1)
    expect(callsTo(f.igOAuth, 'refresh')[0]!.args).toEqual(['old-access'])
    const after = await row(u.companyId)
    expect(decryptToken(after.token_ciphertext, { companyId: u.companyId, platform: 'instagram', slot: 'access' })).toBe(
      'IGQ-refreshed-token',
    )
    expect(new Date(after.expires_at).getTime()).toBeGreaterThan(Date.now() + 50 * 86_400_000)
    expect(new Date(after.last_refreshed_at).getTime()).toBe(NOW.getTime())
  })

  it('não renova longe do vencimento nem com menos de 24 h desde a última', async () => {
    const far = await conn({ expiresAt: days(30) })
    const recent = await conn({ expiresAt: days(10), lastRefreshedAt: hours(-1) })
    const f = fakeConnections()
    const r = await refreshConnections({ sql: f.deps.sql, now: () => NOW, connections: f.deps }, {
      companyIds: [far.companyId, recent.companyId],
    })
    expect(r.refreshed.instagram).toBe(0)
    expect(callsTo(f.igOAuth, 'refresh')).toHaveLength(0)
  })

  it('auth 190/460 revoga; transitório grava last_error e segue ativo', async () => {
    const a = await conn({ expiresAt: days(10) })
    const igOAuth = fakeInstagramOAuth({
      refresh: async () => {
        throw new OfficialApiError({ platform: 'instagram', status: 400, kind: 'auth', code: '190', subcode: '460' })
      },
    })
    let f = fakeConnections({ igOAuth })
    await refreshConnections({ sql: f.deps.sql, now: () => NOW, connections: f.deps }, { companyIds: [a.companyId] })
    expect(await row(a.companyId)).toMatchObject({ status: 'revoked', revoked_reason: 'provider' })

    const b = await conn({ expiresAt: days(10) })
    f = fakeConnections({
      igOAuth: fakeInstagramOAuth({
        refresh: async () => {
          throw new OfficialApiError({ platform: 'instagram', status: 500, kind: 'transient' })
        },
      }),
    })
    const r = await refreshConnections({ sql: f.deps.sql, now: () => NOW, connections: f.deps }, { companyIds: [b.companyId] })
    expect(r.failed).toBe(1)
    const rb = await row(b.companyId)
    expect(rb.status).toBe('active')
    expect(rb.last_error).toContain('transient')
  })

  it('ativo vencido vira expired', async () => {
    const u = await conn({ expiresAt: hours(-1) })
    const f = fakeConnections()
    const r = await refreshConnections({ sql: f.deps.sql, now: () => NOW, connections: f.deps }, { companyIds: [u.companyId] })
    expect(r.expired).toBe(1)
    expect((await row(u.companyId)).status).toBe('expired')
  })

  it('LinkedIn com refresh token válido renova; sem refresh token fica', async () => {
    const withRt = await conn({ platform: 'linkedin', expiresAt: days(10), refresh: true, refreshExpiresAt: days(200) })
    const without = await conn({ platform: 'linkedin', expiresAt: days(10) })
    const liOAuth = fakeLinkedInOAuth()
    const f = fakeConnections({ liOAuth })
    const r = await refreshConnections({ sql: f.deps.sql, now: () => NOW, connections: f.deps }, {
      companyIds: [withRt.companyId, without.companyId],
    })
    expect(r.refreshed.linkedin).toBe(1)
    expect(callsTo(liOAuth, 'refresh')[0]!.args).toEqual(['old-refresh'])
    const a = await row(withRt.companyId)
    expect(decryptToken(a.refresh_token_ciphertext, { companyId: withRt.companyId, platform: 'linkedin', slot: 'refresh' })).toBe(
      'rt-new',
    )
    expect(new Date((await row(without.companyId)).expires_at).toISOString()).toBe(days(10))
  })

  it('recifra a linha da chave anterior e loga só contagens', async () => {
    configureConnectionKeys({ current: OLD })
    const u = await conn({ expiresAt: days(40), refresh: true })
    configureConnectionKeys({ current: TEST_KEY, previous: OLD })
    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void logs.push(a.join(' ')))
    const f = fakeConnections()
    const r = await refreshConnections({ sql: f.deps.sql, now: () => NOW, connections: f.deps }, { companyIds: [u.companyId] })
    expect(r.reencrypted).toBe(1)
    expect(r.oldKeyLeft).toBe(0)
    const after = await row(u.companyId)
    configureConnectionKeys({ current: TEST_KEY })
    expect(decryptToken(after.token_ciphertext, { companyId: u.companyId, platform: 'instagram', slot: 'access' })).toBe('old-access')
    expect(decryptToken(after.refresh_token_ciphertext, { companyId: u.companyId, platform: 'instagram', slot: 'refresh' })).toBe(
      'old-refresh',
    )
    expect(logs.join('\n')).toContain('1 recifrados')
    expect(logs.join('\n')).not.toContain('old-access')
  })
})

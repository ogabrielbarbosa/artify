import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { OfficialApiError } from '@repo/integrations'
import { completeConnection, ConnectionFlowError, type ConnectionIdentity } from '../src/connections/complete.js'
import {
  disconnectByAppScopedUser,
  disconnectConnection,
  getDataDeletion,
  recordDataDeletion,
  getConnectionToken,
  reportConnectionFailure,
} from '../src/connections/store.js'
import { endTestSql } from './fakes.js'
import {
  fakeConnections,
  fakeInstagramOAuth,
  fakeInstagramOfficial,
  fakeLinkedInOAuth,
  IG_TOKEN,
  LI_TOKEN,
  useTestKeys,
} from './fakes-official.js'
import { created, insertAccount, newCompany } from './helpers.js'

beforeAll(() => useTestKeys())
afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

async function connRow(companyId: string, platform = 'instagram') {
  const [r] = await adminSql`select * from platform_connection where company_id = ${companyId} and platform = ${platform}`
  return r
}

async function setup(platform: 'instagram' | 'linkedin' = 'instagram') {
  const u = await newCompany()
  const accountId = await insertAccount(u, { platform, handle: platform === 'instagram' ? 'ogabarbosa' : 'gabriel-li' })
  const seen: ConnectionIdentity[] = []
  const resolveAccount = async (id: ConnectionIdentity) => {
    seen.push(id)
    return { accountId }
  }
  return { u, accountId, seen, resolveAccount }
}

describe('completeConnection (Instagram)', () => {
  it('cria a conexão com o token cifrado', async () => {
    const { u, accountId, seen, resolveAccount } = await setup()
    const f = fakeConnections()
    const r = await completeConnection(f.deps, {
      platform: 'instagram',
      companyId: u.companyId,
      userId: u.userId,
      code: 'c',
      resolveAccount,
    })
    expect(r).toMatchObject({ accountId, username: 'ogabarbosa', displayName: 'Gabriel Barbosa' })
    expect(seen[0]).toEqual({
      platform: 'instagram',
      externalUserId: expect.stringMatching(/^1784\d+$/),
      appScopedUserId: '9001001001',
      username: 'ogabarbosa',
      displayName: 'Gabriel Barbosa',
      accountType: 'MEDIA_CREATOR',
      pictureUrl: null,
    })
    expect(f.tokens).toEqual([IG_TOKEN])
    const row = await connRow(u.companyId)
    expect(row).toMatchObject({
      status: 'active',
      account_id: accountId,
      connected_by: u.userId,
      origin: 'web',
      origin_detail: 'instagram_oauth',
      app_scoped_user_id: '9001001001',
    })
    expect(row!.scopes).toContain('instagram_business_content_publish')
    expect(row!.token_ciphertext.startsWith('v1.')).toBe(true)
    expect(row!.token_ciphertext).not.toContain(IG_TOKEN)
    const ms = new Date(row!.expires_at).getTime() - Date.now()
    expect(ms).toBeGreaterThan(5183944 * 1000 - 60_000)

    const tok = await getConnectionToken(f.deps.sql, accountId, 'instagram')
    expect(tok).toMatchObject({ accessToken: IG_TOKEN, externalUserId: seen[0]!.externalUserId, username: 'ogabarbosa' })
  })

  it('reconectar faz upsert e volta a active', async () => {
    const { u, resolveAccount } = await setup()
    const f = fakeConnections()
    const args = { platform: 'instagram' as const, companyId: u.companyId, userId: u.userId, code: 'c', resolveAccount }
    await completeConnection(f.deps, args)
    await adminSql`update platform_connection set status = 'revoked', revoked_reason = 'user', last_error = 'x'
      where company_id = ${u.companyId}`
    await completeConnection(f.deps, args)
    const rows = await adminSql`select * from platform_connection where company_id = ${u.companyId}`
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'active', revoked_reason: null, last_error: null })
  })

  it('conta pessoal → not_professional e nenhuma linha', async () => {
    const { u, resolveAccount } = await setup()
    const ig = fakeInstagramOfficial({
      me: async () => ({ userId: '1', username: 'p', name: null, accountType: 'PERSONAL', profilePictureUrl: null }),
    })
    const f = fakeConnections({ ig })
    const err = await completeConnection(f.deps, {
      platform: 'instagram',
      companyId: u.companyId,
      userId: u.userId,
      code: 'c',
      resolveAccount,
    }).catch((e) => e)
    expect(err).toBeInstanceOf(ConnectionFlowError)
    expect(err.code).toBe('not_professional')
    expect(await connRow(u.companyId)).toBeUndefined()
  })

  it('troca falhando → exchange_failed; rede sem config → not_configured', async () => {
    const { u, resolveAccount } = await setup()
    const igOAuth = fakeInstagramOAuth({
      exchangeCode: async () => {
        throw new OfficialApiError({ platform: 'instagram', status: 400, kind: 'invalid' })
      },
    })
    const f = fakeConnections({ igOAuth })
    const args = { platform: 'instagram' as const, companyId: u.companyId, userId: u.userId, code: 'c', resolveAccount }
    expect((await completeConnection(f.deps, args).catch((e) => e)).code).toBe('exchange_failed')
    const { instagram: _i, ...noIg } = f.deps
    expect((await completeConnection(noIg, args).catch((e) => e)).code).toBe('not_configured')
  })

  it('sem a permissão de publicar grava mesmo assim', async () => {
    const { u, resolveAccount } = await setup()
    const igOAuth = fakeInstagramOAuth({
      exchangeCode: async () => ({ shortLivedToken: 's', appScopedUserId: '1', permissions: ['instagram_business_basic'] }),
    })
    const f = fakeConnections({ igOAuth })
    await completeConnection(f.deps, { platform: 'instagram', companyId: u.companyId, userId: u.userId, code: 'c', resolveAccount })
    const [v] = await adminSql`select can_publish from platform_connection_public where company_id = ${u.companyId}`
    expect(v!.can_publish).toBe(false)
  })
})

describe('account_in_use', () => {
  it('a mesma conta da rede em outra company de que a pessoa não é membro é recusada', async () => {
    const owner = await setup()
    const f = fakeConnections()
    await completeConnection(f.deps, {
      platform: 'instagram',
      companyId: owner.u.companyId,
      userId: owner.u.userId,
      code: 'c',
      resolveAccount: owner.resolveAccount,
    })
    const other = await setup()
    const err = await completeConnection(f.deps, {
      platform: 'instagram',
      companyId: other.u.companyId,
      userId: other.u.userId,
      code: 'c',
      resolveAccount: other.resolveAccount,
    }).catch((e) => e)
    expect(err).toBeInstanceOf(ConnectionFlowError)
    expect(err.code).toBe('account_in_use')
    expect(await connRow(other.u.companyId)).toBeUndefined()
  })

  it('membro das duas companies (mentoria) ou superadmin conecta nas duas', async () => {
    const a = await setup()
    const b = await setup()
    await adminSql`insert into company_user (company_id, profile_id, role) values (${b.u.companyId}, ${a.u.userId}, 'member')`
    const f = fakeConnections()
    await completeConnection(f.deps, { platform: 'instagram', companyId: a.u.companyId, userId: a.u.userId, code: 'c', resolveAccount: a.resolveAccount })
    await completeConnection(f.deps, { platform: 'instagram', companyId: b.u.companyId, userId: a.u.userId, code: 'c', resolveAccount: b.resolveAccount })
    expect((await connRow(b.u.companyId))!.status).toBe('active')

    const c = await setup()
    await adminSql`update profile set is_platform_admin = true where id = ${c.u.userId}`
    await completeConnection(f.deps, { platform: 'instagram', companyId: c.u.companyId, userId: c.u.userId, code: 'c', resolveAccount: c.resolveAccount })
    expect((await connRow(c.u.companyId))!.status).toBe('active')
  })

  it('conexão revogada em outra company não bloqueia', async () => {
    const a = await setup()
    const f = fakeConnections()
    await completeConnection(f.deps, { platform: 'instagram', companyId: a.u.companyId, userId: a.u.userId, code: 'c', resolveAccount: a.resolveAccount })
    await adminSql`update platform_connection set status = 'revoked', token_ciphertext = null where company_id = ${a.u.companyId}`
    const b = await setup()
    await completeConnection(f.deps, { platform: 'instagram', companyId: b.u.companyId, userId: b.u.userId, code: 'c', resolveAccount: b.resolveAccount })
    expect((await connRow(b.u.companyId))!.status).toBe('active')
  })
})

describe('completeConnection (LinkedIn)', () => {
  it('usa o sub e cifra o refresh token', async () => {
    const { u, accountId, seen, resolveAccount } = await setup('linkedin')
    const liOAuth = fakeLinkedInOAuth({
      exchangeCode: async () => ({
        accessToken: LI_TOKEN,
        expiresIn: 100,
        scopes: ['openid', 'w_member_social'],
        refreshToken: 'rt-1',
        refreshTokenExpiresIn: 1000,
      }),
    })
    const f = fakeConnections({ liOAuth })
    await completeConnection(f.deps, { platform: 'linkedin', companyId: u.companyId, userId: u.userId, code: 'c', resolveAccount })
    expect(seen[0]).toMatchObject({ platform: 'linkedin', externalUserId: expect.stringMatching(/^sub-/), username: null, displayName: 'Gabriel Barbosa' })
    const row = await connRow(u.companyId, 'linkedin')
    expect(row).toMatchObject({ username: null, display_name: 'Gabriel Barbosa', status: 'active' })
    expect(row!.refresh_token_ciphertext.startsWith('v1.')).toBe(true)
    expect(row!.refresh_token_ciphertext).not.toContain('rt-1')
    expect(row!.refresh_expires_at).not.toBeNull()
    expect((await getConnectionToken(f.deps.sql, accountId, 'linkedin'))!.accessToken).toBe(LI_TOKEN)
  })
})

describe('completeConnection (LinkedIn sem conta: só o botão)', () => {
  it('grava sem conta, com a foto do OAuth e searching', async () => {
    const u = await newCompany()
    const f = fakeConnections()
    const seen: ConnectionIdentity[] = []
    const r = await completeConnection(f.deps, {
      platform: 'linkedin',
      companyId: u.companyId,
      userId: u.userId,
      code: 'c',
      resolveAccount: async (id) => {
        seen.push(id)
        return { accountId: null }
      },
    })
    expect(seen[0]!.pictureUrl).toMatch(/^https:/)
    expect(r).toMatchObject({ accountId: null, connectionId: expect.any(String) })
    const row = await connRow(u.companyId, 'linkedin')
    expect(row).toMatchObject({ account_id: null, profile_status: 'searching', status: 'active', display_name: 'Gabriel Barbosa' })
    expect(row!.picture_url).toBe(seen[0]!.pictureUrl)
  })

  it('com conta (reconectar) → matched; Instagram nunca fica sem conta', async () => {
    const { u, resolveAccount } = await setup('linkedin')
    const f = fakeConnections()
    await completeConnection(f.deps, { platform: 'linkedin', companyId: u.companyId, userId: u.userId, code: 'c', resolveAccount })
    expect((await connRow(u.companyId, 'linkedin'))!.profile_status).toBe('matched')
    const ig = await newCompany()
    await expect(
      completeConnection(fakeConnections().deps, {
        platform: 'instagram',
        companyId: ig.companyId,
        userId: ig.userId,
        code: 'c',
        resolveAccount: async () => ({ accountId: null }),
      }),
    ).rejects.toThrow(/account_required/)
  })
})

describe('getConnectionToken', () => {
  it('null sem conexão, revogada ou vencida (marca expired)', async () => {
    const { u, accountId, resolveAccount } = await setup()
    const f = fakeConnections()
    expect(await getConnectionToken(f.deps.sql, accountId, 'instagram')).toBeNull()
    await completeConnection(f.deps, { platform: 'instagram', companyId: u.companyId, userId: u.userId, code: 'c', resolveAccount })
    await adminSql`update platform_connection set expires_at = now() - interval '1 minute' where company_id = ${u.companyId}`
    expect(await getConnectionToken(f.deps.sql, accountId, 'instagram')).toBeNull()
    expect((await connRow(u.companyId))!.status).toBe('expired')
    await adminSql`update platform_connection set status = 'revoked', expires_at = now() + interval '1 day' where company_id = ${u.companyId}`
    expect(await getConnectionToken(f.deps.sql, accountId, 'instagram')).toBeNull()
  })

  it('ciphertext que não decifra marca error', async () => {
    const { u, accountId, resolveAccount } = await setup()
    const f = fakeConnections()
    await completeConnection(f.deps, { platform: 'instagram', companyId: u.companyId, userId: u.userId, code: 'c', resolveAccount })
    await adminSql`update platform_connection set token_ciphertext = 'v1.deadbeef.a.b.c' where company_id = ${u.companyId}`
    expect(await getConnectionToken(f.deps.sql, accountId, 'instagram')).toBeNull()
    expect(await connRow(u.companyId)).toMatchObject({ status: 'error', last_error: 'decrypt_failed' })
  })
})

describe('reportConnectionFailure', () => {
  async function connected() {
    const { u, resolveAccount } = await setup()
    const f = fakeConnections()
    const r = await completeConnection(f.deps, { platform: 'instagram', companyId: u.companyId, userId: u.userId, code: 'c', resolveAccount })
    return { u, id: r.connectionId, sql: f.deps.sql }
  }

  it('190/460 → revoked provider', async () => {
    const { u, id, sql } = await connected()
    await reportConnectionFailure(sql, id, new OfficialApiError({ platform: 'instagram', status: 400, kind: 'auth', code: '190', subcode: '460' }))
    expect(await connRow(u.companyId)).toMatchObject({ status: 'revoked', revoked_reason: 'provider' })
  })

  it('190/463 → expired', async () => {
    const { u, id, sql } = await connected()
    await reportConnectionFailure(sql, id, new OfficialApiError({ platform: 'instagram', status: 400, kind: 'auth', code: '190', subcode: '463' }))
    expect((await connRow(u.companyId))!.status).toBe('expired')
  })

  it('transitório só grava last_error redigido; não lança', async () => {
    const { u, id, sql } = await connected()
    await reportConnectionFailure(sql, id, new Error(`boom access_token=${IG_TOKEN}`))
    const row = await connRow(u.companyId)
    expect(row!.status).toBe('active')
    expect(row!.last_error).toContain('boom')
    expect(row!.last_error).not.toContain(IG_TOKEN)
    await expect(reportConnectionFailure(sql, 'nao-e-uuid', new Error('x'))).resolves.toBeUndefined()
  })
})

describe('disconnect', () => {
  it('disconnectConnection apaga os segredos', async () => {
    const { u, resolveAccount } = await setup()
    const f = fakeConnections()
    await completeConnection(f.deps, { platform: 'instagram', companyId: u.companyId, userId: u.userId, code: 'c', resolveAccount })
    const a = { companyId: u.companyId, platform: 'instagram' as const, by: u.userId, reason: 'user' as const }
    expect(await disconnectConnection(f.deps.sql, a)).toEqual({ disconnected: true })
    expect(await connRow(u.companyId)).toMatchObject({
      status: 'revoked',
      revoked_reason: 'user',
      token_ciphertext: null,
      refresh_token_ciphertext: null,
      token_key_id: null,
    })
    expect(await disconnectConnection(f.deps.sql, a)).toEqual({ disconnected: false })
  })

  it('disconnectByAppScopedUser revoga em duas companies', async () => {
    const one = await setup()
    const two = await setup()
    const appId = `app-${Math.random()}`
    const igOAuth = fakeInstagramOAuth({
      exchangeCode: async () => ({ shortLivedToken: 's', appScopedUserId: appId, permissions: [] }),
    })
    let f = fakeConnections({ igOAuth })
    for (const s of [one, two]) {
      // Duas contas do Instagram (ids diferentes) com o mesmo app-scoped id, só para o teste.
      f = fakeConnections({ igOAuth })
      await completeConnection(f.deps, { platform: 'instagram', companyId: s.u.companyId, userId: s.u.userId, code: 'c', resolveAccount: s.resolveAccount })
    }
    expect(await disconnectByAppScopedUser(f.deps.sql, { appScopedUserId: appId, reason: 'data_deletion' })).toEqual({
      disconnected: 2,
    })
    expect(await connRow(two.u.companyId)).toMatchObject({ status: 'revoked', revoked_reason: 'data_deletion', username: null })
  })

  it('exclusão de dados: anonimiza, guarda o código e o status responde', async () => {
    const a = await setup()
    const appId = `del-${Math.random()}`
    const f = fakeConnections({
      igOAuth: fakeInstagramOAuth({ exchangeCode: async () => ({ shortLivedToken: 's', appScopedUserId: appId, permissions: [] }) }),
    })
    await completeConnection(f.deps, { platform: 'instagram', companyId: a.u.companyId, userId: a.u.userId, code: 'c', resolveAccount: a.resolveAccount })
    const req = await recordDataDeletion(f.deps.sql, { appScopedUserId: appId })
    expect(req).toMatchObject({ connections: 1, status: 'completed' })
    expect(req.confirmationCode).toMatch(/^[A-Za-z0-9-]{20,}$/)
    expect(await connRow(a.u.companyId)).toMatchObject({
      status: 'revoked',
      revoked_reason: 'data_deletion',
      username: null,
      display_name: null,
      app_scoped_user_id: null,
      token_ciphertext: null,
    })
    expect((await connRow(a.u.companyId))!.scopes).toEqual([])
    expect(await getDataDeletion(f.deps.sql, req.confirmationCode)).toMatchObject({ status: 'completed', connections: 1 })
    expect(await getDataDeletion(f.deps.sql, 'nao-existe')).toBeNull()
  })
})

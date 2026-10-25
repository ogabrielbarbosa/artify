import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, creatorFor, databaseUrl, deleteTestUsers, makePlatformAdmin } from '@repo/db/testing'
import {
  ActionError,
  disconnectPlatform,
  linkOwnAccountForConnection,
  prepareConnection,
  type ActionDeps,
  type JobsPort,
  type RequestContext,
} from '../src/index.js'

type U = { userId: string; companyId: string }
let sql: Sql
const created: string[] = []
const calls: { method: string; args: unknown }[] = []

const jobs = new Proxy({} as JobsPort, {
  get: (_t, method: string) => async (args: unknown) => {
    calls.push({ method, args })
    return method === 'disconnectPlatform' ? { disconnected: true } : { jobId: randomUUID() }
  },
})
const deps = (): ActionDeps => ({ sql, jobs })

beforeAll(() => {
  sql = createSql(databaseUrl)
})
afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function user(): Promise<U> {
  const u = await createTestUser()
  created.push(u.userId)
  return u
}
const ctxOf = (u: U, companyId = u.companyId, admin = false): RequestContext => ({
  userId: u.userId,
  companyId,
  isPlatformAdmin: admin,
  actingAsAdmin: admin,
  origin: 'web',
  originDetail: 'instagram_oauth',
})
async function own(u: U, platform: 'instagram' | 'linkedin', handle: string) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into account (company_id, creator_id, kind, platform, handle, origin)
    values (${u.companyId}, ${await creatorFor(u.companyId, 'own')}, 'own', ${platform}, ${handle}, 'web') returning id`
  return r!.id
}
const codeOf = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as ActionError).code

describe('prepareConnection', () => {
  it('LinkedIn sem conta própria → own_account_required; com conta devolve o handle', async () => {
    const u = await user()
    expect(await codeOf(prepareConnection(deps(), ctxOf(u), 'linkedin'))).toBe('own_account_required')
    expect(await prepareConnection(deps(), ctxOf(u), 'instagram')).toEqual({ ownAccount: null, handle: null })
    const id = await own(u, 'linkedin', 'gabriel-li')
    expect(await prepareConnection(deps(), ctxOf(u), 'linkedin')).toEqual({ ownAccount: { id, handle: 'gabriel-li' }, handle: null })
  })

  // F — o LinkedIn entra pelo link no mesmo clique do OAuth.
  it('LinkedIn sem conta com o link do perfil → devolve o handle normalizado', async () => {
    const u = await user()
    expect(await prepareConnection(deps(), ctxOf(u), 'linkedin', { profileUrl: 'https://www.linkedin.com/in/Gabriel-B/' })).toEqual({
      ownAccount: null,
      handle: 'gabriel-b',
    })
  })

  it('link que não é do LinkedIn → invalid_handle', async () => {
    const u = await user()
    expect(await codeOf(prepareConnection(deps(), ctxOf(u), 'linkedin', { profileUrl: 'instagram.com/fulano' }))).toBe('invalid_handle')
  })

  it('link de um perfil que já está em Inspiração (rival ou referência) → account_exists antes do OAuth', async () => {
    const u = await user()
    await adminSql`
      insert into account (company_id, creator_id, kind, platform, handle, origin)
      values (${u.companyId}, ${await creatorFor(u.companyId, 'rival')}, 'rival', 'linkedin', 'fulana-rival', 'web')`
    const err = (await prepareConnection(deps(), ctxOf(u), 'linkedin', { profileUrl: 'linkedin.com/in/Fulana-Rival' }).catch((e) => e)) as ActionError
    expect(err.code).toBe('account_exists')
    expect(err.detail).toBe('Esse perfil já está em Inspiração; remova de lá antes de conectar como seu')
  })

  it('com conta própria e outro link → own_exists; o mesmo link passa', async () => {
    const u = await user()
    const id = await own(u, 'linkedin', 'gabriel-li')
    expect(await codeOf(prepareConnection(deps(), ctxOf(u), 'linkedin', { profileUrl: 'linkedin.com/in/outra' }))).toBe('own_exists')
    expect(await prepareConnection(deps(), ctxOf(u), 'linkedin', { profileUrl: 'linkedin.com/in/gabriel-li' })).toEqual({
      ownAccount: { id, handle: 'gabriel-li' },
      handle: 'gabriel-li',
    })
  })
})

describe('linkOwnAccountForConnection', () => {
  it('Instagram: mesmo @ sem caixa → a conta própria', async () => {
    const u = await user()
    const id = await own(u, 'instagram', 'ogabarbosa')
    const r = await linkOwnAccountForConnection(deps(), ctxOf(u), {
      platform: 'instagram',
      username: 'OgaBarbosa',
      displayName: null,
    })
    expect(r).toEqual({ accountId: id })
  })

  it('Instagram: outro @ → troca a conta própria (apaga a antiga, cadastra a nova na mesma pessoa)', async () => {
    const u = await user()
    const old = await own(u, 'instagram', 'ogabarbosa')
    calls.length = 0
    const r = await linkOwnAccountForConnection(deps(), ctxOf(u), {
      platform: 'instagram',
      username: 'Outra',
      displayName: 'Outra Conta',
    })
    expect(r.accountId).not.toBe(old)
    expect(await adminSql`select 1 from account where id = ${old}`).toHaveLength(0)
    const [acc] = await adminSql`select kind, handle, creator_id from account where id = ${r.accountId}`
    expect(acc).toMatchObject({ kind: 'own', handle: 'outra', creator_id: await creatorFor(u.companyId, 'own') })
    expect(calls.filter((c) => c.method === 'enqueueIngest')).toHaveLength(1)
  })

  it('Instagram sem conta própria → cadastra e enfileira a ingestão', async () => {
    const u = await user()
    calls.length = 0
    const r = await linkOwnAccountForConnection(deps(), ctxOf(u), {
      platform: 'instagram',
      username: 'novaconta',
      displayName: 'Nova Conta',
    })
    const [acc] = await adminSql`select kind, handle, creator_id from account where id = ${r.accountId}`
    expect(acc).toMatchObject({ kind: 'own', handle: 'novaconta' })
    expect(acc!.creator_id).not.toBeNull()
    expect(calls.filter((c) => c.method === 'enqueueIngest')).toHaveLength(1)
  })

  it('LinkedIn → a conta própria; sem ela → own_account_required', async () => {
    const u = await user()
    const id = await own(u, 'linkedin', 'gabriel-li')
    expect(
      await linkOwnAccountForConnection(deps(), ctxOf(u), { platform: 'linkedin', username: null, displayName: 'G' }),
    ).toEqual({ accountId: id })
    const v = await user()
    expect(
      await codeOf(linkOwnAccountForConnection(deps(), ctxOf(v), { platform: 'linkedin', username: null, displayName: 'G' })),
    ).toBe('own_account_required')
  })

  it('LinkedIn sem conta com o handle do state → cria a conta própria com o nome do OIDC', async () => {
    const u = await user()
    calls.length = 0
    const r = await linkOwnAccountForConnection(
      deps(),
      ctxOf(u),
      { platform: 'linkedin', username: null, displayName: 'Gabriel Barbosa' },
      { linkedinHandle: 'gabriel-b' },
    )
    const [acc] = await adminSql`select kind, platform, handle, display_name, creator_id from account where id = ${r.accountId}`
    expect(acc).toMatchObject({ kind: 'own', platform: 'linkedin', handle: 'gabriel-b' })
    expect(acc!.creator_id).toBe(await creatorFor(u.companyId, 'own'))
    expect(calls.filter((c) => c.method === 'enqueueIngest')).toHaveLength(1)
  })

  it('superadmin agindo em company alheia', async () => {
    const admin = await user()
    await makePlatformAdmin(admin.userId)
    const client = await user()
    const id = await own(client, 'instagram', 'cliente')
    const r = await linkOwnAccountForConnection(deps(), ctxOf(admin, client.companyId, true), {
      platform: 'instagram',
      username: 'cliente',
      displayName: null,
    })
    expect(r).toEqual({ accountId: id })
  })
})

describe('disconnectPlatform', () => {
  it('chama o port com a company do contexto', async () => {
    const u = await user()
    calls.length = 0
    expect(await disconnectPlatform(deps(), ctxOf(u), 'instagram')).toEqual({ disconnected: true, scheduledCards: 0 })
    expect(calls).toEqual([
      {
        method: 'disconnectPlatform',
        args: { companyId: u.companyId, platform: 'instagram', origin: 'web', originDetail: 'instagram_oauth', createdBy: u.userId },
      },
    ])
  })
})

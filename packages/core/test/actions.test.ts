import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers, creatorFor } from '@repo/db/testing'
import {
  ActionError,
  addAccount,
  addSubreddit,
  analyzePostUrl,
  removeAccount,
  removeSubreddit,
  syncAccountNow,
  syncProfileNow,
  syncRedditNow,
  type ActionDeps,
  type JobsPort,
  type RequestContext,
} from '../src/index.js'

type U = { userId: string; companyId: string }
type PortCall = { method: keyof JobsPort; args: Record<string, unknown> }

let sql: Sql
const created: string[] = []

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

function ctxOf(u: U, origin: RequestContext['origin'] = 'web', originDetail: string | null = null): RequestContext {
  return { userId: u.userId, companyId: u.companyId, isPlatformAdmin: false, actingAsAdmin: false, origin, originDetail }
}

/** Port de jobs fake: registra as chamadas e devolve um jobId novo (sem pg-boss nem linha de job). */
function fakeDeps(opts: { fail?: boolean; onCall?: (c: PortCall) => Promise<void> } = {}) {
  const calls: PortCall[] = []
  const record =
    (method: keyof JobsPort) =>
    async (args: Record<string, unknown>): Promise<{ jobId: string }> => {
      const call = { method, args }
      calls.push(call)
      await opts.onCall?.(call)
      if (opts.fail) throw new Error('fila fora do ar')
      return { jobId: randomUUID() }
    }
  const jobs: JobsPort = {
    enqueueIngest: record('enqueueIngest'),
    enqueueSync: record('enqueueSync'),
    enqueueAnalyzeUrl: record('enqueueAnalyzeUrl'),
    enqueueRedditSync: record('enqueueRedditSync'),
    enqueueReanalyze: record('enqueueReanalyze'),
    enqueueSyncProfile: record('enqueueSyncProfile'),
  }
  const deps: ActionDeps = { sql, jobs }
  return { deps, calls }
}

async function insertAccount(u: U, handle: string, kind: 'own' | 'rival' | 'reference'): Promise<string> {
  const [row] = await adminSql<{ id: string }[]>`
    insert into public.account (company_id, creator_id, kind, handle, origin, created_by)
    values (${u.companyId}, ${await creatorFor(u.companyId, kind)}, ${kind}, ${handle}, 'web', ${u.userId})
    returning id
  `
  return row!.id
}

const accountById = async (id: string) =>
  (await adminSql`select * from public.account where id = ${id}`)[0] as Record<string, unknown> | undefined

async function expectActionError(p: Promise<unknown>, code: ActionError['code']) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(ActionError)
  expect((err as ActionError).code).toBe(code)
}

describe('addAccount', () => {
  it('addAccount grava origin do ctx (mcp/ChatGPT) na conta e no job', async () => {
    const u = await user()
    const { deps, calls } = fakeDeps()

    const { account, jobId } = await addAccount(deps, ctxOf(u, 'mcp', 'ChatGPT'), { handle: '@Fulano', kind: 'rival' })

    expect(account).toMatchObject({
      companyId: u.companyId,
      handle: 'fulano',
      kind: 'rival',
      platform: 'instagram',
      status: 'active',
      origin: 'mcp',
      originDetail: 'ChatGPT',
      createdBy: u.userId,
    })
    expect(await accountById(account.id)).toMatchObject({ origin: 'mcp', origin_detail: 'ChatGPT', created_by: u.userId })
    expect(calls).toEqual([
      {
        method: 'enqueueIngest',
        args: { companyId: u.companyId, accountId: account.id, origin: 'mcp', originDetail: 'ChatGPT', createdBy: u.userId },
      },
    ])
    expect(jobId).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('grava a conta (commit) antes de enfileirar', async () => {
    const u = await user()
    let seen: unknown
    const { deps } = fakeDeps({
      onCall: async (c) => {
        seen = await accountById(c.args.accountId as string)
      },
    })
    await addAccount(deps, ctxOf(u), { handle: 'commitado', kind: 'own' })
    expect(seen).toMatchObject({ handle: 'commitado' })
  })

  it('addAccount de rival que era reference promove para rival e ingere', async () => {
    const u = await user()
    const refId = await insertAccount(u, 'referencia', 'reference')
    const { deps, calls } = fakeDeps()

    const { account } = await addAccount(deps, ctxOf(u), { handle: 'https://www.instagram.com/Referencia/', kind: 'rival' })

    expect(account.id).toBe(refId)
    expect(account.kind).toBe('rival')
    expect(await accountById(refId)).toMatchObject({ kind: 'rival' })
    expect(calls.map((c) => [c.method, c.args.accountId])).toEqual([['enqueueIngest', refId]])
  })

  it('own sobre reference, sem own na company → promove para own e ingere', async () => {
    const u = await user()
    const refId = await insertAccount(u, 'eumesmo', 'reference')
    const { deps, calls } = fakeDeps()

    const { account } = await addAccount(deps, ctxOf(u), { handle: '@EuMesmo', kind: 'own' })

    expect(account.id).toBe(refId)
    expect(account.kind).toBe('own')
    expect(await accountById(refId)).toMatchObject({ kind: 'own' })
    expect(calls.map((c) => [c.method, c.args.accountId])).toEqual([['enqueueIngest', refId]])
  })

  it('own sobre reference quando a company já tem own → account_exists', async () => {
    const u = await user()
    await insertAccount(u, 'jasoudono', 'own')
    const refId = await insertAccount(u, 'outraref', 'reference')
    const { deps, calls } = fakeDeps()

    await expectActionError(addAccount(deps, ctxOf(u), { handle: 'outraref', kind: 'own' }), 'account_exists')
    expect(await accountById(refId)).toMatchObject({ kind: 'reference' })
    expect(calls).toHaveLength(0)
  })

  it('rival que já existe → account_exists', async () => {
    const u = await user()
    await insertAccount(u, 'jaexiste', 'rival')
    const { deps, calls } = fakeDeps()
    await expectActionError(addAccount(deps, ctxOf(u), { handle: '@JaExiste', kind: 'rival' }), 'account_exists')
    expect(calls).toHaveLength(0)
  })

  it('segunda conta own → account_exists', async () => {
    const u = await user()
    const { deps, calls } = fakeDeps()
    await addAccount(deps, ctxOf(u), { handle: 'primeira', kind: 'own' })
    await expectActionError(addAccount(deps, ctxOf(u), { handle: 'segunda', kind: 'own' }), 'account_exists')
    expect(calls).toHaveLength(1)
  })

  it('handle inválido → invalid_handle, nada enfileirado', async () => {
    const u = await user()
    const { deps, calls } = fakeDeps()
    await expectActionError(addAccount(deps, ctxOf(u), { handle: 'ful ano', kind: 'rival' }), 'invalid_handle')
    expect(calls).toHaveLength(0)
  })

  it('enqueue falhou: a ação lança e a conta fica (o resync recupera)', async () => {
    const u = await user()
    const { deps } = fakeDeps({ fail: true })
    await expect(addAccount(deps, ctxOf(u), { handle: 'semfila', kind: 'rival' })).rejects.toThrow('fila fora do ar')
    const rows = await adminSql`select id from public.account where company_id = ${u.companyId} and handle = 'semfila'`
    expect(rows).toHaveLength(1)
  })
})

describe('removeAccount', () => {
  it('removeAccount de outra company → not_found', async () => {
    const a = await user()
    const b = await user()
    const id = await insertAccount(b, 'dabcompany', 'rival')
    const { deps } = fakeDeps()
    await expectActionError(removeAccount(deps, ctxOf(a), id), 'not_found')
    expect(await accountById(id)).toBeDefined()
  })

  it('id que não é uuid → not_found', async () => {
    const a = await user()
    const { deps } = fakeDeps()
    await expectActionError(removeAccount(deps, ctxOf(a), 'nao-e-uuid'), 'not_found')
  })

  it('apaga a conta e os posts dela e devolve quantos posts saíram', async () => {
    const u = await user()
    const id = await insertAccount(u, 'vaisumir', 'rival')
    await adminSql`
      insert into public.post (company_id, account_id, external_id, format)
      values (${u.companyId}, ${id}, 'POST1', 'reel')
    `
    const { deps } = fakeDeps()
    expect(await removeAccount(deps, ctxOf(u), id)).toEqual({ deletedPosts: 1 })
    expect(await accountById(id)).toBeUndefined()
    expect(await adminSql`select id from public.post where account_id = ${id}`).toHaveLength(0)
  })
})

describe('syncAccountNow', () => {
  it('conta nunca coletada (last_synced_at nulo) → ingestão completa', async () => {
    const u = await user()
    const id = await insertAccount(u, 'nunca-coletada', 'rival')
    const { deps, calls } = fakeDeps()
    await syncAccountNow(deps, ctxOf(u, 'mcp', 'Claude'), id)
    expect(calls).toEqual([
      {
        method: 'enqueueIngest',
        args: { companyId: u.companyId, accountId: id, origin: 'mcp', originDetail: 'Claude', createdBy: u.userId },
      },
    ])
  })

  it('conta já coletada enfileira sync com a origem do ctx', async () => {
    const u = await user()
    const id = await insertAccount(u, 'sincronizar', 'rival')
    await adminSql`update public.account set last_synced_at = now() where id = ${id}`
    const { deps, calls } = fakeDeps()
    const { jobId } = await syncAccountNow(deps, ctxOf(u, 'mcp', 'Claude'), id)
    expect(jobId).toBeTruthy()
    expect(calls).toEqual([
      {
        method: 'enqueueSync',
        args: { companyId: u.companyId, accountId: id, origin: 'mcp', originDetail: 'Claude', createdBy: u.userId },
      },
    ])
  })

  it('conta de outra company → not_found', async () => {
    const a = await user()
    const b = await user()
    const id = await insertAccount(b, 'alheia', 'rival')
    const { deps, calls } = fakeDeps()
    await expectActionError(syncAccountNow(deps, ctxOf(a), id), 'not_found')
    expect(calls).toHaveLength(0)
  })
})

describe('syncProfileNow', () => {
  it('enfileira sync_profile com a origem do ctx', async () => {
    const u = await user()
    const id = await insertAccount(u, 'perfil', 'own')
    const { deps, calls } = fakeDeps()
    const { jobId } = await syncProfileNow(deps, ctxOf(u, 'mcp', 'Claude'), id)
    expect(jobId).toBeTruthy()
    expect(calls).toEqual([
      {
        method: 'enqueueSyncProfile',
        args: { companyId: u.companyId, accountId: id, origin: 'mcp', originDetail: 'Claude', createdBy: u.userId },
      },
    ])
  })

  it('id inválido ou de outra company → not_found', async () => {
    const a = await user()
    const b = await user()
    const id = await insertAccount(b, 'alheia-perfil', 'rival')
    const { deps, calls } = fakeDeps()
    await expectActionError(syncProfileNow(deps, ctxOf(a), id), 'not_found')
    await expectActionError(syncProfileNow(deps, ctxOf(a), 'nao-e-uuid'), 'not_found')
    expect(calls).toHaveLength(0)
  })

  it.each(['queued', 'running'])('com sync_profile %s da mesma conta devolve o job dele', async (status) => {
    const u = await user()
    const id = await insertAccount(u, `ativo-${status}`, 'own')
    const [job] = await adminSql<{ id: string }[]>`
      insert into public.job (company_id, kind, status, account_id, origin, created_by)
      values (${u.companyId}, 'sync_profile', ${status}, ${id}, 'web', ${u.userId})
      returning id
    `
    const { deps, calls } = fakeDeps()
    const res = await syncProfileNow(deps, ctxOf(u), id)
    expect(res).toEqual({ jobId: job!.id })
    expect(calls).toHaveLength(0)
  })

  it('job sync_profile já concluído não bloqueia', async () => {
    const u = await user()
    const id = await insertAccount(u, 'concluido', 'own')
    await adminSql`
      insert into public.job (company_id, kind, status, account_id, origin, created_by)
      values (${u.companyId}, 'sync_profile', 'succeeded', ${id}, 'web', ${u.userId})
    `
    const { deps, calls } = fakeDeps()
    await syncProfileNow(deps, ctxOf(u), id)
    expect(calls).toHaveLength(1)
  })

  it('conta pausada enfileira normalmente', async () => {
    const u = await user()
    const id = await insertAccount(u, 'pausada', 'rival')
    await adminSql`update public.account set status = 'paused' where id = ${id}`
    const { deps, calls } = fakeDeps()
    await syncProfileNow(deps, ctxOf(u), id)
    expect(calls).toHaveLength(1)
  })
})

describe('analyzePostUrl', () => {
  it('analyzePostUrl com link inválido → invalid_url', async () => {
    const u = await user()
    const { deps, calls } = fakeDeps()
    await expectActionError(analyzePostUrl(deps, ctxOf(u), 'https://www.instagram.com/fulano/'), 'invalid_url')
    expect(calls).toHaveLength(0)
  })

  it('enfileira com o link canônico', async () => {
    const u = await user()
    const { deps, calls } = fakeDeps()
    await analyzePostUrl(deps, ctxOf(u), 'instagram.com/reel/ABC123/?igsh=x')
    expect(calls).toEqual([
      {
        method: 'enqueueAnalyzeUrl',
        args: {
          companyId: u.companyId,
          platform: 'instagram',
          url: 'https://www.instagram.com/p/ABC123/',
          origin: 'web',
          originDetail: null,
          createdBy: u.userId,
        },
      },
    ])
  })
})

describe('subreddits', () => {
  it('addSubreddit normaliza e grava a origem', async () => {
    const u = await user()
    const { deps } = fakeDeps()
    const row = await addSubreddit(deps, ctxOf(u, 'mcp', 'ChatGPT'), '/r/Marketing')
    expect(row).toMatchObject({
      companyId: u.companyId,
      name: 'marketing',
      isActive: true,
      origin: 'mcp',
      originDetail: 'ChatGPT',
      createdBy: u.userId,
    })
  })

  it('repetido → subreddit_exists; inválido → invalid_subreddit', async () => {
    const u = await user()
    const { deps } = fakeDeps()
    await addSubreddit(deps, ctxOf(u), 'entrepreneur')
    await expectActionError(addSubreddit(deps, ctxOf(u), 'r/Entrepreneur'), 'subreddit_exists')
    await expectActionError(addSubreddit(deps, ctxOf(u), 'meu sub'), 'invalid_subreddit')
  })

  it('removeSubreddit de outra company → not_found; da própria apaga', async () => {
    const a = await user()
    const b = await user()
    const { deps } = fakeDeps()
    const theirs = await addSubreddit(deps, ctxOf(b), 'marketing')
    await expectActionError(removeSubreddit(deps, ctxOf(a), theirs.id), 'not_found')
    await removeSubreddit(deps, ctxOf(b), theirs.id)
    expect(await adminSql`select id from public.subreddit where id = ${theirs.id}`).toHaveLength(0)
  })

  it('syncRedditNow enfileira com a origem do ctx', async () => {
    const u = await user()
    const { deps, calls } = fakeDeps()
    await syncRedditNow(deps, ctxOf(u, 'mcp', 'ChatGPT'))
    expect(calls).toEqual([
      {
        method: 'enqueueRedditSync',
        args: { companyId: u.companyId, origin: 'mcp', originDetail: 'ChatGPT', createdBy: u.userId },
      },
    ])
  })
})

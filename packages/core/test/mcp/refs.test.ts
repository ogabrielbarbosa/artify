import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers, creatorFor } from '@repo/db/testing'
import { ActionError, resolveRequestContext, type RequestContext } from '../../src/index.js'
import { z } from 'zod'
import { checkCollectRate, resolveAccountRef, resolveSubredditRef, runTool, type ToolDef } from '../../src/mcp/index.js'

let sql: Sql
let a: { userId: string; companyId: string }
let b: { userId: string; companyId: string }
let ctxA: RequestContext
let accountA: string
let accountB: string
let subA: string
let subB: string
const created: string[] = []

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    if (e instanceof ActionError) return e.code
    throw e
  }
  return 'ok'
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Refs A' })
  b = await createTestUser({ companyName: 'Refs B' })
  created.push(a.userId, b.userId)
  ctxA = await resolveRequestContext(sql, {
    userId: a.userId,
    action: 'teste',
    origin: 'mcp',
    originDetail: 'Claude',
  })
  const acc = async (companyId: string, handle: string) =>
    (
      await adminSql<{ id: string }[]>`
      insert into account (company_id, creator_id, kind, handle, origin)
      values (${companyId}, ${await creatorFor(companyId, 'rival')}, 'rival', ${handle}, 'web') returning id`
    )[0]!.id
  accountA = await acc(a.companyId, 'fulano')
  accountB = await acc(b.companyId, 'ciclano')
  const sub = async (companyId: string, name: string) =>
    (
      await adminSql<{ id: string }[]>`
      insert into subreddit (company_id, name, origin) values (${companyId}, ${name}, 'web') returning id`
    )[0]!.id
  subA = await sub(a.companyId, 'marketing')
  subB = await sub(b.companyId, 'secreto')
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('resolveAccountRef', () => {
  it('aceita id, "@Fulano" e "fulano"; conta de outra company → not_found', async () => {
    for (const ref of [accountA, '@Fulano', 'fulano', 'FULANO']) {
      const row = await withUser(sql, a.userId, (tx) => resolveAccountRef(tx, ctxA, ref))
      expect(row.id).toBe(accountA)
    }
    // por id e por @ de B, nunca devolve dado de B
    for (const ref of [accountB, '@ciclano', 'ciclano', randomUUID(), '@@@', '']) {
      expect(await code(withUser(sql, a.userId, (tx) => resolveAccountRef(tx, ctxA, ref)))).toBe('not_found')
    }
  })
})

describe('resolveSubredditRef', () => {
  it('aceita id, "r/Marketing" e "marketing"; subreddit de outra company → not_found', async () => {
    for (const ref of [subA, 'r/Marketing', 'marketing', '/r/marketing']) {
      const row = await withUser(sql, a.userId, (tx) => resolveSubredditRef(tx, ctxA, ref))
      expect(row.id).toBe(subA)
    }
    for (const ref of [subB, 'secreto', 'r/secreto', randomUUID(), '']) {
      expect(await code(withUser(sql, a.userId, (tx) => resolveSubredditRef(tx, ctxA, ref)))).toBe('not_found')
    }
  })
})

describe('checkCollectRate', () => {
  const addJobs = (n: number, userId: string, companyId: string, ageSeconds = 0) =>
    adminSql`insert into job (company_id, kind, origin, created_by, created_at)
      select ${companyId}, 'sync_account', (case when g % 2 = 0 then 'web' else 'mcp' end)::origin, ${userId},
        now() - make_interval(secs => ${ageSeconds}) from generate_series(1, ${n}) g`

  it('10 jobs do usuário no último minuto (qualquer origem) → rate_limited', async () => {
    await addJobs(9, a.userId, a.companyId)
    await expect(checkCollectRate(sql, ctxA)).resolves.toBeUndefined()
    await addJobs(1, a.userId, a.companyId)
    expect(await code(checkCollectRate(sql, ctxA))).toBe('rate_limited')
  })

  it('jobs antigos e de outro usuário não contam', async () => {
    const ctxB = await resolveRequestContext(sql, { userId: b.userId, action: 't', origin: 'mcp', originDetail: null })
    await addJobs(20, b.userId, b.companyId, 120)
    await addJobs(20, a.userId, a.companyId, 120)
    await expect(checkCollectRate(sql, ctxB)).resolves.toBeUndefined()
  })
})

describe('runTool com collects', () => {
  it('tool que coleta com o limite estourado → rate_limited sem chamar o handler', async () => {
    let called = false
    const def: ToolDef<any, any> = {
      name: 'fake_collect',
      title: 'Fake',
      description: 'teste',
      input: z.object({}),
      output: z.object({}),
      annotations: {},
      collects: true,
      handler: async () => {
        called = true
        return { summary: 'ok', data: {} }
      },
    }
    const tc = { deps: { sql, jobs: {} as never }, userId: a.userId, isPlatformAdmin: false, clientName: 'Claude', clientId: 'c' }
    // a já tem 20 jobs recentes do teste anterior
    await adminSql`insert into job (company_id, kind, origin, created_by) select ${a.companyId}, 'sync_account', 'mcp', ${a.userId} from generate_series(1, 10)`
    const res = await runTool(def, {}, tc)
    expect(res.isError).toBe(true)
    expect(res.errorCode).toBe('rate_limited')
    expect(called).toBe(false)
  })
})

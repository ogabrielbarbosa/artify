import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { createGetJobTool, MAX_JOB_WAIT_MS, runTool } from '../../src/mcp/index.js'
import type { JobsPort } from '../../src/index.js'
import { account, makeCaller, type U } from './helpers.js'

let sql: Sql
let call: ReturnType<typeof makeCaller>
let a: U
let b: U
let acc: string
const created: string[] = []

async function job(companyId: string, status: string, over: { progress?: number; total?: number | null; error?: string | null; accountId?: string | null } = {}) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into public.job (company_id, kind, status, progress, total, error, account_id, origin)
    values (${companyId}, 'sync_account', ${status}, ${over.progress ?? 0}, ${over.total ?? null}, ${over.error ?? null}, ${over.accountId ?? null}, 'mcp')
    returning id`
  return r!.id
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  call = makeCaller(sql)
  a = await createTestUser({ companyName: 'Jobs A' })
  b = await createTestUser({ companyName: `Jobs B ${randomUUID().slice(0, 6)}` })
  created.push(a.userId, b.userId)
  acc = await account(a.companyId, 'rival', 'jobrival')
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('get_job', () => {
  it('devolve status, progresso, total, erro e conta sem esperar', async () => {
    const ok = await job(a.companyId, 'running', { progress: 3, total: 10, accountId: acc })
    const res = await call('get_job', { job_id: ok }, a)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent).toMatchObject({ id: ok, kind: 'sync_account', status: 'running', progress: 3, total: 10, error: null, account_id: acc, account_handle: 'jobrival' })
    const bad = await job(a.companyId, 'failed', { error: 'apify caiu' })
    const f = await call('get_job', { job_id: bad }, a)
    expect(f.structuredContent).toMatchObject({ status: 'failed', error: 'apify caiu', total: null })
    expect(f.content[0].text).toContain('apify caiu')
  })

  it('com wait_seconds 10 de job que termina em 2 s volta em ~2 s com succeeded', async () => {
    const id = await job(a.companyId, 'running', { progress: 1, total: 2 })
    setTimeout(() => {
      // postgres.js só executa a query ao ser aguardada.
      void adminSql`update public.job set status = 'succeeded', progress = 2, finished_at = now() where id = ${id}`.execute()
    }, 1500)
    const t0 = Date.now()
    const res = await call('get_job', { job_id: id, wait_seconds: 10 }, a)
    const dt = Date.now() - t0
    expect(res.structuredContent).toMatchObject({ status: 'succeeded', progress: 2 })
    expect(dt).toBeGreaterThanOrEqual(1400)
    expect(dt).toBeLessThan(3500)
  })

  it('wait_seconds esgotado devolve o estado atual (ainda running)', async () => {
    const id = await job(a.companyId, 'running')
    const t0 = Date.now()
    const res = await call('get_job', { job_id: id, wait_seconds: 2 }, a)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent.status).toBe('running')
    expect(Date.now() - t0).toBeGreaterThanOrEqual(1900)
    expect(res.content[0].text).toMatch(/ainda/i)
  })

  it('wait_seconds 60 espera no máximo 45 s (relógio injetado) e o texto pede para chamar de novo', async () => {
    expect(MAX_JOB_WAIT_MS).toBe(45_000)
    const id = await job(a.companyId, 'running', { progress: 1, total: 4 })
    let t = 0
    const slept: number[] = []
    const tool = createGetJobTool({
      now: () => t,
      sleep: async (ms) => {
        slept.push(ms)
        t += ms
      },
    })
    const res = await runTool(tool, { job_id: id, wait_seconds: 60 }, {
      deps: { sql, jobs: {} as never },
      userId: a.userId,
      isPlatformAdmin: false,
      clientName: 'Claude',
      clientId: randomUUID(),
    })
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent).toMatchObject({ status: 'running' })
    expect(t).toBe(45_000)
    expect(Math.max(...slept)).toBeLessThanOrEqual(1000)
    expect(res.content[0].text).toBe('Job sync_account ainda em andamento (1/4); chame `get_job` de novo.')
  })

  it('o teto é injetável: maxWaitMs 1500 com wait_seconds 60 volta em ~1,5 s', async () => {
    const id = await job(a.companyId, 'queued')
    const tool = createGetJobTool({ maxWaitMs: 1500 })
    const t0 = Date.now()
    const res = await runTool(tool, { job_id: id, wait_seconds: 60 }, {
      deps: { sql, jobs: {} as never },
      userId: a.userId,
      isPlatformAdmin: false,
      clientName: 'Claude',
      clientId: randomUUID(),
    })
    const dt = Date.now() - t0
    expect(dt).toBeGreaterThanOrEqual(1400)
    expect(dt).toBeLessThan(3000)
    expect(res.content[0].text).toMatch(/ainda na fila \(0\); chame `get_job` de novo\.$/)
  })

  it('job já terminado com wait_seconds não espera', async () => {
    const id = await job(a.companyId, 'succeeded')
    const t0 = Date.now()
    await call('get_job', { job_id: id, wait_seconds: 30 }, a)
    expect(Date.now() - t0).toBeLessThan(1000)
  })

  it('job de outra company, inexistente ou id inválido → not_found sem esperar', async () => {
    const foreign = await job(b.companyId, 'running')
    for (const id of [foreign, randomUUID(), 'abc']) {
      const t0 = Date.now()
      const res = await call('get_job', { job_id: id, wait_seconds: 30 }, a)
      expect(res.isError).toBe(true)
      expect(res._meta?.code).toBe('not_found')
      expect(Date.now() - t0).toBeLessThan(1000)
    }
  })

  it('wait_seconds fora de 0–60 → invalid_body', async () => {
    const id = await job(a.companyId, 'running')
    expect((await call('get_job', { job_id: id, wait_seconds: 61 }, a))._meta?.code).toBe('invalid_body')
    expect((await call('get_job', { job_id: id, wait_seconds: -1 }, a))._meta?.code).toBe('invalid_body')
  })
})

// I — coletas
describe('get_job com job cancelado', () => {
  it('wait_seconds não espera e o texto diz cancelado', async () => {
    const id = await job(a.companyId, 'canceled', { progress: 2, total: 5 })
    const t0 = Date.now()
    const res = await call('get_job', { job_id: id, wait_seconds: 30 }, a)
    expect(Date.now() - t0).toBeLessThan(1000)
    expect(res.structuredContent).toMatchObject({ status: 'canceled', progress: 2, total: 5 })
    expect(res.content[0].text).toBe('Job sync_account cancelado (2/5).')
  })
})

describe('cancel_job', () => {
  const portCalls: { jobId: string; canceledBy: string | null }[] = []
  // Port fake com o mesmo efeito do real na linha de `job` (o pg-boss fica de fora).
  const jobs = new Proxy({} as JobsPort, {
    get: (_t, method) =>
      method === 'cancelJob'
        ? async (a: { jobId: string; canceledBy: string | null }) => {
            portCalls.push(a)
            const [r] = await adminSql<{ id: string | null }[]>`select id from public.cancel_job(${a.jobId}, ${a.canceledBy})`
            return { canceled: Boolean(r?.id) }
          }
        : () => Promise.reject(new Error('não enfileira')),
  })
  const cancel = (id: string, u: U) => makeCaller(sql, jobs)('cancel_job', { job_id: id }, u)

  it('cancela job running com quem cancelou', async () => {
    const id = await job(a.companyId, 'running', { progress: 1, total: 3 })
    const res = await cancel(id, a)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent).toEqual({ id, status: 'canceled' })
    expect(res.content[0].text).toContain('Coleta cancelada')
    expect(portCalls.at(-1)).toEqual({ jobId: id, canceledBy: a.userId })
    const [row] = await adminSql<{ status: string }[]>`select status from public.job where id = ${id}`
    expect(row!.status).toBe('canceled')
  })

  it('job de outra company ou id inválido → not_found', async () => {
    const foreign = await job(b.companyId, 'running')
    expect((await cancel(foreign, a))._meta?.code).toBe('not_found')
    expect((await cancel('abc', a))._meta?.code).toBe('not_found')
  })

  it('job já terminado → not_cancelable', async () => {
    const id = await job(a.companyId, 'succeeded')
    expect((await cancel(id, a))._meta?.code).toBe('not_cancelable')
  })

  it('kind fora da lista (publish_card) → not_cancelable, sem chamar o port', async () => {
    const [r] = await adminSql<{ id: string }[]>`
      insert into public.job (company_id, kind, status, origin) values (${a.companyId}, 'publish_card', 'running', 'mcp')
      returning id`
    const before = portCalls.length
    expect((await cancel(r!.id, a))._meta?.code).toBe('not_cancelable')
    expect(portCalls.length).toBe(before)
  })
})

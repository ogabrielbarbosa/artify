import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { createJobsPort, type Enqueue, type QueueName } from '@repo/jobs'
import { createApp } from '../src/app.js'

const SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:55321'
// Chave anon da stack local (`supabase status -o env`); é pública e igual em toda instalação.
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'

type TestUser = { userId: string; companyId: string; token: string }

let sql: Sql
let supabase: SupabaseClient
let a: TestUser
let b: TestUser
const created: string[] = []
const sent: { queue: QueueName; data: any }[] = []

// Sem pg-boss: o port de jobs real (linha de job + envio) com um enqueue que só registra.
const recording: Enqueue = async (queue, data) => {
  sent.push({ queue, data })
}

function client(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } })
}

async function signUp(companyName: string): Promise<TestUser> {
  const { data, error } = await client().auth.signUp({
    email: `api-${randomUUID()}@teste.dev`,
    password: `senha-${randomUUID()}`,
    options: { data: { company_name: companyName } },
  })
  if (error) throw error
  if (!data.user || !data.session) throw new Error('signUp sem sessão: confirmação de e-mail ligada?')
  created.push(data.user.id)
  const [row] = await adminSql<{ company_id: string }[]>`
    select company_id from public.company_user where profile_id = ${data.user.id} and role = 'owner'
  `
  if (!row) throw new Error(`cadastro não criou company para ${data.user.id}`)
  return { userId: data.user.id, companyId: row.company_id, token: data.session.access_token }
}

function appWith(enqueue: Enqueue = recording) {
  return createApp({ sql, supabase, jobs: createJobsPort({ sql, enqueue }) })
}

function call(u: TestUser, method: string, path: string, body?: unknown, app = appWith()) {
  const headers: Record<string, string> = { authorization: `Bearer ${u.token}` }
  let payload: string | undefined
  if (body !== undefined) {
    headers['content-type'] = 'application/json'
    payload = typeof body === 'string' ? body : JSON.stringify(body)
  }
  return app.request(path, { method, headers, body: payload })
}

const jobRow = async (id: string) => (await adminSql`select * from public.job where id = ${id}`)[0]

beforeAll(async () => {
  sql = createSql(databaseUrl)
  supabase = client()
  a = await signUp('Company A')
  b = await signUp('Company B')
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('contas', () => {
  it('POST /v1/accounts → 201 e job com origin web', async () => {
    const res = await call(a, 'POST', '/v1/accounts', { handle: '@Fulano', kind: 'rival' })
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.account).toMatchObject({ handle: 'fulano', kind: 'rival', companyId: a.companyId, origin: 'web' })
    expect(await jobRow(body.jobId)).toMatchObject({
      company_id: a.companyId,
      kind: 'ingest_account',
      status: 'queued',
      account_id: body.account.id,
      origin: 'web',
      created_by: a.userId,
    })
    expect(sent).toContainEqual({
      queue: 'ingest_account',
      data: { accountId: body.account.id, companyId: a.companyId, jobId: body.jobId },
    })
  })

  it('handle inválido → 400 { error: invalid_handle }', async () => {
    const res = await call(a, 'POST', '/v1/accounts', { handle: 'ful ano', kind: 'rival' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_handle' })
  })

  it('corpo inválido → 400 { error: invalid_body }', async () => {
    for (const body of [{ handle: 'fulano', kind: 'reference' }, { kind: 'own' }, 'não é json']) {
      const res = await call(a, 'POST', '/v1/accounts', body)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'invalid_body' })
    }
  })

  it('conta repetida → 409 { error: account_exists }', async () => {
    expect((await call(a, 'POST', '/v1/accounts', { handle: 'repetida', kind: 'rival' })).status).toBe(201)
    const res = await call(a, 'POST', '/v1/accounts', { handle: 'Repetida', kind: 'rival' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'account_exists' })
  })

  it('POST /v1/accounts/:id/sync → 202; de outra company → 404', async () => {
    const { account } = await (await call(a, 'POST', '/v1/accounts', { handle: 'sincroniza', kind: 'rival' })).json()
    // Ainda não coletada: o sync manual vira ingestão completa.
    const first = await call(a, 'POST', `/v1/accounts/${account.id}/sync`)
    expect(first.status).toBe(202)
    expect(await jobRow((await first.json()).jobId)).toMatchObject({ kind: 'ingest_account', account_id: account.id })

    await adminSql`update public.account set last_synced_at = now() where id = ${account.id}`
    const res = await call(a, 'POST', `/v1/accounts/${account.id}/sync`)
    expect(res.status).toBe(202)
    const { jobId } = await res.json()
    expect(await jobRow(jobId)).toMatchObject({ kind: 'sync_account', account_id: account.id, origin: 'web' })

    const other = await call(b, 'POST', `/v1/accounts/${account.id}/sync`)
    expect(other.status).toBe(404)
    expect(await other.json()).toEqual({ error: 'not_found' })
  })

  it('DELETE /v1/accounts/:id → 204; de outra company → 404', async () => {
    const { account } = await (await call(a, 'POST', '/v1/accounts', { handle: 'apagar', kind: 'rival' })).json()
    const other = await call(b, 'DELETE', `/v1/accounts/${account.id}`)
    expect(other.status).toBe(404)
    expect(await other.json()).toEqual({ error: 'not_found' })

    const res = await call(a, 'DELETE', `/v1/accounts/${account.id}`)
    expect(res.status).toBe(204)
    expect(await adminSql`select id from public.account where id = ${account.id}`).toHaveLength(0)
  })

  it('fila fora do ar → 500 internal, a conta fica', async () => {
    const failing: Enqueue = async () => {
      throw new Error('fila fora do ar')
    }
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const res = await call(a, 'POST', '/v1/accounts', { handle: 'semfila', kind: 'rival' }, appWith(failing))
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ error: 'internal' })
    } finally {
      log.mockRestore()
    }
    const rows = await adminSql`select id from public.account where company_id = ${a.companyId} and handle = 'semfila'`
    expect(rows).toHaveLength(1)
  })
})

describe('posts', () => {
  it('POST /v1/posts/analyze → 202', async () => {
    const res = await call(a, 'POST', '/v1/posts/analyze', { url: 'instagram.com/reel/ABC123/?igsh=x' })
    expect(res.status).toBe(202)
    const { jobId } = await res.json()
    expect(await jobRow(jobId)).toMatchObject({ kind: 'analyze_url', origin: 'web', created_by: a.userId })
    expect(sent).toContainEqual({
      queue: 'analyze_url',
      data: {
        companyId: a.companyId,
        jobId,
        url: 'https://www.instagram.com/p/ABC123/',
        platform: 'instagram',
        origin: 'web',
        originDetail: null,
        createdBy: a.userId,
      },
    })
  })

  it('link inválido → 400 { error: invalid_url }', async () => {
    const res = await call(a, 'POST', '/v1/posts/analyze', { url: 'https://www.instagram.com/fulano/' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_url' })
  })
})

describe('reddit', () => {
  it('POST /v1/subreddits → 201; repetido → 409; DELETE → 204', async () => {
    const res = await call(a, 'POST', '/v1/subreddits', { name: '/r/Marketing' })
    expect(res.status).toBe(201)
    const row = await res.json()
    expect(row).toMatchObject({ name: 'marketing', companyId: a.companyId, origin: 'web', isActive: true })

    const dup = await call(a, 'POST', '/v1/subreddits', { name: 'marketing' })
    expect(dup.status).toBe(409)
    expect(await dup.json()).toEqual({ error: 'subreddit_exists' })

    const bad = await call(a, 'POST', '/v1/subreddits', { name: 'meu sub' })
    expect(bad.status).toBe(400)
    expect(await bad.json()).toEqual({ error: 'invalid_subreddit' })

    expect((await call(b, 'DELETE', `/v1/subreddits/${row.id}`)).status).toBe(404)
    expect((await call(a, 'DELETE', `/v1/subreddits/${row.id}`)).status).toBe(204)
  })

  it('POST /v1/accounts/:id/sync-profile → 202 { jobId }', async () => {
    const created = await (await call(a, 'POST', '/v1/accounts', { handle: 'perfilsync', kind: 'rival' })).json()
    const res = await call(a, 'POST', `/v1/accounts/${created.account.id}/sync-profile`)
    expect(res.status).toBe(202)
    const { jobId } = await res.json()
    expect(await jobRow(jobId)).toMatchObject({
      kind: 'sync_profile',
      company_id: a.companyId,
      account_id: created.account.id,
      origin: 'web',
    })
  })

  it('sync-profile de conta de outra company → 404', async () => {
    const created = await (await call(b, 'POST', '/v1/accounts', { handle: 'perfilalheio', kind: 'rival' })).json()
    const res = await call(a, 'POST', `/v1/accounts/${created.account.id}/sync-profile`)
    expect(res.status).toBe(404)
  })

  it('POST /v1/accounts/:id/ingest → 202, reaproveita a ingestão ativa e enfileira outra depois', async () => {
    const created = await (await call(a, 'POST', '/v1/accounts', { handle: 'recoleta', kind: 'rival' })).json()
    const again = await call(a, 'POST', `/v1/accounts/${created.account.id}/ingest`)
    expect(again.status).toBe(202)
    expect(await again.json()).toEqual({ jobId: created.jobId })

    await adminSql`update public.job set status = 'succeeded' where id = ${created.jobId}`
    const res = await call(a, 'POST', `/v1/accounts/${created.account.id}/ingest`)
    expect(res.status).toBe(202)
    const { jobId } = await res.json()
    expect(jobId).not.toBe(created.jobId)
    expect(await jobRow(jobId)).toMatchObject({
      kind: 'ingest_account',
      company_id: a.companyId,
      account_id: created.account.id,
      origin: 'web',
    })
  })

  it('ingest de conta de outra company → 404', async () => {
    const created = await (await call(b, 'POST', '/v1/accounts', { handle: 'recoletaalheia', kind: 'rival' })).json()
    const res = await call(a, 'POST', `/v1/accounts/${created.account.id}/ingest`)
    expect(res.status).toBe(404)
  })

  it('POST /v1/reddit/sync → 202', async () => {
    const res = await call(a, 'POST', '/v1/reddit/sync')
    expect(res.status).toBe(202)
    const { jobId } = await res.json()
    expect(await jobRow(jobId)).toMatchObject({ kind: 'sync_reddit', company_id: a.companyId, origin: 'web' })
  })
})

import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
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
  a = await signUp('Jobs A')
  b = await signUp('Jobs B')
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})


async function newJob(u: TestUser, status: string, kind = 'sync_account'): Promise<string> {
  const [r] = await adminSql<{ id: string }[]>`
    insert into public.job (company_id, kind, status, origin) values (${u.companyId}, ${kind}, ${status}::job_status, 'web')
    returning id`
  return r!.id
}

// I — coletas
describe('POST /v1/jobs/:id/cancel', () => {
  it('job running → 200 { id, status: canceled } e canceled_by de quem pediu', async () => {
    const id = await newJob(a, 'running')
    const res = await call(a, 'POST', `/v1/jobs/${id}/cancel`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ id, status: 'canceled' })
    expect(await jobRow(id)).toMatchObject({ status: 'canceled', canceled_by: a.userId })
  })

  it('job de outra company → 404', async () => {
    const id = await newJob(b, 'running')
    const res = await call(a, 'POST', `/v1/jobs/${id}/cancel`)
    expect(res.status).toBe(404)
    expect((await jobRow(id))!.status).toBe('running')
  })

  it('job já terminado → 409 not_cancelable', async () => {
    const id = await newJob(a, 'succeeded')
    const res = await call(a, 'POST', `/v1/jobs/${id}/cancel`)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('not_cancelable')
  })
})

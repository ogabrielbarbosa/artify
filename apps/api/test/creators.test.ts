import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { createJobsPort, type Enqueue } from '@repo/jobs'
import { createApp } from '../src/app.js'

const SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:55321'
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'

type TestUser = { userId: string; companyId: string; token: string }

let sql: Sql
let supabase: SupabaseClient
let a: TestUser
let b: TestUser
const created: string[] = []

const recording: Enqueue = async () => {}
const client = () => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } })

async function signUp(companyName: string): Promise<TestUser> {
  const { data, error } = await client().auth.signUp({
    email: `api-${randomUUID()}@teste.dev`,
    password: `senha-${randomUUID()}`,
    options: { data: { company_name: companyName } },
  })
  if (error) throw error
  if (!data.user || !data.session) throw new Error('signUp sem sessão')
  created.push(data.user.id)
  const [row] = await adminSql<{ company_id: string }[]>`
    select company_id from public.company_user where profile_id = ${data.user.id} and role = 'owner'`
  return { userId: data.user.id, companyId: row!.company_id, token: data.session.access_token }
}

function call(u: TestUser, method: string, path: string, body?: unknown) {
  const app = createApp({ sql, supabase, jobs: createJobsPort({ sql, enqueue: recording }) })
  const headers: Record<string, string> = { authorization: `Bearer ${u.token}` }
  if (body !== undefined) headers['content-type'] = 'application/json'
  return app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
}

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

describe('pessoas', () => {
  it('POST /v1/creators → 201', async () => {
    const res = await call(a, 'POST', '/v1/creators', { displayName: 'Fulana', kind: 'rival', notes: 'x' })
    expect(res.status).toBe(201)
    expect(await res.json()).toMatchObject({ displayName: 'Fulana', kind: 'rival', companyId: a.companyId, origin: 'web' })
  })

  it('corpo inválido → 400 invalid_body', async () => {
    const res = await call(a, 'POST', '/v1/creators', { kind: 'rival' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_body' })
  })

  it('PATCH renomeia; de outra company → 404', async () => {
    const { id } = await (await call(a, 'POST', '/v1/creators', { displayName: 'Antes', kind: 'rival' })).json()
    const res = await call(a, 'PATCH', `/v1/creators/${id}`, { displayName: 'Depois' })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ id, displayName: 'Depois' })
    expect((await call(b, 'PATCH', `/v1/creators/${id}`, { displayName: 'X' })).status).toBe(404)
  })

  it('DELETE de outra company → 404; da própria → 204', async () => {
    const { id } = await (await call(a, 'POST', '/v1/creators', { displayName: 'Some', kind: 'rival' })).json()
    expect((await call(b, 'DELETE', `/v1/creators/${id}`)).status).toBe(404)
    expect((await call(a, 'DELETE', `/v1/creators/${id}`)).status).toBe(204)
  })

  it('segunda conta own na rede → 409 own_exists', async () => {
    expect((await call(a, 'POST', '/v1/accounts', { input: 'minha', kind: 'own' })).status).toBe(201)
    const res = await call(a, 'POST', '/v1/accounts', { handle: 'outra', kind: 'own' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'own_exists', detail: expect.stringMatching(/já existe uma conta própria no Instagram/) })
  })

  it('POST /v1/accounts/:id/creator move a conta', async () => {
    const dest = await (await call(a, 'POST', '/v1/creators', { displayName: 'Destino', kind: 'rival' })).json()
    const { account } = await (await call(a, 'POST', '/v1/accounts', { input: 'movida', kind: 'rival' })).json()
    const res = await call(a, 'POST', `/v1/accounts/${account.id}/creator`, { creatorId: dest.id })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ id: account.id, creatorId: dest.id })
  })
})

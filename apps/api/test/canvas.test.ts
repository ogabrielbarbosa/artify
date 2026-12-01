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

beforeAll(async () => {
  sql = createSql(databaseUrl)
  supabase = client()
  a = await signUp('Canva A')
  b = await signUp('Canva B')
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function card(u: TestUser) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, status, origin)
    values (${u.companyId}, 'Canva', 'instagram', 'carousel', 'script', 'web') returning id`
  return r!.id
}

describe('Canva na api', () => {
  it('sem JWT → 401', async () => {
    const res = await appWith().request(`/v1/pipeline/${randomUUID()}/canvas`)
    expect(res.status).toBe(401)
  })

  it('cria, aplica operações e lê; origem do app de desktop', async () => {
    const id = await card(a)
    const app = appWith()
    const created = await app.request(`/v1/pipeline/${id}/canvas`, {
      method: 'POST',
      headers: { authorization: `Bearer ${a.token}`, 'content-type': 'application/json', 'x-client': 'desktop' },
      body: JSON.stringify({ style: 'twitter', ratio: '4:5' }),
    })
    expect(created.status).toBe(201)
    const { doc } = await created.json()
    const patched = await call(a, 'PATCH', `/v1/pipeline/${id}/canvas`, { ops: [{ op: 'page.add', layout: 'content' }], baseRev: doc.rev }, app)
    expect(patched.status).toBe(200)
    const got = await (await call(a, 'GET', `/v1/pipeline/${id}/canvas`, undefined, app)).json()
    expect(got.doc.rev).toBe(1)
    expect(got.doc.pages).toHaveLength(2)
    expect(got.export).toBe('none')
    const [act] = await adminSql`select origin_detail from card_activity where card_id = ${id} order by id limit 1`
    expect(act!.origin_detail).toBe('desktop')
  })

  it('operação inválida → 400 invalid_canvas; outra company → 404', async () => {
    const id = await card(a)
    await call(a, 'POST', `/v1/pipeline/${id}/canvas`, {})
    const bad = await call(a, 'PATCH', `/v1/pipeline/${id}/canvas`, { ops: [{ op: 'doc.set', ratio: '9:16' }] })
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toBe('invalid_canvas')
    expect((await call(b, 'GET', `/v1/pipeline/${id}/canvas`)).status).toBe(404)
  })

  it('estilos: lista, salva, apaga; exportação velha → 409; enable liga a company', async () => {
    const id = await card(a)
    await call(a, 'POST', `/v1/pipeline/${id}/canvas`, {})
    const saved = await call(a, 'POST', '/v1/canvas-styles', { name: 'Meu', fromCardId: id })
    expect(saved.status).toBe(201)
    const st = await saved.json()
    const list = await (await call(a, 'GET', '/v1/canvas-styles')).json()
    expect(list.styles.map((s: { id: string }) => s.id)).toContain(st.id)
    expect((await call(a, 'DELETE', `/v1/canvas-styles/${st.id}`)).status).toBe(204)
    expect((await call(a, 'POST', `/v1/pipeline/${id}/canvas/export/start`)).status).toBe(204)
    const stale = await call(a, 'POST', `/v1/pipeline/${id}/canvas/export`, { hash: 'x', count: 1 })
    expect(stale.status).toBe(409)
    expect((await call(a, 'POST', '/v1/canvas/enable')).status).toBe(204)
    const [co] = await adminSql`select canvas_enabled from company where id = ${a.companyId}`
    expect(co!.canvas_enabled).toBe(true)
  })
})

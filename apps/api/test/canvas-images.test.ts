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

function appWith(enqueue: Enqueue = recording, imageGeneration = true) {
  return createApp({ sql, supabase, jobs: createJobsPort({ sql, enqueue }), ...(imageGeneration ? { imageGeneration } : {}) })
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

describe('POST /pipeline/:id/canvas/images', () => {
  it('sem JWT → 401', async () => {
    const res = await appWith().request(`/v1/pipeline/${randomUUID()}/canvas/images`, { method: 'POST' })
    expect(res.status).toBe(401)
  })

  it('202 com jobId/elementId/target e enfileira canvas_image', async () => {
    const id = await card(a)
    await call(a, 'POST', `/v1/pipeline/${id}/canvas`, { style: 'impacto' })
    const { doc } = await (await call(a, 'GET', `/v1/pipeline/${id}/canvas`)).json()
    sent.length = 0
    const res = await call(a, 'POST', `/v1/pipeline/${id}/canvas/images`, {
      pageId: doc.pages[0].id,
      source: { url: 'https://example.com/a.png' },
      cutout: true,
    })
    expect(res.status).toBe(202)
    const r = await res.json()
    expect(r.jobId).toBeTruthy()
    expect(r.target).toBe('element')
    expect(r.elementId).toBeTruthy()
    const job = sent.find((s) => s.queue === 'canvas_image')
    expect(job?.data).toMatchObject({ cardId: id, pageId: doc.pages[0].id, mode: 'url', url: 'https://example.com/a.png', pending: expect.any(String) })
  })

  it('prompt sem GEMINI_MODEL_IMAGE → 503 not_configured; corpo ruim → 400; outra company → 404', async () => {
    const id = await card(a)
    await call(a, 'POST', `/v1/pipeline/${id}/canvas`, { style: 'impacto' })
    const { doc } = await (await call(a, 'GET', `/v1/pipeline/${id}/canvas`)).json()
    const off = await call(a, 'POST', `/v1/pipeline/${id}/canvas/images`, { pageId: doc.pages[0].id, source: { prompt: 'uma lâmpada' } }, appWith(recording, false))
    expect(off.status).toBe(503)
    expect((await off.json()).error).toBe('not_configured')
    expect((await call(a, 'POST', `/v1/pipeline/${id}/canvas/images`, { pageId: doc.pages[0].id })).status).toBe(400)
    const other = await call(b, 'POST', `/v1/pipeline/${id}/canvas/images`, { pageId: doc.pages[0].id, source: { url: 'https://example.com/a.png' } })
    expect(other.status).toBe(404)
  })
})

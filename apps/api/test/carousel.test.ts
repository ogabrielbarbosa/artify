import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { createJobsPort, type Enqueue, type QueueName } from '@repo/jobs'
import { createApp } from '../src/app.js'
import { createPreviewLimiter } from '../src/preview-rate.js'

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
  a = await signUp('Carrossel A')
  b = await signUp('Carrossel B')
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function card(u: TestUser, content: unknown = { slides: [{ title: 'Capa', body: 'x' }], cta: null, caption: null }) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, status, origin)
    values (${u.companyId}, 'C', 'instagram', 'carousel', ${adminSql.json(content as never)}, 'script', 'web') returning id`
  return r!.id
}

describe('carrossel', () => {
  it('POST /v1/pipeline/:id/render → 202 com o job; erros traduzidos', async () => {
    const c = await card(a)
    const res = await call(a, 'POST', `/v1/pipeline/${c}/render`, { template: 'tweet' })
    expect(res.status).toBe(202)
    const body = await res.json()
    expect(body).toMatchObject({ slideCount: 1, template: 'tweet' })
    const [job] = await adminSql`select kind, card_id from job where id = ${body.jobId}`
    expect(job).toMatchObject({ kind: 'render_carousel', card_id: c })
    expect(sent.at(-1)).toMatchObject({ queue: 'render_carousel', data: { cardId: c, template: 'tweet' } })
    expect((await call(b, 'POST', `/v1/pipeline/${c}/render`, {})).status).toBe(404)
    expect((await call(a, 'POST', `/v1/pipeline/${await card(a, { slides: [] })}/render`)).status).toBe(400)
    // H: template é nome/id; inexistente é not_found (com as opções).
    expect((await call(a, 'POST', `/v1/pipeline/${c}/render`, { template: 'x' })).status).toBe(404)
  })

  it('PATCH /v1/carousel-style', async () => {
    const res = await call(a, 'PATCH', '/v1/carousel-style', { background: 'grafite' })
    expect(res.status).toBe(200)
    expect((await res.json()).style).toMatchObject({ background: 'grafite', accent: 'azul' })
    expect((await call(a, 'PATCH', '/v1/carousel-style', { accent: 'dourado' })).status).toBe(400)
  })

  it('GET /v1/carousel-style/preview devolve JPEG com cache privado', async () => {
    const res = await call(a, 'GET', '/v1/carousel-style/preview?template=classico&background=creme&accent=roxo&font=lora')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(res.headers.get('cache-control')).toBe('private, max-age=300')
    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xff, 0xd8, 0xff])
    expect((await call(a, 'GET', '/v1/carousel-style/preview?background=azul')).status).toBe(400)
  }, 30_000)

  it('limiter: 30 por minuto por usuário', () => {
    let t = 0
    const allow = createPreviewLimiter(30, () => t)
    for (let i = 0; i < 30; i++) expect(allow('u1')).toBe(true)
    expect(allow('u1')).toBe(false)
    expect(allow('u2')).toBe(true)
    t = 60_001
    expect(allow('u1')).toBe(true)
  })
})

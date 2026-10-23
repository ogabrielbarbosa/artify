import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, creatorFor, databaseUrl, deleteTestUsers } from '@repo/db/testing'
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
  a = await signUp('Audiência A')
  b = await signUp('Audiência B')
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function question(u: TestUser) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into audience_question (company_id, platform, text, kind, first_seen, last_seen)
    values (${u.companyId}, 'instagram', 'Como conecta no WhatsApp?', 'question', now(), now()) returning id`
  return r!.id
}

describe('perguntas do público', () => {
  it('PATCH /v1/audience-questions/:id muda o status; erros traduzidos', async () => {
    const q = await question(a)
    const res = await call(a, 'PATCH', `/v1/audience-questions/${q}`, { status: 'dismissed' })
    expect(res.status).toBe(200)
    expect((await res.json()).question).toMatchObject({ id: q, status: 'dismissed' })
    expect((await call(a, 'PATCH', `/v1/audience-questions/${q}`, { status: 'x' })).status).toBe(400)
    const [card] = await adminSql<{ id: string }[]>`
      insert into pipeline_card (company_id, title, platform, format, status, origin)
      values (${a.companyId}, 'c', 'instagram', 'reel', 'idea', 'web') returning id`
    expect((await call(a, 'PATCH', `/v1/audience-questions/${q}`, { status: 'open', cardId: card!.id })).status).toBe(400)
    expect((await call(b, 'PATCH', `/v1/audience-questions/${q}`, { status: 'open' })).status).toBe(404)
  })

  it('POST /v1/audience-questions/collect: 409 sem conexão; 202 com conexão e escopo', async () => {
    expect((await call(a, 'POST', '/v1/audience-questions/collect')).status).toBe(409)
    const [acc] = await adminSql<{ id: string }[]>`
      insert into account (company_id, kind, platform, handle, origin, creator_id)
      values (${a.companyId}, 'own', 'instagram', ${`aud${Date.now()}`}, 'web', ${await creatorFor(a.companyId, 'own')}) returning id`
    await adminSql`
      insert into platform_connection (company_id, platform, account_id, external_user_id, scopes, token_ciphertext,
        token_key_id, expires_at, origin)
      values (${a.companyId}, 'instagram', ${acc!.id}, ${`ext-${randomUUID()}`}, '{instagram_business_manage_comments}',
        'v1.k.iv.ct.tag', 'k', now() + interval '30 days', 'web')`
    const res = await call(a, 'POST', '/v1/audience-questions/collect')
    expect(res.status).toBe(202)
    const { jobId } = await res.json()
    const [job] = await adminSql`select kind, account_id, origin from job where id = ${jobId}`
    expect(job).toMatchObject({ kind: 'collect_comments', account_id: acc!.id, origin: 'web' })
    expect(sent.at(-1)).toMatchObject({ queue: 'collect_comments', data: { jobId, accountId: acc!.id } })
    // Clique duplo: o mesmo job.
    const again = await (await call(a, 'POST', '/v1/audience-questions/collect')).json()
    expect(again.jobId).toBe(jobId)
  })
})

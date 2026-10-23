import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { createJobsPort, type Enqueue } from '@repo/jobs'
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

// Só o "Gerar de novo" do guia de voz enfileira; o resto daqui não.
const sent: { queue: string; data: any }[] = []
const noQueue: Enqueue = async (queue, data) => {
  if (queue !== 'voice_guide') throw new Error('workspace não enfileira')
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

let app: ReturnType<typeof createApp>

function call(u: TestUser, method: string, path: string, body?: unknown) {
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
  app = createApp({ sql, supabase, jobs: createJobsPort({ sql, enqueue: noQueue }) })
  a = await signUp('Company A')
  b = await signUp('Company B')
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('PATCH /v1/company', () => {
  it('200 { company } com name e niche gravados', async () => {
    const res = await call(a, 'PATCH', '/v1/company', { name: 'Estúdio Novo', niche: 'IA' })
    expect(res.status).toBe(200)
    expect((await res.json()).company).toMatchObject({ id: a.companyId, name: 'Estúdio Novo', niche: 'IA' })

    const cleared = await call(a, 'PATCH', '/v1/company', { niche: null })
    expect((await cleared.json()).company).toMatchObject({ name: 'Estúdio Novo', niche: null })
  })

  it('name vazio ou corpo inválido → 400 invalid_body', async () => {
    for (const body of [{ name: '  ' }, { name: 3 }, '{', {}]) {
      const res = await call(a, 'PATCH', '/v1/company', body)
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ error: 'invalid_body' })
    }
  })
})

describe('PATCH /v1/profile', () => {
  it('200 { profile } com o nome novo; sem name → 400', async () => {
    const res = await call(a, 'PATCH', '/v1/profile', { name: 'Gabriel' })
    expect(res.status).toBe(200)
    expect((await res.json()).profile).toMatchObject({ id: a.userId, name: 'Gabriel' })

    const bad = await call(a, 'PATCH', '/v1/profile', {})
    expect(bad.status).toBe(400)
  })
})

describe('PATCH /v1/business-profile', () => {
  it('200 { business_profile } com o campo gravado', async () => {
    const res = await call(a, 'PATCH', '/v1/business-profile', { what_you_do: 'X' })
    expect(res.status).toBe(200)
    expect((await res.json()).business_profile.what_you_do).toBe('X')
  })

  it('patch inválido → 400 invalid_body', async () => {
    const res = await call(a, 'PATCH', '/v1/business-profile', { tones: 'Direto' })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'invalid_body' })
  })
})

describe('guia de voz (B)', () => {
  it('PATCH com voice_guide grava como manual; acima de 4000 → 400', async () => {
    const res = await call(a, 'PATCH', '/v1/business-profile', { voice_guide: 'Fala direto.' })
    expect(res.status).toBe(200)
    expect((await res.json()).business_profile).toMatchObject({ voice_guide: 'Fala direto.', voice_guide_source: 'manual' })
    const big = await call(a, 'PATCH', '/v1/business-profile', { voice_guide: 'x'.repeat(4001) })
    expect(big.status).toBe(400)
    expect(await big.json()).toMatchObject({ error: 'invalid_body' })
  })

  it('POST /v1/business-profile/voice-guide → 202 { job_id }, job voice_guide com origem web', async () => {
    const res = await call(a, 'POST', '/v1/business-profile/voice-guide')
    expect(res.status).toBe(202)
    const { job_id } = await res.json()
    const [job] = await adminSql`select company_id, kind, origin, status from public.job where id = ${job_id}`
    expect(job).toMatchObject({ company_id: a.companyId, kind: 'voice_guide', origin: 'web', status: 'queued' })
    expect(sent.at(-1)).toEqual({ queue: 'voice_guide', data: { companyId: a.companyId, jobId: job_id, force: true } })
    const [bp] = await adminSql`select voice_guide_source from business_profile where company_id = ${a.companyId}`
    expect(bp!.voice_guide_source).toBe('auto')
  })
})


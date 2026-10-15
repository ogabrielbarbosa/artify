import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers, makePlatformAdmin } from '@repo/db/testing'
import { createApp } from '../src/app.js'

const SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:55321'
// Chave anon da stack local (`supabase status -o env`); é pública e igual em toda instalação.
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'

type TestUser = { userId: string; companyId: string; token: string }

let sql: Sql
let supabase: SupabaseClient
let app: ReturnType<typeof createApp>
let a: TestUser
let b: TestUser
let admin: TestUser
const created: string[] = []

function client(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } })
}

/** Cadastro real pelo GoTrue: o trigger em auth.users cria profile, company e owner. */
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

function get(path: string, headers: Record<string, string> = {}) {
  return app.request(path, { headers })
}

const bearer = (u: TestUser) => ({ authorization: `Bearer ${u.token}` })

beforeAll(async () => {
  sql = createSql(databaseUrl)
  supabase = client()
  app = createApp({ sql, supabase })
  a = await signUp('Estúdio Teste')
  b = await signUp('Outra Company')
  admin = await signUp('Company do Admin')
  await makePlatformAdmin(admin.userId)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('apps/api', () => {
  it('GET /v1/health sem token → 200', async () => {
    const res = await get('/v1/health')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })

  it('GET /v1/me sem token → 401 json', async () => {
    const res = await get('/v1/me')
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'unauthorized' })
  })

  it('GET /v1/me com token lixo → 401', async () => {
    const res = await get('/v1/me', { authorization: 'Bearer abc.def.ghi' })
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'unauthorized' })
  })

  it('GET /v1/me com token válido → company do cadastro', async () => {
    const res = await get('/v1/me', bearer(a))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.user).toMatchObject({ id: a.userId, isPlatformAdmin: false })
    expect(body.user.email).toMatch(/^api-.*@teste\.dev$/)
    expect(body.company).toEqual({ id: a.companyId, name: 'Estúdio Teste', niche: null })
    expect(body.actingAsAdmin).toBe(false)
    expect(body.companies).toEqual([{ id: a.companyId, name: 'Estúdio Teste', role: 'owner' }])
  })

  it('x-company-id de outra company → 403', async () => {
    const res = await get('/v1/me', { ...bearer(a), 'x-company-id': b.companyId })
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'forbidden' })
  })

  it('superadmin com x-company-id alheio → 200 e actingAsAdmin true', async () => {
    const res = await get('/v1/me', { ...bearer(admin), 'x-company-id': b.companyId })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.user).toMatchObject({ id: admin.userId, isPlatformAdmin: true })
    expect(body.company).toEqual({ id: b.companyId, name: 'Outra Company', niche: null })
    expect(body.actingAsAdmin).toBe(true)
    // Só as companies de que é membro, mesmo enxergando todas pela RLS.
    expect(body.companies).toEqual([{ id: admin.companyId, name: 'Company do Admin', role: 'owner' }])

    const logs = await adminSql`
      select action from public.admin_access_log
      where admin_profile_id = ${admin.userId} and company_id = ${b.companyId}
    `
    expect(logs.map((l) => l.action)).toEqual(['GET /v1/me'])
  })
})

import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { createJobsPort } from '@repo/jobs'
import { createApp, type MagicLinkPort } from '../src/app.js'

const SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:55321'
// Chave anon da stack local (`supabase status -o env`); é pública e igual em toda instalação.
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'

type TestUser = { userId: string; companyId: string; token: string; email: string }

let sql: Sql
let supabase: SupabaseClient
let a: TestUser
const created: string[] = []

function client(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } })
}

async function signUp(companyName: string): Promise<TestUser> {
  const email = `api-${randomUUID()}@teste.dev`
  const { data, error } = await client().auth.signUp({
    email,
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
  return { userId: data.user.id, companyId: row.company_id, token: data.session.access_token, email }
}

function appWith(magicLink?: MagicLinkPort) {
  return createApp({ sql, supabase, jobs: createJobsPort({ sql, enqueue: async () => {} }), ...(magicLink ? { magicLink } : {}) })
}

const link = (app: ReturnType<typeof appWith>, token?: string) =>
  app.request('/v1/extension/link', { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {} })

beforeAll(async () => {
  sql = createSql(databaseUrl)
  supabase = client()
  a = await signUp('Company da Extensão')
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('POST /v1/extension/link', () => {
  it('devolve o tokenHash do link, o e-mail do usuário do JWT e a company do contexto', async () => {
    const asked: string[] = []
    const res = await link(
      appWith(async (email) => {
        asked.push(email)
        return { tokenHash: 'hash-123' }
      }),
      a.token,
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ tokenHash: 'hash-123', email: a.email, companyId: a.companyId })
    expect(asked).toEqual([a.email])
  })

  it('sem o port (sem service role) → 503 not_configured', async () => {
    const res = await link(appWith(), a.token)
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'not_configured' })
  })

  it('o Auth recusou → 502 link_failed', async () => {
    const res = await link(
      appWith(async () => {
        throw new Error('auth fora')
      }),
      a.token,
    )
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'link_failed' })
  })

  it('sem JWT → 401', async () => {
    const res = await link(appWith(async () => ({ tokenHash: 'x' })))
    expect(res.status).toBe(401)
  })
})

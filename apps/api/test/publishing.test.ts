import { randomBytes, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, creatorFor, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { configureConnectionKeys, createJobsPort } from '@repo/jobs'
import { createApp } from '../src/app.js'

const SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:55321'
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'

let sql: Sql
let app: ReturnType<typeof createApp>
let u: { userId: string; companyId: string; token: string }
const created: string[] = []
const sent: string[] = []
const client = () => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } })

function call(method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { authorization: `Bearer ${u.token}` }
  if (body !== undefined) headers['content-type'] = 'application/json'
  return app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
}

beforeAll(async () => {
  configureConnectionKeys({ current: randomBytes(32).toString('base64') })
  sql = createSql(databaseUrl)
  app = createApp({ sql, supabase: client(), jobs: createJobsPort({ sql, enqueue: async (q) => void sent.push(q) }) })
  const { data, error } = await client().auth.signUp({
    email: `api-pub-${randomUUID()}@teste.dev`,
    password: `senha-${randomUUID()}`,
    options: { data: { company_name: 'Publicação' } },
  })
  if (error) throw error
  created.push(data.user!.id)
  const [row] = await adminSql<{ company_id: string }[]>`
    select company_id from company_user where profile_id = ${data.user!.id} and role = 'owner'`
  u = { userId: data.user!.id, companyId: row!.company_id, token: data.session!.access_token }
})
afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function textCard(connected: boolean) {
  const res = await call('POST', '/v1/pipeline', { title: 'Post', platform: 'linkedin', format: 'text', content: { hook: 'Gancho' } })
  const id = (await res.json()).card.id as string
  if (connected) {
    const [acc] = await adminSql<{ id: string }[]>`
      select id from account where company_id = ${u.companyId} and platform = 'linkedin' and kind = 'own'`
    let accountId = acc?.id
    if (!accountId) {
      const [a] = await adminSql<{ id: string }[]>`
        insert into account (company_id, creator_id, kind, platform, handle, origin)
        values (${u.companyId}, ${await creatorFor(u.companyId, 'own')}, 'own', 'linkedin', 'gabriel-li', 'web') returning id`
      accountId = a!.id
      await adminSql`
        insert into platform_connection (company_id, platform, account_id, external_user_id, scopes, token_ciphertext,
          expires_at, origin)
        values (${u.companyId}, 'linkedin', ${accountId}, 'sub', ${['w_member_social']}, 'v1.x', now() + interval '50 days', 'web')`
    }
  }
  return id
}

describe('rotas de publicação', () => {
  it('sem conexão → 409 not_connected', async () => {
    const id = await textCard(false)
    const res = await call('POST', `/v1/pipeline/${id}/publish`)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('not_connected')
  })

  it('publica (202), agenda e cancela', async () => {
    const id = await textCard(true)
    const pub = await call('POST', `/v1/pipeline/${id}/publish`)
    expect(pub.status).toBe(202)
    const body = await pub.json()
    expect(body.card.publishStatus).toBe('publishing')
    expect(body.jobId).toEqual(expect.any(String))
    expect(sent).toContain('publish_card')

    const other = await textCard(true)
    const at = new Date(Date.now() + 3_600_000).toISOString()
    const sch = await call('POST', `/v1/pipeline/${other}/schedule`, { plannedFor: at })
    expect(sch.status).toBe(200)
    expect((await sch.json()).card.publishStatus).toBe('scheduled')
    const del = await call('DELETE', `/v1/pipeline/${other}/schedule`)
    expect((await del.json()).card.publishStatus).toBe('none')
  })

  it('não publicável → 400 com detail', async () => {
    const res = await call('POST', '/v1/pipeline', { title: 'Vazio', platform: 'linkedin', format: 'text', content: {} })
    const id = (await res.json()).card.id
    await textCard(true)
    const pub = await call('POST', `/v1/pipeline/${id}/publish`, {})
    expect(pub.status).toBe(400)
    expect(await pub.json()).toEqual({ error: 'not_publishable', detail: 'o post de texto precisa de texto' })
  })
})

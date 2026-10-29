import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { KnowledgeFilesPort } from '@repo/core'
import { createSql, type Sql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { createJobsPort } from '@repo/jobs'
import { createApp } from '../src/app.js'

const SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:55321'
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'

type TestUser = { userId: string; companyId: string; token: string }
let sql: Sql
let app: ReturnType<typeof createApp>
let bare: ReturnType<typeof createApp>
let u: TestUser
let other: TestUser
const created: string[] = []
const sent: { queue: string; data: unknown }[] = []
const objects = new Map<string, { bytes: number; mime: string }>()

const client = () => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } })
const knowledgeFiles: KnowledgeFilesPort = {
  createUploadUrl: async (path) => ({ url: `https://s/upload/${path}?token=t`, token: 't', expiresAt: new Date() }),
  createDownloadUrl: async (path, ttl) => `https://s/sign/${path}?ttl=${ttl}`,
  stat: async (path) => objects.get(path) ?? null,
  remove: async (paths) => void paths.forEach((p) => objects.delete(p)),
}

function call(a: ReturnType<typeof createApp>, who: TestUser, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { authorization: `Bearer ${who.token}` }
  if (body !== undefined) headers['content-type'] = 'application/json'
  return a.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
}

async function signUp(name: string): Promise<TestUser> {
  const { data, error } = await client().auth.signUp({
    email: `api-knowledge-${randomUUID()}@teste.dev`,
    password: `senha-${randomUUID()}`,
    options: { data: { company_name: name } },
  })
  if (error) throw error
  created.push(data.user!.id)
  const [row] = await adminSql<{ company_id: string }[]>`
    select company_id from company_user where profile_id = ${data.user!.id} and role = 'owner'`
  return { userId: data.user!.id, companyId: row!.company_id, token: data.session!.access_token }
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  const jobs = createJobsPort({ sql, enqueue: async (queue, data) => void sent.push({ queue, data }) })
  app = createApp({ sql, supabase: client(), jobs, knowledgeFiles })
  bare = createApp({ sql, supabase: client(), jobs })
  u = await signUp('Base')
  other = await signUp('Outra')
})
afterAll(async () => {
  await adminSql`delete from knowledge_file_trash where path like ${`${u.companyId}/%`}`
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('rotas da base de conhecimento', () => {
  it('cola um link: 201 com o item e o job na fila', async () => {
    const res = await call(app, u, 'POST', '/v1/knowledge', { url: 'https://scielo.br/artigo' })
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.item).toMatchObject({ status: 'processing', url: 'https://scielo.br/artigo', input: 'url' })
    expect(sent.at(-1)).toMatchObject({ queue: 'collect_knowledge', data: { itemId: body.item.id, jobId: body.jobId } })
  })

  it('corpo inválido e link inválido', async () => {
    expect((await call(app, u, 'POST', '/v1/knowledge', {})).status).toBe(400)
    const bad = await call(app, u, 'POST', '/v1/knowledge', { url: 'ftp://x' })
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toBe('invalid_url')
  })

  it('envia PDF: upload, complete, abrir e apagar', async () => {
    const up = await call(app, u, 'POST', '/v1/knowledge/upload', { filename: 'artigo.pdf', bytes: 1000 })
    expect(up.status).toBe(201)
    const { item, uploadUrl } = await up.json()
    expect(uploadUrl).toContain(`${u.companyId}/${item.id}.pdf`)
    objects.set(`${u.companyId}/${item.id}.pdf`, { bytes: 1000, mime: 'application/pdf' })
    const done = await call(app, u, 'POST', `/v1/knowledge/${item.id}/complete`)
    expect(done.status).toBe(200)
    expect((await done.json()).jobId).toBeTruthy()

    const file = await call(app, u, 'GET', `/v1/knowledge/${item.id}/file`)
    expect(file.status).toBe(200)
    expect((await file.json()).url).toContain('ttl=600')

    expect((await call(app, other, 'DELETE', `/v1/knowledge/${item.id}`)).status).toBe(404)
    expect((await call(app, u, 'DELETE', `/v1/knowledge/${item.id}`)).status).toBe(204)
  })

  it('sem Storage, enviar PDF dá 503', async () => {
    const res = await call(bare, u, 'POST', '/v1/knowledge/upload', { filename: 'a.pdf', bytes: 10 })
    expect(res.status).toBe(503)
    expect((await res.json()).error).toBe('not_configured')
  })
})

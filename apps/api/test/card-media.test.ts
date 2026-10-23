import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CardMediaPort } from '@repo/core'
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
const created: string[] = []
const objects = new Map<string, { bytes: number; mime: string }>()

const client = () => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } })
const media: CardMediaPort = {
  createUploadUrl: async (path) => ({ url: `https://s/${path}?token=t`, token: 't', expiresAt: new Date() }),
  stat: async (path) => objects.get(path) ?? null,
  remove: async () => {},
}

function call(a: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { authorization: `Bearer ${u.token}` }
  if (body !== undefined) headers['content-type'] = 'application/json'
  return a.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  const jobs = createJobsPort({ sql, enqueue: async () => {} })
  app = createApp({ sql, supabase: client(), jobs, media })
  bare = createApp({ sql, supabase: client(), jobs })
  const { data, error } = await client().auth.signUp({
    email: `api-media-${randomUUID()}@teste.dev`,
    password: `senha-${randomUUID()}`,
    options: { data: { company_name: 'Mídia' } },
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

async function card(format = 'carousel') {
  const res = await call(app, 'POST', '/v1/pipeline', { title: 'C', platform: 'instagram', format })
  return (await res.json()).card.id as string
}
const jpg = { kind: 'image', mime: 'image/jpeg', bytes: 1000, width: 1080, height: 1350 }

describe('rotas de mídia', () => {
  it('cria, completa, reordena e apaga', async () => {
    const id = await card()
    const a = await call(app, 'POST', `/v1/pipeline/${id}/media`, jpg)
    expect(a.status).toBe(201)
    const one = await a.json()
    expect(one.media).toMatchObject({ status: 'pending', kind: 'image' })
    expect(one.upload.path).toBe(`${u.companyId}/${id}/${one.media.id}.jpg`)
    objects.set(one.upload.path, { bytes: 1000, mime: 'image/jpeg' })
    const done = await call(app, 'POST', `/v1/pipeline/${id}/media/${one.media.id}/complete`)
    expect(done.status).toBe(200)
    expect((await done.json()).media.status).toBe('ready')

    const two = await (await call(app, 'POST', `/v1/pipeline/${id}/media`, jpg)).json()
    const order = await call(app, 'PATCH', `/v1/pipeline/${id}/media/order`, { mediaIds: [two.media.id, one.media.id] })
    expect(order.status).toBe(200)
    expect((await order.json()).media.map((m: { id: string }) => m.id)).toEqual([two.media.id, one.media.id])
    expect((await call(app, 'DELETE', `/v1/pipeline/${id}/media/${two.media.id}`)).status).toBe(204)
  })

  it('corpo inválido 400, regra quebrada 400 com detail, sem port 503', async () => {
    const id = await card()
    expect((await call(app, 'POST', `/v1/pipeline/${id}/media`, { kind: 'x' })).status).toBe(400)
    const png = await call(app, 'POST', `/v1/pipeline/${id}/media`, { ...jpg, mime: 'image/png' })
    expect(png.status).toBe(400)
    expect(await png.json()).toEqual({ error: 'invalid_body', detail: 'no Instagram a imagem tem de ser JPEG' })
    expect((await call(bare, 'POST', `/v1/pipeline/${id}/media`, jpg)).status).toBe(503)
  })
})

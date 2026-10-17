import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AiPort } from '@repo/core'
import { createSql, type Sql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers, creatorFor } from '@repo/db/testing'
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
const sent: { queue: string; data: any }[] = []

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

function appWith(ai?: AiPort) {
  return createApp({ sql, supabase, jobs: createJobsPort({ sql, enqueue: recording }), ...(ai ? { ai } : {}) })
}

function call(app: ReturnType<typeof createApp>, u: TestUser, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { authorization: `Bearer ${u.token}` }
  let payload: string | undefined
  if (body !== undefined) {
    headers['content-type'] = 'application/json'
    payload = typeof body === 'string' ? body : JSON.stringify(body)
  }
  return app.request(path, { method, headers, body: payload })
}

async function insertPost(u: TestUser, embedding?: number[]): Promise<string> {
  const [acc] = await adminSql<{ id: string }[]>`
    insert into public.account (company_id, creator_id, kind, handle, origin)
    values (${u.companyId}, ${await creatorFor(u.companyId, 'own')}, 'own', ${`own-${randomUUID().slice(0, 8)}`}, 'web')
    on conflict do nothing
    returning id
  `
  const accountId =
    acc?.id ??
    (await adminSql<{ id: string }[]>`select id from public.account where company_id = ${u.companyId} and kind = 'own'`)[0]!
      .id
  const [post] = await adminSql<{ id: string }[]>`
    insert into public.post (company_id, account_id, external_id, format, url, analysis_status)
    values (${u.companyId}, ${accountId}, ${randomUUID()}, 'reel', 'https://www.instagram.com/reel/x/', 'done')
    returning id
  `
  if (embedding) {
    await adminSql`
      insert into public.post_analysis (company_id, post_id, model, embedding)
      values (${u.companyId}, ${post!.id}, 'fake-model', ${`[${embedding.join(',')}]`}::extensions.vector)
    `
  }
  return post!.id
}

const basis = (i: number) => Array.from({ length: 1536 }, (_, j) => (j === i ? 1 : 0))

beforeAll(async () => {
  sql = createSql(databaseUrl)
  supabase = client()
  a = await signUp('Company A')
  b = await signUp('Company B')
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('POST /v1/posts/delete', () => {
  it('apaga os posts da company e devolve 200 { deleted }', async () => {
    const app = appWith()
    const mine = await insertPost(a)
    const theirs = await insertPost(b)
    const res = await call(app, a, 'POST', '/v1/posts/delete', { postIds: [mine, theirs] })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ deleted: 1 })
    expect(await adminSql`select 1 from public.post where id = ${theirs}`).toHaveLength(1)
  })

  it('corpo inválido ou lista vazia → 400 invalid_body', async () => {
    const app = appWith()
    for (const body of ['{', { postIds: 'x' }, { postIds: [] }]) {
      const res = await call(app, a, 'POST', '/v1/posts/delete', body)
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ error: 'invalid_body' })
    }
  })
})

describe('POST /v1/posts/reanalyze', () => {
  it('202 { jobIds }: um job reanalyze_post por post, com origem web', async () => {
    const app = appWith()
    const p1 = await insertPost(a)
    const p2 = await insertPost(a)
    sent.length = 0
    const res = await call(app, a, 'POST', '/v1/posts/reanalyze', { postIds: [p1, p2] })
    expect(res.status).toBe(202)
    const { jobIds } = await res.json()
    expect(jobIds).toHaveLength(2)
    const jobs = await adminSql`select kind, origin, created_by from public.job where id in ${adminSql(jobIds)}`
    expect(jobs.map((j) => ({ ...j }))).toEqual([
      { kind: 'reanalyze_post', origin: 'web', created_by: a.userId },
      { kind: 'reanalyze_post', origin: 'web', created_by: a.userId },
    ])
    expect(sent.map((s) => s.queue)).toEqual(['reanalyze_post', 'reanalyze_post'])
    const posts = await adminSql`select analysis_status from public.post where id in ${adminSql([p1, p2])}`
    expect(posts.map((p) => p.analysis_status)).toEqual(['pending', 'pending'])
  })

  it('post de outra company → 404', async () => {
    const res = await call(appWith(), a, 'POST', '/v1/posts/reanalyze', { postIds: [await insertPost(b)] })
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
  })
})

describe('GET /v1/posts/search', () => {
  it('GET /v1/posts/search sem GEMINI → 503 { error: not_configured }', async () => {
    const res = await call(appWith(), a, 'GET', '/v1/posts/search?q=chatgpt')
    expect(res.status).toBe(503)
    expect(await res.json()).toMatchObject({ error: 'not_configured' })
  })

  it('com ai → 200 { hits } da company, filtrando por kind e limit', async () => {
    const queries: string[] = []
    const app = appWith({
      embed: async (t) => {
        queries.push(t)
        return basis(0)
      },
    })
    const near = await insertPost(a, basis(0))
    const far = await insertPost(a, basis(1))
    await insertPost(b, basis(0))

    const res = await call(app, a, 'GET', '/v1/posts/search?q=gancho%20forte&kind=own&limit=5')
    expect(res.status).toBe(200)
    const { hits } = await res.json()
    expect(queries).toEqual(['gancho forte'])
    expect(hits.map((h: { postId: string }) => h.postId)).toEqual([near, far])
    expect(hits[0].similarity).toBeCloseTo(1)

    // A rede é repassada: os posts do seed são do Instagram, então LinkedIn não acha nada.
    const insta = await call(app, a, 'GET', '/v1/posts/search?q=x&platform=instagram')
    expect((await insta.json()).hits).toHaveLength(2)
    const linkedin = await call(app, a, 'GET', '/v1/posts/search?q=x&platform=linkedin')
    expect((await linkedin.json()).hits).toHaveLength(0)

    const one = await call(app, a, 'GET', '/v1/posts/search?q=x&limit=1')
    expect((await one.json()).hits).toHaveLength(1)
  })

  it('sem q, kind desconhecido ou limit não numérico → 400 invalid_body', async () => {
    const app = appWith({ embed: async () => basis(0) })
    for (const qs of ['', '?q=', '?q=x&kind=all', '?q=x&platform=tiktok', '?q=x&limit=abc']) {
      const res = await call(app, a, 'GET', `/v1/posts/search${qs}`)
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ error: 'invalid_body' })
    }
  })
})

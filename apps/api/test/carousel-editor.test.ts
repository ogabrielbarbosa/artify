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

const SYS_TWEET = '00000000-0000-4000-8000-000000000002'
async function card(u: TestUser, format = 'carousel', platform = 'instagram') {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, status, origin)
    values (${u.companyId}, 'C', ${platform}, ${format},
      ${adminSql.json({ slides: [{ id: 's_aaaaaaaa', title: 'Capa', body: 'x' }], cta: null, caption: null })}, 'script', 'web') returning id`
  return r!.id
}

describe('editor de carrossel (H)', () => {
  it('slides: criar 201, mudar 200, tirar 200; corpo inválido 400; outra company 404', async () => {
    const c = await card(a)
    const add = await call(a, 'POST', `/v1/pipeline/${c}/slides`, { title: 'Dois', body: 'y' })
    expect(add.status).toBe(201)
    const created = await add.json()
    expect(created).toMatchObject({ slide: { position: 2, title: 'Dois' }, total: 2, fit: [] })
    const sid = created.slide.id
    const patch = await call(a, 'PATCH', `/v1/pipeline/${c}/slides/${sid}`, { body: 'novo', position: 1 })
    expect(patch.status).toBe(200)
    expect((await patch.json()).slide).toMatchObject({ id: sid, position: 1, body: 'novo' })
    expect((await call(a, 'PATCH', `/v1/pipeline/${c}/slides/${sid}`, { title: 5 })).status).toBe(400)
    expect((await call(b, 'PATCH', `/v1/pipeline/${c}/slides/${sid}`, { title: 'x' })).status).toBe(404)
    const del = await call(a, 'DELETE', `/v1/pipeline/${c}/slides/${sid}`)
    expect(del.status).toBe(200)
    expect(await del.json()).toEqual({ total: 1 })
  })

  it('PATCH /carousel: ordem, CTA e template', async () => {
    const c = await card(a)
    const meta = await call(a, 'PATCH', `/v1/pipeline/${c}/carousel`, { order: ['s_aaaaaaaa'], cta: 'Comenta', caption: 'L' })
    expect(meta.status).toBe(200)
    expect((await meta.json()).slides).toHaveLength(1)
    const tpl = await call(a, 'PATCH', `/v1/pipeline/${c}/carousel`, { templateId: SYS_TWEET })
    expect(tpl.status).toBe(200)
    expect((await tpl.json()).template.id).toBe(SYS_TWEET)
    expect((await call(a, 'PATCH', `/v1/pipeline/${c}/carousel`, { order: 'x' })).status).toBe(400)
  })

  it('POST /carousel-from cria o carrossel a partir de outro card', async () => {
    const reel = await card(a, 'reel')
    const res = await call(a, 'POST', `/v1/pipeline/${reel}/carousel-from`, {})
    expect(res.status).toBe(201)
    const { cardId } = await res.json()
    const [row] = await adminSql`select format, parent_card_id from pipeline_card where id = ${cardId}`
    expect(row).toMatchObject({ format: 'carousel', parent_card_id: reel })
  })

  it('templates: criar, mudar, padrão, apagar; sistema 403; nome repetido 409', async () => {
    const res = await call(a, 'POST', '/v1/carousel-templates', { name: 'Meu', base: 'tweet' })
    expect(res.status).toBe(201)
    const { template } = await res.json()
    expect(template).toMatchObject({ name: 'Meu', base: 'tweet', system: false })
    expect((await call(a, 'POST', '/v1/carousel-templates', { name: 'meu' })).status).toBe(409)
    const up = await call(a, 'PATCH', `/v1/carousel-templates/${template.id}`, { options: { show_counter: false } })
    expect(up.status).toBe(200)
    expect((await up.json()).template.options).toEqual({ show_counter: false })
    expect((await call(a, 'POST', `/v1/carousel-templates/${template.id}/default`)).status).toBe(204)
    expect((await call(a, 'PATCH', `/v1/carousel-templates/${SYS_TWEET}`, { name: 'x' })).status).toBe(403)
    const del = await call(a, 'DELETE', `/v1/carousel-templates/${template.id}`)
    expect(del.status).toBe(200)
    expect(await del.json()).toEqual({ cards: 0 })
    expect((await call(a, 'POST', '/v1/carousel-templates', { nome: 'x' })).status).toBe(400)
  })
})

// I — formato único: visual, fotos e slide com foto
describe('visual e fotos do carrossel (I)', () => {
  const removed: string[][] = []
  const fakePhotos = {
    createUploadUrl: async (path: string) => ({ url: `https://storage.test/${path}`, token: 't', expiresAt: new Date(Date.now() + 60_000) }),
    stat: async () => ({ bytes: 1000, mime: 'image/jpeg' }),
    remove: async (paths: string[]) => {
      removed.push(paths)
    },
  }
  const withPhotos = () => createApp({ sql, supabase, jobs: createJobsPort({ sql, enqueue: recording }), photos: fakePhotos })

  it('PATCH slide com foto: 200 { slide, total, warnings }; null tira a foto; corpo inválido 400', async () => {
    const c = await card(a)
    const mk = await call(a, 'POST', '/v1/carousel-photos', { bytes: 1000, width: 1080, height: 1350 }, withPhotos())
    const { photoId } = await mk.json()
    const r = await call(a, 'PATCH', `/v1/pipeline/${c}/slides/s_aaaaaaaa`, { title: 'Novo', photoId })
    expect(r.status).toBe(200)
    const j = await r.json()
    expect(j).toMatchObject({ slide: { id: 's_aaaaaaaa', title: 'Novo' }, total: 1 })
    expect(j.warnings).toBeInstanceOf(Array)
    expect(j.templateName).toBeUndefined()
    const off = await call(a, 'PATCH', `/v1/pipeline/${c}/slides/s_aaaaaaaa`, { photoId: null })
    expect(off.status).toBe(200)
    expect((await call(a, 'PATCH', `/v1/pipeline/${c}/slides/s_aaaaaaaa`, { photoId: 5 })).status).toBe(400)
    expect((await call(a, 'PATCH', `/v1/pipeline/${c}/slides/s_aaaaaaaa`, { photoId: '00000000-0000-4000-8000-0000000000aa' })).status).toBe(404)
  })

  it('PATCH /carousel só com cta/caption', async () => {
    const c = await card(a)
    const r = await call(a, 'PATCH', `/v1/pipeline/${c}/carousel`, { cta: 'Salva', caption: 'Leg' })
    expect(r.status).toBe(200)
    expect((await call(a, 'PATCH', `/v1/pipeline/${c}/carousel`, { cta: 5 })).status).toBe(400)
  })

  it('PATCH /carousel-design: patch, reset e promote; fora do limite 400 invalid_args; corpo inválido 400 invalid_body', async () => {
    const c = await card(a)
    const ok = await call(a, 'PATCH', `/v1/pipeline/${c}/carousel-design`, { patch: { background: '#111111' } })
    expect(ok.status).toBe(200)
    const j = await ok.json()
    expect(j).toHaveProperty('brand')
    expect(j).toHaveProperty('effective')
    const bad = await call(a, 'PATCH', `/v1/pipeline/${c}/carousel-design`, { patch: { title_size: 10 } })
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toBe('invalid_args')
    const inv = await call(a, 'PATCH', `/v1/pipeline/${c}/carousel-design`, { reset: 'sim' })
    expect(inv.status).toBe(400)
    expect((await inv.json()).error).toBe('invalid_body')
    const pr = await call(a, 'PATCH', `/v1/pipeline/${c}/carousel-design`, { promote: true })
    expect(pr.status).toBe(200)
    expect((await pr.json()).override).toBeNull()
    const rs = await call(a, 'PATCH', `/v1/pipeline/${c}/carousel-design`, { reset: true })
    expect(rs.status).toBe(200)
    expect((await call(b, 'PATCH', `/v1/pipeline/${c}/carousel-design`, { reset: true })).status).toBe(404)
  })

  it('PUT /carousel-look grava a marca; design fora do limite 400; sem design 400', async () => {
    const ok = await call(a, 'PUT', '/v1/carousel-look', { design: { background: '#222222' } })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toHaveProperty('brand')
    const bad = await call(a, 'PUT', '/v1/carousel-look', { design: { title_size: 10 } })
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toBe('invalid_args')
    const none = await call(a, 'PUT', '/v1/carousel-look', {})
    expect(none.status).toBe(400)
    expect((await none.json()).error).toBe('invalid_body')
  })

  it('fotos: criar 201, completar 200, apagar 204; sem Storage 503; corpo inválido 400; outra company 404', async () => {
    const app = withPhotos()
    const mk = await call(a, 'POST', '/v1/carousel-photos', { bytes: 1000, width: 1080, height: 1350 }, app)
    expect(mk.status).toBe(201)
    const { photoId, uploadUrl } = await mk.json()
    expect(uploadUrl).toContain('https://storage.test/')
    const done = await call(a, 'POST', `/v1/carousel-photos/${photoId}/complete`, undefined, app)
    expect(done.status).toBe(200)
    expect(await done.json()).toEqual({ id: photoId })
    expect((await call(b, 'DELETE', `/v1/carousel-photos/${photoId}`, undefined, app)).status).toBe(404)
    expect((await call(a, 'DELETE', `/v1/carousel-photos/${photoId}`, undefined, app)).status).toBe(204)
    expect(removed.length).toBe(1)
    expect((await call(a, 'POST', '/v1/carousel-photos', { bytes: 'x' }, app)).status).toBe(400)
    expect((await call(a, 'POST', '/v1/carousel-photos', { bytes: 1000, width: 1080, height: 1350 })).status).toBe(503)
  })

  it('render ignora o campo template', async () => {
    const c = await card(a)
    const r = await call(a, 'POST', `/v1/pipeline/${c}/render`, { template: 'tweet' })
    expect(r.status).toBe(202)
  })
})

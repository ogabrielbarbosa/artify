import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { createJobsPort } from '@repo/jobs'
import { createApp } from '../src/app.js'

const SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:55321'
// Chave anon da stack local (`supabase status -o env`); é pública e igual em toda instalação.
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'

type TestUser = { userId: string; companyId: string; token: string }

let sql: Sql
let app: ReturnType<typeof createApp>
let a: TestUser
let b: TestUser
const created: string[] = []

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

function call(u: TestUser, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { authorization: `Bearer ${u.token}` }
  let payload: string | undefined
  if (body !== undefined) {
    headers['content-type'] = 'application/json'
    payload = typeof body === 'string' ? body : JSON.stringify(body)
  }
  return app.request(path, { method, headers, body: payload })
}

async function createCard(u: TestUser, body: Record<string, unknown>) {
  const res = await call(u, 'POST', '/v1/pipeline', body)
  expect(res.status).toBe(201)
  return (await res.json()).card
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  const supabase = client()
  // O pipeline não enfileira: o port de jobs nunca envia.
  app = createApp({
    sql,
    supabase,
    jobs: createJobsPort({
      sql,
      enqueue: async () => {
        throw new Error('pipeline não enfileira')
      },
    }),
  })
  a = await signUp('Company A')
  b = await signUp('Company B')
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('pipeline', () => {
  it('POST /v1/pipeline → 201 com origin web', async () => {
    const res = await call(a, 'POST', '/v1/pipeline', {
      title: 'Ideia',
      platform: 'instagram',
      format: 'reel',
      content: { spoken_hook: 'Gancho' },
    })
    expect(res.status).toBe(201)
    const { card } = await res.json()
    expect(card).toMatchObject({
      title: 'Ideia',
      format: 'reel',
      status: 'idea',
      sourceType: 'free',
      companyId: a.companyId,
      origin: 'web',
      createdBy: a.userId,
      content: { spoken_hook: 'Gancho', beats: [] },
    })
  })

  it('sourceResearchIdeaId cria card com source_type research', async () => {
    const [run] = await adminSql<{ id: string }[]>`
      insert into public.research_run (company_id, run_date, plan, source_stats, evaluated_count, model, origin)
      values (${a.companyId}, current_date, '{}'::jsonb, '{}'::jsonb, 1, 'm', 'automation') returning id`
    const [idea] = await adminSql<{ id: string }[]>`
      insert into public.research_idea (company_id, run_id, rank, title, archetypes, decision, why, angle, item_ids)
      values (${a.companyId}, ${run!.id}, 1, 'Ideia', ${[1]}, 'make', 'porquê', 'ângulo', ${[]}) returning id`
    const res = await call(a, 'POST', '/v1/pipeline', {
      title: 'De pesquisa',
      platform: 'instagram',
      format: 'reel',
      sourceResearchIdeaId: idea!.id,
    })
    expect(res.status).toBe(201)
    expect((await res.json()).card).toMatchObject({ sourceType: 'research' })
  })

  it('content inválido → 400 invalid_content', async () => {
    const res = await call(a, 'POST', '/v1/pipeline', { platform: 'instagram', title: 'X', format: 'reel', content: { slides: [] } })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'invalid_content' })
  })

  it('corpo inválido → 400 invalid_body', async () => {
    const card = await createCard(a, { platform: 'instagram', title: 'Card', format: 'reel' })
    const cases: [string, string, unknown][] = [
      ['POST', '/v1/pipeline', { platform: 'instagram', title: 'X', format: 'gif' }],
      ['POST', '/v1/pipeline', { title: 'X', format: 'reel' }],
      ['POST', '/v1/pipeline', { platform: 'tiktok', title: 'X', format: 'reel' }],
      ['POST', '/v1/pipeline', { platform: 'instagram', format: 'reel' }],
      ['POST', '/v1/pipeline', { platform: 'instagram', title: '  ', format: 'reel' }],
      ['POST', '/v1/pipeline', 'não é json'],
      ['POST', '/v1/pipeline', { platform: 'instagram', title: 'X', format: 'reel', sourcePostId: randomUUID(), sourceRedditPostId: randomUUID() }],
      ['PATCH', `/v1/pipeline/${card.id}`, { status: 'arquivado' }],
      ['PATCH', `/v1/pipeline/${card.id}`, { expectedUpdatedAt: 'ontem' }],
      ['PATCH', `/v1/pipeline/${card.id}`, { content: ['lista'] }],
      ['POST', `/v1/pipeline/${card.id}/move`, { beforeCardId: null }],
    ]
    for (const [method, path, body] of cases) {
      const res = await call(a, method, path, body)
      expect(res.status, `${method} ${path} ${JSON.stringify(body)}`).toBe(400)
      expect(await res.json()).toMatchObject({ error: 'invalid_body' })
    }
  })

  it('PATCH /v1/pipeline/:id → 200 com merge raso; com conflito → 409 { error: conflict }', async () => {
    const card = await createCard(a, { platform: 'instagram', title: 'Card', format: 'reel', content: { spoken_hook: 'Gancho' } })
    const ok = await call(a, 'PATCH', `/v1/pipeline/${card.id}`, {
      content: { cta: 'Comenta' },
      expectedUpdatedAt: card.updatedAt,
    })
    expect(ok.status).toBe(200)
    const { card: updated } = await ok.json()
    expect(updated.content).toMatchObject({ spoken_hook: 'Gancho', cta: 'Comenta' })

    const stale = await call(a, 'PATCH', `/v1/pipeline/${card.id}`, {
      title: 'Velho',
      expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
    })
    expect(stale.status).toBe(409)
    expect(await stale.json()).toEqual({ error: 'conflict' })
  })

  it('PATCH com post que não é own → 400 invalid_post', async () => {
    const card = await createCard(a, { platform: 'instagram', title: 'Card', format: 'reel' })
    const res = await call(a, 'PATCH', `/v1/pipeline/${card.id}`, { publishedPostId: randomUUID() })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_post' })
  })

  it('POST /v1/pipeline/:id/move → 200 entre os vizinhos', async () => {
    const low = await createCard(a, { platform: 'instagram', title: 'baixo', format: 'reel', status: 'script' })
    const high = await createCard(a, { platform: 'instagram', title: 'alto', format: 'reel', status: 'script' })
    const mover = await createCard(a, { platform: 'instagram', title: 'move', format: 'carousel' })
    const res = await call(a, 'POST', `/v1/pipeline/${mover.id}/move`, {
      status: 'script',
      beforeCardId: high.id,
      afterCardId: low.id,
    })
    expect(res.status).toBe(200)
    const { card } = await res.json()
    expect(card.status).toBe('script')
    expect(card.position).toBeGreaterThan(high.position)
    expect(card.position).toBeLessThan(low.position)
  })

  it('DELETE → 204; card de outra company → 404 em PATCH, move e DELETE', async () => {
    const card = await createCard(a, { platform: 'instagram', title: 'Apagar', format: 'reel' })
    for (const [method, path, body] of [
      ['PATCH', `/v1/pipeline/${card.id}`, { title: 'x' }],
      ['POST', `/v1/pipeline/${card.id}/move`, { status: 'ready' }],
      ['DELETE', `/v1/pipeline/${card.id}`, undefined],
    ] as const) {
      const res = await call(b, method, path, body)
      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'not_found' })
    }
    const res = await call(a, 'DELETE', `/v1/pipeline/${card.id}`)
    expect(res.status).toBe(204)
    expect(await adminSql`select id from public.pipeline_card where id = ${card.id}`).toHaveLength(0)
  })

  it('POST /v1/pipeline com formato fora da rede → 400 invalid_format', async () => {
    const res = await call(a, 'POST', '/v1/pipeline', { platform: 'linkedin', title: 'X', format: 'reel' })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'invalid_format' })
  })

  it('POST /v1/pipeline/:id/adapt → 201 com o irmão; mesma rede → 400', async () => {
    const card = await createCard(a, { platform: 'instagram', title: 'Base', format: 'reel' })
    const res = await call(a, 'POST', `/v1/pipeline/${card.id}/adapt`, { platform: 'linkedin', format: 'text' })
    expect(res.status).toBe(201)
    const { card: sib } = await res.json()
    expect(sib).toMatchObject({ platform: 'linkedin', format: 'text', title: 'Base', status: 'idea' })
    expect(sib.siblingGroupId).toBeTruthy()
    const same = await call(a, 'POST', `/v1/pipeline/${card.id}/adapt`, { platform: 'instagram', format: 'carousel' })
    expect(same.status).toBe(400)
    expect(await same.json()).toMatchObject({ error: 'invalid_format' })
    const bad = await call(a, 'POST', `/v1/pipeline/${card.id}/adapt`, { platform: 'linkedin' })
    expect(bad.status).toBe(400)
    expect(await bad.json()).toMatchObject({ error: 'invalid_body' })
    const other = await call(b, 'POST', `/v1/pipeline/${card.id}/adapt`, { platform: 'linkedin', format: 'text' })
    expect(other.status).toBe(404)
  })

  it('PATCH com research grava e devolve research; appendResearch é ignorado', async () => {
    const card = await createCard(a, { platform: 'instagram', title: 'Pesq', format: 'reel', research: 'inicial' })
    expect(card.research).toBe('inicial')
    expect(card.parentCardId).toBeNull()
    const res = await call(a, 'PATCH', `/v1/pipeline/${card.id}`, { research: 'nova pesquisa', appendResearch: 'x' })
    expect(res.status).toBe(200)
    expect((await res.json()).card).toMatchObject({ research: 'nova pesquisa' })
  })

  it('POST com parentCardId válido devolve parentCardId; de outra company → 404 not_found', async () => {
    const parent = await createCard(a, { platform: 'instagram', title: 'Pai', format: 'reel' })
    const child = await createCard(a, { platform: 'instagram', title: 'Filho', format: 'reel', parentCardId: parent.id })
    expect(child.parentCardId).toBe(parent.id)
    const res = await call(b, 'POST', '/v1/pipeline', {
      platform: 'instagram',
      title: 'Intruso',
      format: 'reel',
      parentCardId: parent.id,
    })
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ error: 'not_found' })
  })
})

import { randomBytes, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, creatorFor, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { configureConnectionKeys, createJobsPort } from '@repo/jobs'
import { createApp } from '../src/app.js'
import { signRequestForTest } from '../src/signed-request.js'
import { fakeOAuthDeps, IG_TOKEN } from './helpers/official-fakes.js'

const SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:55321'
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
const WEB = 'http://localhost:3000'
const API = 'http://localhost:8787'
const META_SECRET = 'meta-secret-test'

type TestUser = { userId: string; companyId: string; token: string }
let sql: Sql
let app: ReturnType<typeof createApp>
let bare: ReturnType<typeof createApp>
let fakes: ReturnType<typeof fakeOAuthDeps>
const created: string[] = []
const enqueued: string[] = []

const client = () => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } })

async function signUp(): Promise<TestUser> {
  const { data, error } = await client().auth.signUp({
    email: `api-conn-${randomUUID()}@teste.dev`,
    password: `senha-${randomUUID()}`,
    options: { data: { company_name: 'Conexões' } },
  })
  if (error) throw error
  created.push(data.user!.id)
  const [row] = await adminSql<{ company_id: string }[]>`
    select company_id from public.company_user where profile_id = ${data.user!.id} and role = 'owner'`
  return { userId: data.user!.id, companyId: row!.company_id, token: data.session!.access_token }
}

async function own(u: TestUser, platform: 'instagram' | 'linkedin', handle: string) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into account (company_id, creator_id, kind, platform, handle, origin)
    values (${u.companyId}, ${await creatorFor(u.companyId, 'own')}, 'own', ${platform}, ${handle}, 'web') returning id`
  return r!.id
}

function call(a: ReturnType<typeof createApp>, u: TestUser | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const h: Record<string, string> = { ...headers }
  if (u) h.authorization = `Bearer ${u.token}`
  if (body !== undefined) h['content-type'] = 'application/json'
  return a.request(`${API}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) })
}

/** start → authorize: devolve o state que iria para a rede e o cookie gravado. */
async function begin(u: TestUser, platform: 'instagram' | 'linkedin', returnTo?: string) {
  const res = await call(app, u, 'POST', `/v1/connections/${platform}/start`, returnTo ? { returnTo } : {}, { origin: WEB })
  expect(res.status).toBe(201)
  const { authorizeUrl } = await res.json()
  const auth = await app.request(authorizeUrl)
  expect(auth.status).toBe(302)
  const cookie = auth.headers.get('set-cookie')!
  const nonce = /autorai_oauth=([^;]+)/.exec(cookie)![1]!
  const state = new URL(auth.headers.get('location')!).searchParams.get('state')!
  return { state, nonce, cookie, location: auth.headers.get('location')! }
}

const callback = (platform: string, q: Record<string, string>, nonce?: string) =>
  app.request(`${API}/v1/connections/${platform}/callback?${new URLSearchParams(q)}`, {
    headers: nonce ? { cookie: `autorai_oauth=${nonce}` } : {},
  })

const motivo = (res: Response) => new URL(res.headers.get('location')!).searchParams.get('motivo')

beforeAll(async () => {
  configureConnectionKeys({ current: randomBytes(32).toString('base64') })
  sql = createSql(databaseUrl)
  fakes = fakeOAuthDeps(sql)
  const jobs = createJobsPort({ sql, enqueue: async (q) => void enqueued.push(q) })
  const supabase = client()
  app = createApp({
    sql,
    supabase,
    jobs,
    webOrigins: [WEB],
    oauth: {
      connections: fakes.connections,
      redirectUris: {
        instagram: `${API}/v1/connections/instagram/callback`,
        linkedin: `${API}/v1/connections/linkedin/callback`,
      },
      metaAppSecret: META_SECRET,
    },
  })
  bare = createApp({ sql, supabase, jobs, webOrigins: [WEB] })
})

afterEach(() => vi.restoreAllMocks())
afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('availability e start', () => {
  it('availability diz o que está configurado', async () => {
    const u = await signUp()
    expect(await (await call(app, u, 'GET', '/v1/connections/availability')).json()).toEqual({
      instagram: true,
      linkedin: true,
      media: false,
    })
    expect(await (await call(bare, u, 'GET', '/v1/connections/availability')).json()).toEqual({
      instagram: false,
      linkedin: false,
      media: false,
    })
  })

  it('start: sem JWT 401, sem config 503, LinkedIn sem conta 409, returnTo inválido 400', async () => {
    const u = await signUp()
    expect((await call(app, null, 'POST', '/v1/connections/instagram/start', {})).status).toBe(401)
    const nc = await call(bare, u, 'POST', '/v1/connections/instagram/start', {})
    expect(nc.status).toBe(503)
    expect(await nc.json()).toEqual({ error: 'not_configured' })
    const li = await call(app, u, 'POST', '/v1/connections/linkedin/start', {})
    expect(li.status).toBe(409)
    expect((await li.json()).error).toBe('own_account_required')
    expect((await call(app, u, 'POST', '/v1/connections/instagram/start', { returnTo: '/qualquer' })).status).toBe(400)
    expect((await call(app, u, 'POST', '/v1/connections/tiktok/start', {})).status).toBe(404)
  })

  it('start feliz devolve o authorizeUrl da api', async () => {
    const u = await signUp()
    const res = await call(app, u, 'POST', '/v1/connections/instagram/start', {}, { origin: WEB })
    expect(res.status).toBe(201)
    const { authorizeUrl } = await res.json()
    expect(authorizeUrl.startsWith(`${API}/v1/connections/instagram/authorize?ticket=`)).toBe(true)
  })
})

describe('authorize', () => {
  it('grava o cookie e redireciona para a rede com o state', async () => {
    const u = await signUp()
    const { cookie, location } = await begin(u, 'instagram')
    expect(location.startsWith('https://www.instagram.com/oauth/authorize')).toBe(true)
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect(cookie).toMatch(/Path=\/v1\/connections/)
    expect(cookie).toMatch(/Max-Age=600/)
    expect(cookie).not.toMatch(/Secure/)
  })

  it('ticket inválido volta para o web com state_invalid', async () => {
    const res = await app.request(`${API}/v1/connections/instagram/authorize?ticket=lixo`)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`${WEB}/conectar/redes?rede=instagram&resultado=erro&motivo=state_invalid`)
  })
})

describe('callback', () => {
  it('feliz: conexão ativa, cookie apagado, volta ok', async () => {
    const u = await signUp()
    await own(u, 'instagram', 'ogabarbosa')
    const { state, nonce } = await begin(u, 'instagram')
    const res = await callback('instagram', { code: 'abc#_', state }, nonce)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`${WEB}/conectar/redes?rede=instagram&resultado=ok`)
    expect(res.headers.get('set-cookie')).toMatch(/autorai_oauth=;.*Max-Age=0/)
    const [row] = await adminSql`select status, username, token_ciphertext from platform_connection where company_id = ${u.companyId}`
    expect(row).toMatchObject({ status: 'active', username: 'ogabarbosa' })
    expect(row!.token_ciphertext).not.toContain(IG_TOKEN)
  })

  it('Review Focus 1: repetir o callback não troca o code de novo nem mexe na conexão', async () => {
    const u = await signUp()
    await own(u, 'instagram', 'ogabarbosa')
    const { state, nonce } = await begin(u, 'instagram')
    const before = fakes.state.exchanges
    expect(motivo(await callback('instagram', { code: 'c', state }, nonce))).toBeNull()
    const [first] = await adminSql`select connected_at from platform_connection where company_id = ${u.companyId}`
    // Voltar/recarregar: o cookie já foi apagado pelo navegador.
    expect(motivo(await callback('instagram', { code: 'c', state }))).toBe('state_invalid')
    expect(fakes.state.exchanges - before).toBe(1)
    const [after] = await adminSql`select status, connected_at from platform_connection where company_id = ${u.companyId}`
    expect(after).toMatchObject({ status: 'active' })
    expect(new Date(after!.connected_at).getTime()).toBe(new Date(first!.connected_at).getTime())
  })

  it('sem cookie, cookie errado ou state de outra rede → state_invalid sem troca', async () => {
    const u = await signUp()
    const { state, nonce } = await begin(u, 'instagram')
    const before = fakes.state.exchanges
    expect(motivo(await callback('instagram', { code: 'c', state }))).toBe('state_invalid')
    expect(motivo(await callback('instagram', { code: 'c', state }, 'x'.repeat(22)))).toBe('state_invalid')
    expect(motivo(await callback('linkedin', { code: 'c', state }, nonce))).toBe('state_invalid')
    expect(fakes.state.exchanges).toBe(before)
  })

  it('access_denied quando a pessoa cancela', async () => {
    const u = await signUp()
    const { state, nonce } = await begin(u, 'instagram')
    expect(motivo(await callback('instagram', { error: 'access_denied', state }, nonce))).toBe('access_denied')
  })

  it('returnTo /onboarding?passo=7 volta para lá', async () => {
    const u = await signUp()
    await own(u, 'instagram', 'ogabarbosa')
    const { state, nonce } = await begin(u, 'instagram', '/onboarding?passo=7')
    const res = await callback('instagram', { code: 'c', state }, nonce)
    expect(res.headers.get('location')).toBe(`${WEB}/onboarding?passo=7&rede=instagram&resultado=ok`)
  })

  it('outro @ → account_mismatch', async () => {
    const u = await signUp()
    await own(u, 'instagram', 'outraconta')
    const { state, nonce } = await begin(u, 'instagram')
    expect(motivo(await callback('instagram', { code: 'c', state }, nonce))).toBe('account_mismatch')
  })

  it('usuário fora da company → forbidden', async () => {
    const u = await signUp()
    const { state, nonce } = await begin(u, 'instagram')
    await adminSql`delete from company_user where profile_id = ${u.userId}`
    expect(motivo(await callback('instagram', { code: 'c', state }, nonce))).toBe('forbidden')
    await adminSql`delete from company where id = ${u.companyId}`
  })

  it('nenhum log tem o code nem o token', async () => {
    const logs: string[] = []
    for (const m of ['log', 'error', 'warn'] as const) {
      vi.spyOn(console, m).mockImplementation((...args: unknown[]) => void logs.push(args.map(String).join(' ')))
    }
    const u = await signUp()
    await own(u, 'instagram', 'ogabarbosa')
    const { state, nonce } = await begin(u, 'instagram')
    await callback('instagram', { code: 'codigo-secreto-123', state }, nonce)
    expect(logs.join('\n')).not.toContain('codigo-secreto-123')
    expect(logs.join('\n')).not.toContain(IG_TOKEN)
  })
})

describe('desconectar e Meta', () => {
  async function connected() {
    const u = await signUp()
    await own(u, 'instagram', 'ogabarbosa')
    fakes.state.igUsername = 'ogabarbosa'
    const { state, nonce } = await begin(u, 'instagram')
    await callback('instagram', { code: 'c', state }, nonce)
    return u
  }

  it('DELETE desconecta', async () => {
    const u = await connected()
    const res = await call(app, u, 'DELETE', '/v1/connections/instagram')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ disconnected: true, scheduledCards: 0 })
    const [row] = await adminSql`select status, token_ciphertext from platform_connection where company_id = ${u.companyId}`
    expect(row).toMatchObject({ status: 'revoked', token_ciphertext: null })
  })

  const form = (signed: string) =>
    ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `signed_request=${encodeURIComponent(signed)}` }) as const

  it('deauthorize: assinatura errada 400; válida revoga', async () => {
    const u = await connected()
    const bad = signRequestForTest({ algorithm: 'HMAC-SHA256', user_id: 'asid-ogabarbosa' }, 'outro-segredo')
    expect((await app.request(`${API}/v1/connections/instagram/deauthorize`, form(bad))).status).toBe(400)
    const good = signRequestForTest({ algorithm: 'HMAC-SHA256', user_id: 'asid-ogabarbosa' }, META_SECRET)
    expect((await app.request(`${API}/v1/connections/instagram/deauthorize`, form(good))).status).toBe(200)
    const [row] = await adminSql`select status, revoked_reason from platform_connection where company_id = ${u.companyId}`
    expect(row).toMatchObject({ status: 'revoked', revoked_reason: 'provider' })
  })

  it('data-deletion devolve url e código e apaga o @', async () => {
    const u = await connected()
    const good = signRequestForTest({ algorithm: 'HMAC-SHA256', user_id: 'asid-ogabarbosa' }, META_SECRET)
    const res = await app.request(`${API}/v1/connections/instagram/data-deletion`, form(good))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.url).toBe(`${WEB}/conectar/redes`)
    expect(typeof body.confirmation_code).toBe('string')
    const [row] = await adminSql`select username, revoked_reason from platform_connection where company_id = ${u.companyId}`
    expect(row).toMatchObject({ username: null, revoked_reason: 'data_deletion' })
  })
})

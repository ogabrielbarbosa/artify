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

/** start: devolve o state que vai à rede e o nonce que o web guarda. */
async function begin(u: TestUser, platform: 'instagram' | 'linkedin', returnTo?: string) {
  const res = await call(app, u, 'POST', `/v1/connections/${platform}/start`, returnTo ? { returnTo } : {}, { origin: WEB })
  expect(res.status).toBe(201)
  const { authorizeUrl, nonce } = await res.json()
  const state = new URL(authorizeUrl).searchParams.get('state')!
  return { state, nonce, authorizeUrl }
}

/** A rede volta para a api, que só repassa ao web (nunca conclui). */
const callback = (platform: string, q: Record<string, string>) =>
  app.request(`${API}/v1/connections/${platform}/callback?${new URLSearchParams(q)}`)

/** O web conclui com o JWT da pessoa, o state e o nonce. */
const complete = (u: TestUser | null, platform: string, body: Record<string, unknown>) =>
  call(app, u, 'POST', `/v1/connections/${platform}/complete`, body)

async function connect(u: TestUser, platform: 'instagram' | 'linkedin' = 'instagram', returnTo?: string) {
  const { state, nonce } = await begin(u, platform, returnTo)
  return complete(u, platform, { code: 'abc#_', state, nonce })
}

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

  it('start: sem JWT 401, sem config 503, returnTo inválido 400', async () => {
    const u = await signUp()
    expect((await call(app, null, 'POST', '/v1/connections/instagram/start', {})).status).toBe(401)
    const nc = await call(bare, u, 'POST', '/v1/connections/instagram/start', {})
    expect(nc.status).toBe(503)
    expect(await nc.json()).toEqual({ error: 'not_configured' })
    expect((await call(app, u, 'POST', '/v1/connections/instagram/start', { returnTo: '/qualquer' })).status).toBe(400)
    expect((await call(app, u, 'POST', '/v1/connections/tiktok/start', {})).status).toBe(404)
  })

  // F — Conexões unificada
  it('start aceita /conexoes e, por um ciclo, /conectar/redes; o padrão é /conexoes', async () => {
    const u = await signUp()
    for (const returnTo of ['/conexoes', '/conectar/redes', '/onboarding?passo=1']) {
      expect((await call(app, u, 'POST', '/v1/connections/instagram/start', { returnTo }, { origin: WEB })).status).toBe(201)
    }
    await own(u, 'instagram', 'ogabarbosa')
    const res = await connect(u, 'instagram')
    expect((await res.json()).returnTo).toBe('/conexoes')
  })

  it('LinkedIn sem conta: start com o link → OAuth; o complete cria a conta própria pelo handle do state', async () => {
    const u = await signUp()
    const bad = await call(app, u, 'POST', '/v1/connections/linkedin/start', { profileUrl: 'instagram.com/fulano' }, { origin: WEB })
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toBe('invalid_handle')
    const res = await call(app, u, 'POST', '/v1/connections/linkedin/start', { profileUrl: 'linkedin.com/in/Gabriel-B' }, { origin: WEB })
    expect(res.status).toBe(201)
    const { authorizeUrl, nonce } = await res.json()
    const state = new URL(authorizeUrl).searchParams.get('state')!
    expect(await adminSql`select 1 from account where company_id = ${u.companyId} and platform = 'linkedin'`).toHaveLength(0)
    const done = await complete(u, 'linkedin', { code: 'abc', state, nonce })
    expect(done.status).toBe(200)
    const [acc] = await adminSql`select id, kind, handle from account where company_id = ${u.companyId} and platform = 'linkedin'`
    expect(acc).toMatchObject({ kind: 'own', handle: 'gabriel-b' })
    const [conn] = await adminSql`select account_id, status from platform_connection where company_id = ${u.companyId} and platform = 'linkedin'`
    expect(conn).toMatchObject({ account_id: acc!.id, status: 'active' })
  })

  it('LinkedIn só com o botão: sem link conecta sem conta e enfileira a busca do perfil', async () => {
    const u = await signUp()
    enqueued.length = 0
    const res = await connect(u, 'linkedin')
    expect(await res.json()).toMatchObject({ platform: 'linkedin' })
    const [conn] = await adminSql`
      select account_id, profile_status, picture_url from platform_connection where company_id = ${u.companyId} and platform = 'linkedin'`
    expect(conn).toMatchObject({ account_id: null, profile_status: 'searching' })
    expect(enqueued).toContain('match_linkedin_profile')
    expect(await adminSql`select 1 from account where company_id = ${u.companyId} and platform = 'linkedin'`).toHaveLength(0)
  })

  it('POST /linkedin/profile liga o perfil escolhido; erros viram 400/404/409', async () => {
    const u = await signUp()
    expect((await call(app, u, 'POST', '/v1/connections/linkedin/profile', { handle: 'fulano-x' })).status).toBe(404)
    await connect(u, 'linkedin')
    expect((await call(app, u, 'POST', '/v1/connections/linkedin/profile', { profileUrl: 'instagram.com/x' })).status).toBe(400)
    const ok = await call(app, u, 'POST', '/v1/connections/linkedin/profile', { handle: 'Gabriel-Dev' })
    expect(ok.status).toBe(201)
    const { accountId } = await ok.json()
    const [conn] = await adminSql`select account_id, profile_status from platform_connection where company_id = ${u.companyId} and platform = 'linkedin'`
    expect(conn).toEqual({ account_id: accountId, profile_status: 'matched' })
    expect((await call(app, u, 'POST', '/v1/connections/linkedin/profile', { handle: 'outro' })).status).toBe(409)
    expect((await call(app, u, 'POST', '/v1/connections/instagram/profile', { handle: 'outro' })).status).toBe(404)
  })

  it('LinkedIn com o link de um perfil de Inspiração → 409 account_exists no start', async () => {
    const u = await signUp()
    await adminSql`
      insert into account (company_id, creator_id, kind, platform, handle, origin)
      values (${u.companyId}, ${await creatorFor(u.companyId, 'rival')}, 'rival', 'linkedin', 'fulana-rival', 'web')`
    const res = await call(app, u, 'POST', '/v1/connections/linkedin/start', { profileUrl: 'linkedin.com/in/fulana-rival' }, { origin: WEB })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('account_exists')
  })

  it('LinkedIn com conta e outro link → 409 own_exists', async () => {
    const u = await signUp()
    await own(u, 'linkedin', 'gabriel-li')
    const res = await call(app, u, 'POST', '/v1/connections/linkedin/start', { profileUrl: 'linkedin.com/in/outra' }, { origin: WEB })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('own_exists')
  })

})

describe('start', () => {
  it('a URL de autorização vai direto à rede com o state; o nonce volta só para o web', async () => {
    const u = await signUp()
    const { authorizeUrl, nonce, state } = await begin(u, 'instagram')
    expect(authorizeUrl.startsWith('https://www.instagram.com/oauth/authorize')).toBe(true)
    expect(nonce).toHaveLength(22)
    expect(state).not.toContain(nonce)
  })
})

describe('callback da rede', () => {
  it('nunca conclui: repassa code e state para a página de retorno do web', async () => {
    const u = await signUp()
    await own(u, 'instagram', 'ogabarbosa')
    const { state } = await begin(u, 'instagram')
    const before = fakes.state.exchanges
    const res = await callback('instagram', { code: 'abc', state })
    expect(res.status).toBe(302)
    const loc = new URL(res.headers.get('location')!)
    expect(loc.origin + loc.pathname).toBe(`${WEB}/conexoes/retorno`)
    expect(Object.fromEntries(loc.searchParams)).toEqual({ rede: 'instagram', code: 'abc', state })
    expect(fakes.state.exchanges).toBe(before)
    expect(await adminSql`select 1 from platform_connection where company_id = ${u.companyId}`).toHaveLength(0)
  })

  it('cancelou na rede: repassa o erro; state inválido volta com state_invalid', async () => {
    const u = await signUp()
    const { state } = await begin(u, 'instagram')
    const denied = new URL((await callback('instagram', { error: 'access_denied', state })).headers.get('location')!)
    expect(denied.searchParams.get('error')).toBe('access_denied')
    expect(denied.searchParams.has('code')).toBe(false)
    const bad = await callback('instagram', { code: 'x', state: 'lixo' })
    expect(bad.headers.get('location')).toBe(`${WEB}/conexoes?rede=instagram&resultado=erro&motivo=state_invalid`)
  })
})

describe('complete', () => {
  it('feliz: conexão ativa e o caminho de volta', async () => {
    const u = await signUp()
    await own(u, 'instagram', 'ogabarbosa')
    const res = await connect(u, 'instagram', '/onboarding?passo=1')
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ platform: 'instagram', returnTo: '/onboarding?passo=1', username: 'ogabarbosa' })
    expect(fakes.state.lastCode).toBe('abc#_')
    const [row] = await adminSql`select status, username, token_ciphertext from platform_connection where company_id = ${u.companyId}`
    expect(row).toMatchObject({ status: 'active', username: 'ogabarbosa' })
    expect(row!.token_ciphertext).not.toContain(IG_TOKEN)
  })

  it('CRÍTICO: link de autorização do atacante aberto pela vítima não liga a conta da vítima à company do atacante', async () => {
    const attacker = await signUp()
    await own(attacker, 'instagram', 'ogabarbosa')
    const victim = await signUp()
    const { state } = await begin(attacker, 'instagram')
    const before = fakes.state.exchanges
    // A vítima autoriza na rede e o navegador dela chega à página de retorno: o nonce não está com ela.
    const noNonce = await complete(victim, 'instagram', { code: 'vitima', state })
    expect(noNonce.status).toBe(400)
    expect((await noNonce.json()).error).toBe('state_invalid')
    // Mesmo com o nonce do atacante (vazado), o JWT é da vítima.
    const { state: s2, nonce } = await begin(attacker, 'instagram')
    const wrongUser = await complete(victim, 'instagram', { code: 'vitima', state: s2, nonce })
    expect(wrongUser.status).toBe(403)
    expect(fakes.state.exchanges).toBe(before)
    expect(await adminSql`select 1 from platform_connection where company_id = ${attacker.companyId}`).toHaveLength(0)
  })

  it('sem JWT 401; state vencido, de outra rede ou nonce errado → state_invalid sem troca', async () => {
    const u = await signUp()
    const { state, nonce } = await begin(u, 'instagram')
    const before = fakes.state.exchanges
    expect((await complete(null, 'instagram', { code: 'c', state, nonce })).status).toBe(401)
    expect((await complete(u, 'linkedin', { code: 'c', state, nonce })).status).toBe(400)
    expect((await complete(u, 'instagram', { code: 'c', state, nonce: 'x'.repeat(22) })).status).toBe(400)
    expect((await complete(u, 'instagram', { code: 'c', state: 'lixo', nonce })).status).toBe(400)
    expect(fakes.state.exchanges).toBe(before)
  })

  it('repetir o complete (voltar/recarregar) não mexe na conexão boa', async () => {
    const u = await signUp()
    await own(u, 'instagram', 'ogabarbosa')
    const { state, nonce } = await begin(u, 'instagram')
    expect((await complete(u, 'instagram', { code: 'c', state, nonce })).status).toBe(200)
    const [first] = await adminSql`select connected_at from platform_connection where company_id = ${u.companyId}`
    // O code já foi usado: a rede recusa a segunda troca.
    const exchange = fakes.connections.instagram!.oauth.exchangeCode
    fakes.connections.instagram!.oauth.exchangeCode = async () => {
      throw new Error('code já usado')
    }
    const again = await complete(u, 'instagram', { code: 'c', state, nonce })
    fakes.connections.instagram!.oauth.exchangeCode = exchange
    expect(again.status).toBe(400)
    expect((await again.json()).error).toBe('exchange_failed')
    const [after] = await adminSql`select status, connected_at from platform_connection where company_id = ${u.companyId}`
    expect(after).toMatchObject({ status: 'active' })
    expect(new Date(after!.connected_at).getTime()).toBe(new Date(first!.connected_at).getTime())
  })

  it('outro @ → troca a conta própria pela do OAuth; fora da company → 403', async () => {
    const u = await signUp()
    const old = await own(u, 'instagram', 'outraconta')
    const swapped = await connect(u)
    expect(swapped.status).toBe(200)
    expect(await adminSql`select 1 from account where id = ${old}`).toHaveLength(0)
    const [conn] = await adminSql`
      select a.handle from platform_connection pc join account a on a.id = pc.account_id
      where pc.company_id = ${u.companyId} and pc.platform = 'instagram'`
    expect(conn!.handle).not.toBe('outraconta')
    const v = await signUp()
    const { state, nonce } = await begin(v, 'instagram')
    await adminSql`delete from company_user where profile_id = ${v.userId}`
    const res = await complete(v, 'instagram', { code: 'c', state, nonce })
    expect([403, 409]).toContain(res.status)
    await adminSql`delete from company where id = ${v.companyId}`
  })

  it('conta da rede já conectada em company alheia → 409 account_in_use', async () => {
    fakes.state.igUsername = 'contadisputada'
    fakes.state.igUserId = `disputada-${Date.now()}`
    const a = await signUp()
    await own(a, 'instagram', 'contadisputada')
    expect((await connect(a)).status).toBe(200)
    const b = await signUp()
    await own(b, 'instagram', 'contadisputada')
    const res = await connect(b)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('account_in_use')
    fakes.state.igUsername = 'ogabarbosa'
    fakes.state.igUserId = null
  })

  it('nenhum log tem o code nem o token', async () => {
    const logs: string[] = []
    for (const m of ['log', 'error', 'warn'] as const) {
      vi.spyOn(console, m).mockImplementation((...args: unknown[]) => void logs.push(args.map(String).join(' ')))
    }
    const u = await signUp()
    await own(u, 'instagram', 'ogabarbosa')
    const { state, nonce } = await begin(u, 'instagram')
    await callback('instagram', { code: 'codigo-secreto-123', state })
    await complete(u, 'instagram', { code: 'codigo-secreto-123', state, nonce })
    expect(logs.join('\n')).not.toContain('codigo-secreto-123')
    expect(logs.join('\n')).not.toContain(IG_TOKEN)
  })
})

describe('desconectar e Meta', () => {
  async function connected() {
    const u = await signUp()
    await own(u, 'instagram', 'ogabarbosa')
    fakes.state.igUsername = 'ogabarbosa'
    expect((await connect(u)).status).toBe(200)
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

  it('data-deletion guarda o código, anonimiza a conexão e a URL de status responde', async () => {
    const u = await connected()
    const good = signRequestForTest({ algorithm: 'HMAC-SHA256', user_id: 'asid-ogabarbosa' }, META_SECRET)
    const res = await app.request(`${API}/v1/connections/instagram/data-deletion`, form(good))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(typeof body.confirmation_code).toBe('string')
    expect(body.url).toBe(`${API}/v1/connections/instagram/data-deletion/${body.confirmation_code}`)
    const [row] = await adminSql`
      select username, display_name, app_scoped_user_id, scopes, revoked_reason, status
      from platform_connection where company_id = ${u.companyId}`
    expect(row).toMatchObject({ username: null, display_name: null, app_scoped_user_id: null, revoked_reason: 'data_deletion', status: 'revoked' })
    expect(row!.scopes).toEqual([])
    const status = await app.request(body.url)
    expect(status.status).toBe(200)
    expect(await status.json()).toMatchObject({ confirmation_code: body.confirmation_code, status: 'completed' })
    expect((await app.request(`${API}/v1/connections/instagram/data-deletion/nao-existe`)).status).toBe(404)
  })
})

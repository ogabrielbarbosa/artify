import { createHmac, randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers, makePlatformAdmin, creatorFor } from '@repo/db/testing'
import { createApp } from '../src/app.js'
import { createJobsPort } from '@repo/jobs'

const SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:55321'
// Chave anon da stack local (`supabase status -o env`); é pública e igual em toda instalação.
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'

// Segredo HS256 da stack local (`supabase status -o env`, JWT_SECRET); padrão do CLI.
const SUPABASE_JWT_SECRET =
  process.env.SUPABASE_JWT_SECRET ?? 'super-secret-jwt-token-with-at-least-32-characters-long'

/** JWT HS256 assinado à mão, para cenários que o GoTrue não emite (expirado, segredo errado). */
function signJwt(payload: Record<string, unknown>, secret: string): string {
  const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url')
  const unsigned = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}`
  return `${unsigned}.${createHmac('sha256', secret).update(unsigned).digest('base64url')}`
}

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
  // Estas rotas não enfileiram; o enqueue só existe para montar o app.
  app = createApp({ sql, supabase, jobs: createJobsPort({ sql, enqueue: async () => {} }) })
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

  // Controle dos dois testes seguintes: com o segredo certo e exp no futuro o token passa,
  // então o 401 deles vem de exp/assinatura, não de um token mal montado.
  it('token assinado à mão com o segredo local e não expirado → 200', async () => {
    const now = Math.floor(Date.now() / 1000)
    const token = signJwt(
      { sub: a.userId, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600 },
      SUPABASE_JWT_SECRET,
    )
    const res = await get('/v1/me', { authorization: `Bearer ${token}` })
    expect(res.status).toBe(200)
  })

  // Review Focus 3: token emitido para um cliente OAuth (MCP) não serve no /v1, que é só do web.
  it('/v1/me com JWT que tem client_id → 401', async () => {
    const now = Math.floor(Date.now() / 1000)
    const token = signJwt(
      { sub: a.userId, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600, client_id: randomUUID() },
      SUPABASE_JWT_SECRET,
    )
    const res = await get('/v1/me', { authorization: `Bearer ${token}` })
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'unauthorized' })
  })

  it('GET /v1/me com token expirado → 401', async () => {
    const now = Math.floor(Date.now() / 1000)
    const token = signJwt(
      { sub: a.userId, role: 'authenticated', aud: 'authenticated', iat: now - 7200, exp: now - 3600 },
      SUPABASE_JWT_SECRET,
    )
    const res = await get('/v1/me', { authorization: `Bearer ${token}` })
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'unauthorized' })
  })

  it('GET /v1/me com token assinado por outro segredo → 401', async () => {
    const now = Math.floor(Date.now() / 1000)
    const token = signJwt(
      { sub: a.userId, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600 },
      'outro-segredo-qualquer-com-pelo-menos-32-caracteres',
    )
    const res = await get('/v1/me', { authorization: `Bearer ${token}` })
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'unauthorized' })
  })

  it('qualquer outra rota /v1/* sem token → 401 (só health é pública)', async () => {
    const res = await get('/v1/rota-que-nao-existe')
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
    expect(body.ownAccount).toBeNull()
    expect(body.hasConnection).toBe(false)
  })

  it('GET /v1/me: LinkedIn conectado antes de achar o perfil → hasConnection sem ownAccount', async () => {
    const u = await signUp('Só conexão')
    await adminSql`
      insert into platform_connection (company_id, platform, account_id, external_user_id, profile_status,
        token_ciphertext, token_key_id, origin)
      values (${u.companyId}, 'linkedin', null, 'sub-me', 'searching', 'v1.k.iv.ct.tag', 'k', 'web')`
    const body = await (await get('/v1/me', bearer(u))).json()
    expect(body).toMatchObject({ ownAccount: null, hasConnection: true })
  })

  it('GET /v1/me inclui ownAccount', async () => {
    // Um rival na mesma company não conta como conta própria.
    await adminSql`
      insert into public.account (company_id, creator_id, kind, handle, origin)
      values (${b.companyId}, ${await creatorFor(b.companyId, 'rival')}, 'rival', 'rival.da.b', 'web')
    `
    const [own] = await adminSql<{ id: string }[]>`
      insert into public.account (company_id, creator_id, kind, handle, status, origin)
      values (${b.companyId}, ${await creatorFor(b.companyId, 'own')}, 'own', 'conta.da.b', 'not_found', 'web')
      returning id
    `
    const res = await get('/v1/me', bearer(b))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ownAccount).toEqual({ id: own!.id, handle: 'conta.da.b', status: 'not_found' })

    // O superadmin dentro da company vê a conta própria dela; a dele não tem.
    const mine = await (await get('/v1/me', bearer(admin))).json()
    expect(mine.ownAccount).toBeNull()
  })

  it('GET /v1/me: com contas próprias em duas redes, ownAccount é sempre a mais antiga', async () => {
    const u = await signUp('Duas redes')
    const target = u.companyId
    // O recente entra primeiro (ordem física), o antigo depois: sem ORDER BY a escolha seria a do heap.
    await adminSql`
      insert into public.account (company_id, creator_id, platform, kind, handle, origin, created_at)
      values (${target}, ${await creatorFor(target, 'own')}, 'linkedin', 'own', 'li-recente', 'web', now())`
    await adminSql`
      insert into public.account (company_id, creator_id, platform, kind, handle, origin, created_at)
      values (${target}, ${await creatorFor(target, 'own')}, 'instagram', 'own', 'ig-antiga', 'web', now() - interval '1 day')`
    const body = await (await get('/v1/me', bearer(u))).json()
    expect(body.ownAccount).toMatchObject({ handle: 'ig-antiga' })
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
    expect(body.ownAccount).toMatchObject({ handle: 'conta.da.b', status: 'not_found' })

    // Leitura não entra no log (as leituras pelo Supabase também não entram).
    const logs = await adminSql`
      select action from public.admin_access_log
      where admin_profile_id = ${admin.userId} and company_id = ${b.companyId}
    `
    expect(logs).toEqual([])
  })

  it('superadmin atuando: requisição que não é GET entra no admin_access_log', async () => {
    const id = '00000000-0000-4000-8000-000000000001'
    const res = await app.request(`/v1/accounts/${id}`, {
      method: 'DELETE',
      headers: { ...bearer(admin), 'x-company-id': b.companyId },
    })
    // A conta não existe; o que importa é que a ação foi registrada.
    expect(res.status).not.toBe(403)
    const logs = await adminSql`
      select action from public.admin_access_log
      where admin_profile_id = ${admin.userId} and company_id = ${b.companyId}
    `
    expect(logs.map((l) => l.action)).toEqual([`DELETE /v1/accounts/${id}`])
  })

  it('OPTIONS /v1/accounts com Origin do web → headers de CORS', async () => {
    const res = await app.request('/v1/accounts', {
      method: 'OPTIONS',
      headers: {
        origin: 'http://localhost:3000',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization, content-type, x-company-id',
      },
    })
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:3000')
    const allowed = res.headers.get('access-control-allow-headers')!.toLowerCase().split(/,\s*/)
    expect(allowed).toEqual(expect.arrayContaining(['authorization', 'content-type', 'x-company-id']))
    expect(res.headers.get('access-control-allow-methods')).toMatch(/PATCH/)

    // Resposta de verdade também leva o header; outra origem não.
    const me = await get('/v1/me', { ...bearer(a), origin: 'http://localhost:3000' })
    expect(me.headers.get('access-control-allow-origin')).toBe('http://localhost:3000')
    const evil = await get('/v1/me', { ...bearer(a), origin: 'https://evil.example' })
    expect(evil.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('extensionOrigins: libera a origem da extensão e o header x-client; outra extensão não', async () => {
    const ext = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop'
    const custom = createApp({
      sql,
      supabase,
      jobs: createJobsPort({ sql, enqueue: async () => {} }),
      extensionOrigins: [ext],
    })
    const pre = await custom.request('/v1/accounts', {
      method: 'OPTIONS',
      headers: {
        origin: ext,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization, content-type, x-company-id, x-client',
      },
    })
    expect(pre.headers.get('access-control-allow-origin')).toBe(ext)
    const allowed = pre.headers.get('access-control-allow-headers')!.toLowerCase().split(/,\s*/)
    expect(allowed).toContain('x-client')
    // O web segue liberado (padrão) e outra extensão não.
    const web = await custom.request('/v1/me', { headers: { ...bearer(a), origin: 'http://localhost:3000' } })
    expect(web.headers.get('access-control-allow-origin')).toBe('http://localhost:3000')
    const other = await custom.request('/v1/me', {
      headers: { ...bearer(a), origin: 'chrome-extension://pppppppppppppppppppppppppppppppp' },
    })
    expect(other.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('401 sem token para o Origin do web leva o header de CORS (o navegador precisa ler o 401)', async () => {
    const res = await get('/v1/me', { origin: 'http://localhost:3000' })
    expect(res.status).toBe(401)
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:3000')
  })

  it('WEB_ORIGIN com várias origens: libera cada uma e recusa as outras', async () => {
    const custom = createApp({
      sql,
      supabase,
      jobs: createJobsPort({ sql, enqueue: async () => {} }),
      webOrigins: ['https://app.exemplo.com', 'https://web-git-x.vercel.app'],
    })
    const preflight = (origin: string) =>
      custom.request('/v1/me', { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'GET' } })
    for (const origin of ['https://app.exemplo.com', 'https://web-git-x.vercel.app']) {
      expect((await preflight(origin)).headers.get('access-control-allow-origin')).toBe(origin)
    }
    expect((await preflight('http://localhost:3000')).headers.get('access-control-allow-origin')).toBeNull()
    expect((await preflight('https://evil.example')).headers.get('access-control-allow-origin')).toBeNull()
  })

  it('POST /v1/admin/enter de superadmin → 200 e log; de usuário comum com company alheia → 403', async () => {
    const res = await app.request('/v1/admin/enter', {
      method: 'POST',
      headers: { ...bearer(admin), 'x-company-id': a.companyId },
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ companyId: a.companyId, actingAsAdmin: true })
    const logs = await adminSql`
      select action from public.admin_access_log
      where admin_profile_id = ${admin.userId} and company_id = ${a.companyId}
    `
    expect(logs.map((l) => l.action)).toEqual(['POST /v1/admin/enter'])

    const denied = await app.request('/v1/admin/enter', {
      method: 'POST',
      headers: { ...bearer(b), 'x-company-id': a.companyId },
    })
    expect(denied.status).toBe(403)
    expect(await denied.json()).toEqual({ error: 'forbidden' })
  })
})

// Fluxo OAuth real contra o Supabase local, sem navegador: cadastro, registro
// dinâmico do cliente, authorize com PKCE, aprovação pela API de consentimento
// (a mesma que a tela /oauth/consentimento usa) e troca do code pelo token.
// Reutilizado pelos testes de protocolo e pelas tasks seguintes.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { adminSql } from '@repo/db/testing'

export const SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:55321'
// Chave anon da stack local (`supabase status -o env`); é pública e igual em toda instalação.
export const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
export const AUTH_URL = `${SUPABASE_URL}/auth/v1`

export function supabaseClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
}

export type TestUser = {
  userId: string
  companyId: string
  email: string
  password: string
  /** Token de sessão do web (sem `client_id`). */
  sessionToken: string
  /** Cliente logado como o usuário (consentimento). */
  supabase: SupabaseClient
}

/** Cadastro real pelo GoTrue: o trigger cria profile, company e owner. Guarde o id em `created`. */
export async function signUpUser(companyName: string, created: string[]): Promise<TestUser> {
  const email = `mcp-${randomUUID()}@teste.dev`
  const password = `senha-${randomUUID()}`
  const supabase = supabaseClient()
  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { company_name: companyName } } })
  if (error) throw error
  if (!data.user || !data.session) throw new Error('signUp sem sessão: confirmação de e-mail ligada?')
  created.push(data.user.id)
  const [row] = await adminSql<{ company_id: string }[]>`
    select company_id from public.company_user where profile_id = ${data.user.id} and role = 'owner'
  `
  if (!row) throw new Error(`cadastro não criou company para ${data.user.id}`)
  return {
    userId: data.user.id,
    companyId: row.company_id,
    email,
    password,
    sessionToken: data.session.access_token,
    supabase,
  }
}

export type RegisteredClient = { clientId: string; redirectUri: string }

/** Clientes registrados nos testes; `deleteOAuthClients` apaga no `afterAll`. */
export const registeredClients: string[] = []

export async function deleteOAuthClients(): Promise<void> {
  const ids = registeredClients.splice(0)
  if (ids.length) await adminSql`delete from auth.oauth_clients where id in ${adminSql(ids)}`
}

/** Registro dinâmico (RFC 7591) de um cliente público, como o ChatGPT/Claude fazem. */
export async function registerClient(clientName: string, redirectUri = 'http://localhost:9876/callback'): Promise<RegisteredClient> {
  const res = await fetch(`${AUTH_URL}/oauth/clients/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: clientName,
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    }),
  })
  if (!res.ok) throw new Error(`registro dinâmico falhou: ${res.status} ${await res.text()}`)
  const body = (await res.json()) as { client_id: string }
  registeredClients.push(body.client_id)
  return { clientId: body.client_id, redirectUri }
}

export function pkce() {
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}

/** `GET /oauth/authorize`: o Supabase redireciona para a tela de consentimento com `authorization_id`. */
export async function startAuthorization(client: RegisteredClient, challenge: string, state = 'estado-teste') {
  const url = new URL(`${AUTH_URL}/oauth/authorize`)
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: client.clientId,
    redirect_uri: client.redirectUri,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    scope: 'email',
  }).toString()
  const res = await fetch(url, { redirect: 'manual' })
  const location = res.headers.get('location')
  if (res.status !== 302 || !location) throw new Error(`authorize sem redirect: ${res.status} ${await res.text()}`)
  const authorizationId = new URL(location).searchParams.get('authorization_id')
  if (!authorizationId) throw new Error(`authorize sem authorization_id: ${location}`)
  return { authorizationId, consentUrl: location }
}

export async function exchangeCode(client: RegisteredClient, code: string, verifier: string) {
  const res = await fetch(`${AUTH_URL}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: client.redirectUri,
      code_verifier: verifier,
      client_id: client.clientId,
    }),
  })
  if (!res.ok) throw new Error(`token falhou: ${res.status} ${await res.text()}`)
  return (await res.json()) as { access_token: string; refresh_token: string; expires_in: number }
}

/** Token OAuth de verdade para `user`, emitido para um cliente recém-registrado. */
export async function oauthToken(user: Pick<TestUser, 'supabase'>, clientName = 'Cliente de Teste'): Promise<{ accessToken: string; clientId: string }> {
  const client = await registerClient(clientName)
  const { verifier, challenge } = pkce()
  const { authorizationId } = await startAuthorization(client, challenge)
  // Como a tela: ler os detalhes associa o pedido ao usuário logado; só então a aprovação vale.
  const details = await user.supabase.auth.oauth.getAuthorizationDetails(authorizationId)
  if (details.error) throw details.error
  const { data, error } = await user.supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
  if (error || !data) throw error ?? new Error('approveAuthorization sem dados')
  const code = new URL(data.redirect_url).searchParams.get('code')
  if (!code) throw new Error(`aprovação sem code: ${data.redirect_url}`)
  const token = await exchangeCode(client, code, verifier)
  return { accessToken: token.access_token, clientId: client.clientId }
}

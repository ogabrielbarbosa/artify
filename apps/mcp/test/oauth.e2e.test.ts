// Gate do plano: um cliente MCP de verdade (o do SDK oficial, com o OAuth dele)
// conecta do zero no `apps/mcp`: 401 → metadata → registro dinâmico no Supabase
// local → authorize com PKCE → login e consentimento na tela do `apps/web`
// (Playwright) → code → token → tools/call get_workspace.
import { chromium, type Browser, type Page } from '@playwright/test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
// O app da api em processo, para provar que o token do MCP não serve no /v1 (Review Focus 3).
import { createApp as createApiApp } from '@repo/api/dist/app.js'
import { createSql, type Sql } from '@repo/db'
import { createJobsPort } from '@repo/jobs'
import { adminSql, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { registeredClients, deleteOAuthClients, signUpUser, supabaseClient, type TestUser } from './helpers/oauth.js'
import { ensureWeb, MCP_URL, startMcp, WEB_URL } from './helpers/servers.js'

const CALLBACK = 'http://localhost:9876/callback'

/** Cliente OAuth em memória, como o de um app MCP (ChatGPT/Claude) faria. */
class MemoryProvider implements OAuthClientProvider {
  info: OAuthClientInformationMixed | undefined
  saved: OAuthTokens | undefined
  verifier = ''
  authorizationUrl: URL | undefined
  constructor(private readonly name: string) {}
  get redirectUrl() {
    return CALLBACK
  }
  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: this.name,
      redirect_uris: [CALLBACK],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }
  }
  state() {
    return 'estado-e2e'
  }
  clientInformation() {
    return this.info
  }
  saveClientInformation(info: OAuthClientInformationMixed) {
    this.info = info
    registeredClients.push(info.client_id)
  }
  tokens() {
    return this.saved
  }
  saveTokens(tokens: OAuthTokens) {
    this.saved = tokens
  }
  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url
  }
  saveCodeVerifier(v: string) {
    this.verifier = v
  }
  codeVerifier() {
    return this.verifier
  }
}

let sql: Sql
let browser: Browser
let stopMcp: () => Promise<void>
let stopWeb: () => Promise<void>
const created: string[] = []

beforeAll(async () => {
  sql = createSql(databaseUrl)
  stopMcp = await startMcp(sql)
  stopWeb = await ensureWeb()
  browser = await chromium.launch()
}, 180_000)

afterAll(async () => {
  await browser?.close()
  await stopWeb?.()
  await stopMcp?.()
  await deleteOAuthClients()
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

/** Começa a conexão: o SDK recebe 401, descobre tudo, registra o cliente e pede para abrir o navegador. */
async function startConnection(provider: MemoryProvider) {
  const transport = new StreamableHTTPClientTransport(new URL(`${MCP_URL}/mcp`), { authProvider: provider })
  const client = new Client({ name: provider.clientMetadata.client_name!, version: '1.0.0' })
  await expect(client.connect(transport)).rejects.toThrow(/Unauthorized/i)
  expect(provider.info?.client_id).toBeTruthy()
  expect(provider.authorizationUrl?.href).toMatch(/\/auth\/v1\/oauth\/authorize\?/)
  expect(provider.authorizationUrl!.searchParams.get('code_challenge_method')).toBe('S256')
  return transport
}

/** Abre o authorize no navegador, faz login na tela do web e chega ao consentimento. Devolve onde o callback cai. */
async function loginAndReachConsent(page: Page, provider: MemoryProvider, user: TestUser) {
  let callback: URL | undefined
  await page.route(`${CALLBACK}**`, async (route) => {
    callback = new URL(route.request().url())
    await route.fulfill({ status: 200, contentType: 'text/plain', body: 'ok' })
  })
  await page.goto(provider.authorizationUrl!.href)
  // Sem sessão: o consentimento manda ao login com o next preservando o authorization_id.
  await page.waitForURL((u) => u.pathname === '/login')
  expect(new URL(page.url()).searchParams.get('next')).toMatch(/^\/oauth\/consentimento\?authorization_id=/)
  await page.getByLabel('E-mail').fill(user.email)
  await page.getByLabel('Senha', { exact: true }).fill(user.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL((u) => u.pathname === '/oauth/consentimento')
  await expect.poll(() => page.getByRole('heading', { name: 'E2E Claude quer acessar sua conta' }).count()).toBe(1)
  await expect.poll(() => page.getByText(user.email).count()).toBeGreaterThan(0)
  return () => callback
}

describe('OAuth de ponta a ponta', () => {
  it('registro dinâmico → authorize com PKCE → login → consentimento Permitir → code → token → tools/call get_workspace', async () => {
    const user = await signUpUser('Company do E2E', created)
    const provider = new MemoryProvider('E2E Claude')
    const transport = await startConnection(provider)

    const page = await browser.newPage({ baseURL: WEB_URL })
    const callback = await loginAndReachConsent(page, provider, user)
    await page.getByRole('button', { name: 'Permitir' }).click()
    await expect.poll(() => callback()?.searchParams.get('code') ?? null, { timeout: 15_000 }).not.toBeNull()
    expect(callback()!.searchParams.get('state')).toBe('estado-e2e')
    await page.close()

    await transport.finishAuth(callback()!.searchParams.get('code')!)
    expect(provider.saved?.access_token).toBeTruthy()

    const client = new Client({ name: 'E2E Claude', version: '1.0.0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(`${MCP_URL}/mcp`), { authProvider: provider }))
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name)).toContain('get_workspace')
    const res = await client.callTool({ name: 'get_workspace', arguments: {} })
    expect(res.isError).toBeFalsy()
    expect(res.structuredContent).toMatchObject({ company: { id: user.companyId, name: 'Company do E2E' } })
    await client.close()

    const claims = JSON.parse(Buffer.from(provider.saved!.access_token.split('.')[1]!, 'base64url').toString())
    expect(claims).toMatchObject({ sub: user.userId, client_id: provider.info!.client_id })

    // O mesmo token não vale no /v1 do web; o token de sessão do web vale (controle).
    const api = createApiApp({ sql, supabase: supabaseClient(), jobs: createJobsPort({ sql, enqueue: async () => {} }) })
    const me = (token: string) => api.request('/v1/me', { headers: { authorization: `Bearer ${token}` } })
    expect((await me(provider.saved!.access_token)).status).toBe(401)
    expect((await me(user.sessionToken)).status).toBe(200)
  })

  it('a tela de consentimento não pode ir num iframe', async () => {
    const res = await fetch(`${WEB_URL}/oauth/consentimento?authorization_id=qualquer`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(res.headers.get('x-frame-options')).toBe('DENY')
  })

  it('Negar no consentimento devolve error=access_denied ao redirect_uri', async () => {
    const user = await signUpUser('Company que Nega', created)
    const provider = new MemoryProvider('E2E Claude')
    await startConnection(provider)

    const page = await browser.newPage({ baseURL: WEB_URL })
    const callback = await loginAndReachConsent(page, provider, user)
    await page.getByRole('button', { name: 'Negar' }).click()
    await expect.poll(() => callback()?.searchParams.get('error') ?? null, { timeout: 15_000 }).toBe('access_denied')
    expect(callback()!.searchParams.get('code')).toBeNull()
    await page.close()
  })
})

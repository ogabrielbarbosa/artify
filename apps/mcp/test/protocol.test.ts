// Protocolo MCP contra o app em memória (`app.request`), com tokens reais do Supabase local.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers, makePlatformAdmin } from '@repo/db/testing'
import { createJobsPort } from '@repo/jobs'
import { createMcpApp } from '../src/app.js'
import { grantsClientName } from '../src/auth.js'
import {
  deleteOAuthClients,
  oauthToken,
  signUpUser,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  supabaseClient,
  type TestUser,
} from './helpers/oauth.js'

const PUBLIC_URL = 'http://localhost:8788'

let sql: Sql
let app: ReturnType<typeof createMcpApp>
let user: TestUser
let token: { accessToken: string; clientId: string }
const created: string[] = []

beforeAll(async () => {
  sql = createSql(databaseUrl)
  app = createMcpApp({
    sql,
    supabase: supabaseClient(),
    // get_workspace não enfileira; o enqueue só existe para montar o app.
    jobs: createJobsPort({ sql, enqueue: async () => {} }),
    publicUrl: PUBLIC_URL,
    supabaseUrl: SUPABASE_URL,
    clientName: grantsClientName(SUPABASE_URL, SUPABASE_ANON_KEY),
  })
  user = await signUpUser('Estúdio do Protocolo', created)
  token = await oauthToken(user, 'Claude')
})

afterAll(async () => {
  await deleteOAuthClients()
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

/** fetch do SDK roteado para o app em memória, com o `Host` que a rede mandaria (o transporte confere). */
const inMemoryFetch: typeof fetch = async (input, init) => {
  const req = new Request(input instanceof Request ? input : String(input), init)
  req.headers.set('host', new URL(req.url).host)
  return app.request(req)
}

async function connect(accessToken: string) {
  const client = new Client({ name: 'teste-protocolo', version: '0.0.0' })
  const transport = new StreamableHTTPClientTransport(new URL(`${PUBLIC_URL}/mcp`), {
    fetch: inMemoryFetch,
    requestInit: { headers: { authorization: `Bearer ${accessToken}` } },
  })
  await client.connect(transport)
  return client
}

const initialize = (headers: Record<string, string>) =>
  app.request(`${PUBLIC_URL}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } },
    }),
  })

describe('apps/mcp — protocolo', () => {
  it('POST /mcp sem token → 401 com WWW-Authenticate apontando o resource_metadata', async () => {
    const res = await initialize({})
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="${PUBLIC_URL}/.well-known/oauth-protected-resource"`,
    )
    for (const method of ['GET', 'DELETE']) {
      const r = await app.request(`${PUBLIC_URL}/mcp`, { method })
      expect(r.status).toBe(401)
      expect(r.headers.get('www-authenticate')).toContain('resource_metadata=')
    }
  })

  it('GET /.well-known/oauth-protected-resource descreve o recurso e o authorization server', async () => {
    for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
      const res = await app.request(`${PUBLIC_URL}${path}`)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({
        resource: `${PUBLIC_URL}/mcp`,
        authorization_servers: [`${SUPABASE_URL}/auth/v1`],
        bearer_methods_supported: ['header'],
      })
    }
  })

  it('token de sessão do web (sem client_id) → 401 no /mcp', async () => {
    const res = await initialize({ authorization: `Bearer ${user.sessionToken}` })
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toContain('error="invalid_token"')
    const lixo = await initialize({ authorization: 'Bearer abc.def.ghi' })
    expect(lixo.status).toBe(401)
  })

  it('tools/list com token devolve get_workspace com descrição, inputSchema e outputSchema', async () => {
    const client = await connect(token.accessToken)
    const { tools } = await client.listTools()
    const tool = tools.find((t) => t.name === 'get_workspace')
    expect(tool).toBeDefined()
    expect(tool!.description).toMatch(/início da conversa/)
    expect(tool!.inputSchema).toMatchObject({ type: 'object', properties: { company: { type: 'string' } } })
    expect(tool!.outputSchema).toMatchObject({ type: 'object' })
    expect(tool!.outputSchema!.properties).toHaveProperty('pipeline')
    expect(tool!.annotations).toMatchObject({ readOnlyHint: true })
    await client.close()
  })

  it('tools/list tem as tools de leitura; list_companies só para o superadmin', async () => {
    const client = await connect(token.accessToken)
    const names = (await client.listTools()).tools.map((t) => t.name)
    for (const name of ['get_workspace', 'list_accounts', 'get_account_overview', 'list_posts', 'get_post', 'search_posts', 'top_outliers']) {
      expect(names).toContain(name)
    }
    expect(names).not.toContain('list_companies')
    // Escondida = inexistente para quem não é superadmin.
    await expect(client.callTool({ name: 'list_companies', arguments: {} })).rejects.toThrow(/não existe/)
    await client.close()

    const admin = await signUpUser('Estúdio do Superadmin', created)
    await makePlatformAdmin(admin.userId)
    const adminClient = await connect((await oauthToken(admin, 'Claude')).accessToken)
    const { tools } = await adminClient.listTools()
    expect(tools.map((t) => t.name)).toContain('list_companies')
    const res = await adminClient.callTool({ name: 'list_companies', arguments: { query: 'Estúdio do Protocolo' } })
    expect(res.isError).toBeFalsy()
    expect((res.structuredContent as { companies: { id: string }[] }).companies.map((c) => c.id)).toContain(user.companyId)
    await adminClient.close()
  })

  it('tools/call get_workspace devolve resumo em texto e structuredContent válido', async () => {
    const client = await connect(token.accessToken)
    const res = await client.callTool({ name: 'get_workspace', arguments: {} })
    expect(res.isError).toBeFalsy()
    const content = res.content as { type: string; text: string }[]
    expect(content[0]!.type).toBe('text')
    expect(content[0]!.text).toContain('Estúdio do Protocolo')
    expect(res.structuredContent).toMatchObject({
      company: { id: user.companyId, name: 'Estúdio do Protocolo' },
      pipeline: { idea: 0, script: 0, ready: 0, published: 0 },
    })
    await client.close()
  })

  it('tools/call com argumento inválido → isError invalid_body', async () => {
    const client = await connect(token.accessToken)
    const res = await client.callTool({ name: 'get_workspace', arguments: { company: 42 } })
    expect(res.isError).toBe(true)
    expect(res.structuredContent).toMatchObject({ code: 'invalid_body' })
    await client.close()
  })

  it('token válido com Host de outro domínio (DNS rebinding) → rejeitado', async () => {
    const res = await initialize({ authorization: `Bearer ${token.accessToken}`, host: 'evil.example' })
    expect([400, 403]).toContain(res.status)
    const ok = await initialize({ authorization: `Bearer ${token.accessToken}`, host: 'localhost:8788' })
    expect(ok.status).toBe(200)
  })

  it('GET /mcp com token → 405 (servidor sem estado, sem stream do servidor)', async () => {
    const res = await app.request(`${PUBLIC_URL}/mcp`, {
      method: 'GET',
      headers: { authorization: `Bearer ${token.accessToken}`, accept: 'text/event-stream' },
    })
    expect(res.status).toBe(405)
  })
})

describe('apps/mcp — prompts e recursos', () => {
  it('prompts/list traz os 7 prompts com os argumentos declarados', async () => {
    const client = await connect(token.accessToken)
    const { prompts } = await client.listPrompts()
    expect(prompts.map((p) => p.name)).toEqual([
      'gerar_ideias',
      'escrever_roteiro_reel',
      'escrever_carrossel',
      'analisar_meu_conteudo',
      'analisar_rivais',
      'pesquisa_do_dia',
      'descobrir_rivais',
    ])
    const reel = prompts.find((p) => p.name === 'escrever_roteiro_reel')!
    expect(reel.description).toMatch(/roteiro/)
    expect(reel.arguments).toEqual([expect.objectContaining({ name: 'card_id', required: true })])
    expect(prompts.find((p) => p.name === 'gerar_ideias')!.arguments!.map((a) => a.name)).toEqual([
      'fonte',
      'quantidade',
      'formato',
    ])
    await client.close()
  })

  it('prompts/get rende o texto com os argumentos; obrigatório ausente ou valor inválido → erro', async () => {
    const client = await connect(token.accessToken)
    const res = await client.getPrompt({ name: 'escrever_roteiro_reel', arguments: { card_id: 'card-abc' } })
    expect(res.messages).toHaveLength(1)
    expect(res.messages[0]!.role).toBe('user')
    const text = (res.messages[0]!.content as { type: string; text: string }).text
    expect(text).toContain('`card-abc`')
    expect(text).toMatch(/Fórmula de hook em 3 passos/)
    expect(text.indexOf('`get_workspace`')).toBeLessThan(text.indexOf('`get_pipeline_card`'))

    const ideias = await client.getPrompt({ name: 'gerar_ideias', arguments: { quantidade: '3' } })
    expect((ideias.messages[0]!.content as { text: string }).text).toMatch(/\b3 ideias\b/)

    await expect(client.getPrompt({ name: 'escrever_roteiro_reel', arguments: {} })).rejects.toThrow(/card_id/)
    await expect(client.getPrompt({ name: 'gerar_ideias', arguments: { quantidade: 'muitas' } })).rejects.toThrow(
      /quantidade/,
    )
    await expect(client.getPrompt({ name: 'nao_existe' })).rejects.toThrow(/não existe/)
    await client.close()
  })

  it('resources/list traz os 5 recursos e autor://workspace devolve JSON do workspace', async () => {
    const client = await connect(token.accessToken)
    const { resources } = await client.listResources()
    expect(resources.map((r) => [r.uri, r.mimeType])).toEqual([
      ['autor://workspace', 'application/json'],
      ['autor://frameworks/hook', 'text/markdown'],
      ['autor://frameworks/roteiro', 'text/markdown'],
      ['autor://frameworks/carrossel', 'text/markdown'],
      ['autor://frameworks/checklist', 'text/markdown'],
    ])

    const ws = await client.readResource({ uri: 'autor://workspace' })
    const wsContent = ws.contents[0] as { uri: string; mimeType: string; text: string }
    expect(wsContent).toMatchObject({ uri: 'autor://workspace', mimeType: 'application/json' })
    expect(JSON.parse(wsContent.text)).toMatchObject({
      company: { id: user.companyId, name: 'Estúdio do Protocolo' },
    })

    const hook = await client.readResource({ uri: 'autor://frameworks/hook' })
    expect(hook.contents[0]).toMatchObject({ uri: 'autor://frameworks/hook', mimeType: 'text/markdown' })
    expect((hook.contents[0] as { text: string }).text).toMatch(/4 erros de hook/)

    await expect(client.readResource({ uri: 'autor://frameworks/nada' })).rejects.toThrow(/não existe/)
    await client.close()
  })
})

describe('apps/mcp — nome do cliente', () => {
  it('cache: "não achou" fica guardado e o mais antigo sai quando passa do limite', async () => {
    const lookup = grantsClientName(SUPABASE_URL, SUPABASE_ANON_KEY, { maxEntries: 2 })
    const calls: string[] = []
    const realFetch = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(String(input))
      return realFetch(input, init)
    }) as typeof fetch
    try {
      expect(await lookup(token.accessToken, 'cliente-inexistente')).toBeNull()
      expect(await lookup(token.accessToken, 'cliente-inexistente')).toBeNull()
      expect(calls).toHaveLength(1)
      await lookup(token.accessToken, token.clientId)
      await lookup(token.accessToken, 'outro-inexistente') // passa do limite: sai o mais antigo
      await lookup(token.accessToken, 'cliente-inexistente')
      expect(calls).toHaveLength(4)
    } finally {
      globalThis.fetch = realFetch
    }
  })

  it('com o cabeçalho mcp-client-name, não consulta o registro OAuth', async () => {
    let lookups = 0
    const local = createMcpApp({
      sql,
      supabase: supabaseClient(),
      jobs: createJobsPort({ sql, enqueue: async () => {} }),
      publicUrl: PUBLIC_URL,
      supabaseUrl: SUPABASE_URL,
      clientName: async () => {
        lookups++
        return 'Registro'
      },
    })
    const call = (headers: Record<string, string>) =>
      local.request(`${PUBLIC_URL}/mcp`, {
        method: 'POST',
        headers: {
          host: 'localhost:8788',
          authorization: `Bearer ${token.accessToken}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...headers,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      })
    expect((await call({ 'mcp-client-name': 'ChatGPT' })).status).toBe(200)
    expect(lookups).toBe(0)
    expect((await call({})).status).toBe(200)
    expect(lookups).toBe(1)
  })

  it('lê o client_name do registro OAuth com o próprio token', async () => {
    const lookup = grantsClientName(SUPABASE_URL, SUPABASE_ANON_KEY)
    expect(await lookup(token.accessToken, token.clientId)).toBe('Claude')
  })
})

// Protocolo MCP contra o app em memória (`app.request`), com tokens reais do Supabase local.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers, makePlatformAdmin } from '@repo/db/testing'
import { TOOLS } from '@repo/core/mcp'
import { createJobsPort } from '@repo/jobs'
import { createMcpApp, MCP_BODY_LIMIT_BYTES } from '../src/app.js'
import { activeSession, grantsClientName } from '../src/auth.js'
import {
  deleteOAuthClients,
  oauthToken,
  signUpUser,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  supabaseClient,
  type TestUser,
} from './helpers/oauth.js'
import { seedCompany, unitVector, type SeededCompany } from './helpers/seed.js'
import { listenMcp, mcpClient } from './helpers/servers.js'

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
    expect(res._meta).toMatchObject({ code: 'invalid_body' })
    await client.close()
  })

  it('erro de tool com o client do SDK depois do listTools → isError com o código no texto, sem lançar', async () => {
    const client = await connect(token.accessToken)
    // Com os outputSchema guardados, o SDK valida o structuredContent mesmo em isError: o erro não pode trazê-lo.
    await client.listTools()
    const missing = await client.callTool({ name: 'get_post', arguments: { post_id: crypto.randomUUID() } })
    expect(missing.isError).toBe(true)
    expect(missing.structuredContent).toBeUndefined()
    expect((missing.content as { text: string }[])[0]!.text).toMatch(/^\[not_found\] /)
    expect(missing._meta).toMatchObject({ code: 'not_found' })

    const invalid = await client.callTool({ name: 'get_workspace', arguments: { company: 42 } })
    expect((invalid.content as { text: string }[])[0]!.text).toMatch(/^\[invalid_body\] .*company/)

    // Duas companies → company_required com as opções no texto e em _meta.
    const [second] = await adminSql<{ id: string }[]>`insert into public.company (name) values ('Segunda do Protocolo') returning id`
    try {
      await adminSql`insert into public.company_user (company_id, profile_id, role) values (${second!.id}, ${user.userId}, 'owner')`
      const ambiguous = await client.callTool({ name: 'get_workspace', arguments: {} })
      expect(ambiguous.isError).toBe(true)
      expect(ambiguous.structuredContent).toBeUndefined()
      const text = (ambiguous.content as { text: string }[])[0]!.text
      expect(text).toMatch(/^\[company_required\] /)
      expect(text).toContain(`Segunda do Protocolo: ${second!.id}`)
      expect(text).toContain(user.companyId)
      expect(ambiguous._meta).toMatchObject({ code: 'company_required', options: expect.arrayContaining([expect.objectContaining({ id: second!.id })]) })
    } finally {
      await adminSql`delete from public.company where id = ${second!.id}`
    }
    await client.close()
  })

  it('token válido com Host de outro domínio (DNS rebinding) → rejeitado', async () => {
    const res = await initialize({ authorization: `Bearer ${token.accessToken}`, host: 'evil.example' })
    expect([400, 403]).toContain(res.status)
    const ok = await initialize({ authorization: `Bearer ${token.accessToken}`, host: 'localhost:8788' })
    expect(ok.status).toBe(200)
  })

  it('initialize devolve o logo do conector (serverInfo.icons na URL pública)', async () => {
    const res = await initialize({ authorization: `Bearer ${token.accessToken}`, host: 'localhost:8788' })
    const body = (await res.json()) as { result: { serverInfo: { name: string; icons: { src: string }[] } } }
    expect(body.result.serverInfo.name).toBe('artify')
    expect(body.result.serverInfo.icons.map((i) => i.src)).toEqual([
      `${PUBLIC_URL}/icon-512.png`,
      `${PUBLIC_URL}/favicon.png`,
    ])
  })

  it('Host extra de MCP_ALLOWED_HOSTS é aceito; os demais seguem barrados', async () => {
    const withAlias = createMcpApp({
      sql,
      supabase: supabaseClient(),
      jobs: createJobsPort({ sql, enqueue: async () => {} }),
      publicUrl: PUBLIC_URL,
      supabaseUrl: SUPABASE_URL,
      extraAllowedHosts: ['alias.exemplo.dev'],
    })
    const req = (host: string) =>
      withAlias.request(`${PUBLIC_URL}/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          authorization: `Bearer ${token.accessToken}`,
          host,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } },
        }),
      })
    expect((await req('alias.exemplo.dev')).status).toBe(200)
    expect([400, 403]).toContain((await req('evil.example')).status)
  })

  it('corpo acima de 1 MB em /mcp → 413', async () => {
    const big = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { pad: 'x'.repeat(MCP_BODY_LIMIT_BYTES) } })
    const res = await app.request(`${PUBLIC_URL}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${token.accessToken}`,
        'content-length': String(Buffer.byteLength(big)),
      },
      body: big,
    })
    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'payload_too_large' })
    // Um corpo normal segue para o MCP.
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
  it('prompts/list traz os 10 prompts com os argumentos declarados', async () => {
    const client = await connect(token.accessToken)
    const { prompts } = await client.listPrompts()
    expect(prompts.map((p) => p.name)).toEqual([
      'gerar_ideias',
      'desenvolver_ideia',
      'escrever_roteiro_reel',
      'escrever_carrossel',
      'escrever_post_linkedin',
      'analisar_meu_conteudo',
      'analisar_rivais',
      'pesquisa_do_dia',
      'planejar_semana',
      'descobrir_rivais',
    ])
    const reel = prompts.find((p) => p.name === 'escrever_roteiro_reel')!
    expect(reel.description).toMatch(/roteiro/)
    expect(reel.arguments).toEqual([expect.objectContaining({ name: 'card_id', required: true })])
    expect(prompts.find((p) => p.name === 'gerar_ideias')!.arguments!.map((a) => a.name)).toEqual([
      'fonte',
      'quantidade',
      'formato',
      'plataforma',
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

describe('apps/mcp — concessão revogada', () => {
  it('depois de revogar a concessão, o /mcp responde 401 assim que o cache da sessão vence', async () => {
    let now = 1_000_000
    const supabase = supabaseClient()
    const local = createMcpApp({
      sql,
      supabase,
      jobs: createJobsPort({ sql, enqueue: async () => {} }),
      publicUrl: PUBLIC_URL,
      supabaseUrl: SUPABASE_URL,
      sessionCheck: activeSession(supabase, { ttlMs: 60_000, now: () => now }),
    })
    const revogado = await oauthToken(user, 'Revogado')
    const call = () =>
      local.request(`${PUBLIC_URL}/mcp`, {
        method: 'POST',
        headers: {
          host: 'localhost:8788',
          authorization: `Bearer ${revogado.accessToken}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-client-name': 'Revogado',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      })
    expect((await call()).status).toBe(200)

    const { error } = await user.supabase.auth.oauth.revokeGrant({ clientId: revogado.clientId })
    expect(error).toBeNull()
    // Dentro da janela do cache (≤ 60 s) a sessão ainda conta como válida.
    expect((await call()).status).toBe(200)

    now += 60_001
    const res = await call()
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toContain('error="invalid_token"')
    // O token do outro cliente, não revogado, segue valendo.
    const client = await connect(token.accessToken)
    await expect(client.listTools()).resolves.toBeDefined()
    await client.close()
  })

  it('cache da sessão: guarda só o positivo, por token, com limite de entradas', async () => {
    const calls: string[] = []
    const valid = new Set(['a', 'b', 'c'])
    const fake = {
      auth: {
        getUser: async (jwt: string) => {
          calls.push(jwt)
          return valid.has(jwt)
            ? { data: { user: { id: jwt } }, error: null }
            : { data: { user: null }, error: new Error('Auth session missing!') }
        },
      },
    } as unknown as ReturnType<typeof supabaseClient>
    let now = 0
    const check = activeSession(fake, { ttlMs: 60_000, maxEntries: 2, now: () => now })

    expect(await check('a')).toBe(true)
    expect(await check('a')).toBe(true)
    expect(calls).toEqual(['a'])
    expect(await check('x')).toBe(false)
    expect(await check('x')).toBe(false)
    expect(calls).toEqual(['a', 'x', 'x']) // negativo não fica guardado
    await check('b')
    await check('c') // passa do limite: sai o mais antigo ('a')
    await check('a')
    expect(calls).toEqual(['a', 'x', 'x', 'b', 'c', 'a'])
    now += 60_001
    await check('a') // venceu
    expect(calls.at(-1)).toBe('a')
    expect(calls).toHaveLength(7)
  })
})

const READ_TOOLS = [
  'get_workspace',
  'get_canvas_kit',
  'get_business_profile',
  'get_daily_research',
  'get_playbook',
  'list_accounts',
  'list_creators',
  'get_account_overview',
  'list_posts',
  'get_post',
  'search_posts',
  'top_outliers',
  'posting_time_performance',
  'search_hooks',
  'get_content_brief',
  'list_pipeline',
  'get_pipeline_card',
  'get_pipeline_results',
  'get_job',
  // D — conexão oficial e publicação
  'list_card_media',
  // E — comentários e carrossel
  'list_audience_questions',
  // Base de conhecimento
  'list_knowledge',
]
/** Leitura que precisa de dado próprio (item da base ou Gemini): conferidas em packages/core/test/mcp/knowledge.test.ts. */
const OTHER_READ_TOOLS = ['search_knowledge', 'get_knowledge_item']
const DESTRUCTIVE_TOOLS = ['remove_account', 'delete_post', 'delete_pipeline_card', 'publish_now', 'remove_carousel_slide', 'set_carousel_outline', 'delete_knowledge_item', 'remove_canvas_page']
const WRITE_TOOLS = [
  'create_canvas',
  'set_canvas_page',
  'set_canvas_image',
  'edit_canvas',
  'remove_canvas_page',
  'reorder_canvas_pages',
  'update_business_profile',
  'regenerate_voice_guide',
  'save_content_brief',
  'add_account',
  'run_daily_research',
  'remove_account',
  'sync_account',
  'sync_profile',
  'link_account_to_creator',
  'analyze_post_url',
  'reanalyze_post',
  'delete_post',
  'create_pipeline_card',
  'create_pipeline_cards',
  'adapt_pipeline_card',
  'update_pipeline_card',
  'delete_pipeline_card',
  // D — conexão oficial e publicação
  'schedule_publication',
  'publish_now',
  'cancel_publication',
  // E — comentários e carrossel
  'update_audience_question',
  'render_carousel',
  // H — editor de carrossel (o kit grava os ids de slide que faltam: não é só leitura)
  'get_carousel_kit',
  'set_carousel_slide',
  'remove_carousel_slide',
  // I — formato único
  'set_carousel_outline',
  'reorder_carousel_slides',
  'set_carousel_design',
  // I — coletas
  'cancel_job',
  // Base de conhecimento
  'add_knowledge_link',
  'delete_knowledge_item',
]

describe('apps/mcp — suite pela rede (SDK oficial, porta efêmera, company com dados)', () => {
  let srv: Awaited<ReturnType<typeof listenMcp>>
  let creator: TestUser
  let creatorToken: string
  let adminToken: string
  let data: SeededCompany

  beforeAll(async () => {
    srv = await listenMcp(sql, { ai: { embed: async () => unitVector(0) } })
    creator = await signUpUser('Estúdio Lumen da Suite', created)
    data = await seedCompany(creator.companyId, creator.userId, creator.userId.slice(0, 8))
    creatorToken = (await oauthToken(creator, 'Claude')).accessToken
    const admin = await signUpUser('Consultoria da Suite', created)
    await makePlatformAdmin(admin.userId)
    adminToken = (await oauthToken(admin, 'ChatGPT')).accessToken
  })

  afterAll(async () => {
    await srv.stop()
  })

  it('initialize + tools/list: as 61 tools (62 com list_companies para superadmin) têm descrição em português, inputSchema e outputSchema', async () => {
    const client = await mcpClient(srv.url, creatorToken)
    expect(client.getServerVersion()).toMatchObject({ name: 'artify' })
    expect(client.getServerCapabilities()).toMatchObject({ tools: {}, prompts: {}, resources: {} })
    const instructions = client.getInstructions()
    expect(instructions).toContain('get_playbook')
    expect(instructions).toContain('get_business_profile')
    expect(instructions).toContain('desenvolver_ideia')
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name)).toContain('get_playbook')
    expect(tools.map((t) => t.name).sort()).toEqual([...READ_TOOLS, ...OTHER_READ_TOOLS, ...WRITE_TOOLS].sort())
    expect(tools).toHaveLength(61)
    expect(tools.map((t) => t.name)).not.toContain('apply_carousel_template')
    for (const t of tools) {
      expect(t.description, t.name).toMatch(/^(Use|Chame)\b/)
      expect(t.description, t.name).toMatch(/\b(para|quando)\b/)
      expect(t.description, t.name).not.toMatch(/\b(the|when|returns|use this)\b/i)
      expect(t.inputSchema, t.name).toMatchObject({ type: 'object' })
      expect(t.outputSchema, t.name).toMatchObject({ type: 'object' })
      expect(Object.keys(t.outputSchema!.properties ?? {}).length, t.name).toBeGreaterThan(0)
    }
    await client.close()

    const adminClient = await mcpClient(srv.url, adminToken, 'openai-mcp')
    const adminTools = (await adminClient.listTools()).tools
    expect(adminTools).toHaveLength(62)
    expect(adminTools.map((t) => t.name)).toContain('list_companies')
    await adminClient.close()
  })

  it('carrossel de formato único: outline, visual com valor fora e kit com as regras', async () => {
    const [c] = await adminSql<{ id: string }[]>`
      insert into public.pipeline_card (company_id, status, format, platform, title, content, origin, created_by)
      values (${creator.companyId}, 'script', 'carousel', 'instagram', 'Carrossel da suite',
        ${adminSql.json({ slides: [], cta: null, caption: null })}, 'web', ${creator.userId})
      returning id`
    const client = await mcpClient(srv.url, creatorToken)
    await client.listTools()
    const outline = await client.callTool({ name: 'set_carousel_outline', arguments: { card_id: c!.id, slides: [{ title: '5 erros' }, { title: 'Erro 1' }] } })
    expect(outline.isError).toBeFalsy()
    expect((outline.structuredContent as { slides: unknown[] }).slides).toHaveLength(2)
    const design = await client.callTool({ name: 'set_carousel_design', arguments: { card_id: c!.id, scope: 'card', design: { title_size: 10 } } })
    expect(design.isError).toBe(true)
    expect(design._meta).toMatchObject({ code: 'invalid_args' })
    expect((design.content as { text: string }[])[0]!.text).toMatch(/^\[invalid_args\]/)
    const kit = await client.callTool({ name: 'get_carousel_kit', arguments: { card_id: c!.id } })
    expect(kit.isError).toBeFalsy()
    expect((kit.structuredContent as { rules: string }).rules).toMatch(/PALAVRA/)
    await client.close()
  })

  it('anotações: leituras readOnlyHint, as destrutivas destructiveHint', async () => {
    const client = await mcpClient(srv.url, adminToken)
    const { tools } = await client.listTools()
    const byName = new Map(tools.map((t) => [t.name, t]))
    for (const name of [...READ_TOOLS, ...OTHER_READ_TOOLS, 'list_companies']) {
      expect(byName.get(name)!.annotations, name).toMatchObject({ readOnlyHint: true })
      expect(byName.get(name)!.annotations?.destructiveHint, name).toBeFalsy()
    }
    for (const name of WRITE_TOOLS) {
      expect(byName.get(name)!.annotations?.readOnlyHint, name).toBeFalsy()
      expect(Boolean(byName.get(name)!.annotations?.destructiveHint), name).toBe(DESTRUCTIVE_TOOLS.includes(name))
    }
    await client.close()
  })

  it('prompts/list e resources/list completos', async () => {
    const client = await mcpClient(srv.url, creatorToken)
    const { prompts } = await client.listPrompts()
    expect(prompts).toHaveLength(10)
    for (const p of prompts) {
      expect(p.description, p.name).toBeTruthy()
      expect(p.title, p.name).toBeTruthy()
    }
    const { resources } = await client.listResources()
    expect(resources).toHaveLength(5)
    for (const r of resources) {
      expect(r.name, r.uri).toBeTruthy()
      expect(r.mimeType, r.uri).toMatch(/^(application\/json|text\/markdown)$/)
      const read = await client.readResource({ uri: r.uri })
      expect((read.contents[0] as { text: string }).text.length, r.uri).toBeGreaterThan(0)
    }
    await client.close()
  })

  it('todas as tools de leitura respondem com texto + structuredContent no tenant do seed', async () => {
    const args: Record<string, Record<string, unknown>> = {
      get_workspace: {},
      get_business_profile: {},
      get_playbook: { name: 'gerar_ideias' },
      list_accounts: {},
      get_account_overview: { account: `@${data.rivalHandle.toUpperCase()}` },
      list_posts: { account: data.ownHandle, limit: 5 },
      get_post: { post_id: data.postIds[8] },
      search_posts: { query: 'atrair pacientes' },
      top_outliers: { kind: 'all', min_tier: 'average' },
      posting_time_performance: {},
      list_pipeline: {},
      get_pipeline_card: { card_id: data.cardId },
      get_pipeline_results: {},
      get_job: { job_id: data.jobId },
      list_card_media: { card_id: data.cardId },
    }
    const client = await mcpClient(srv.url, creatorToken)
    await client.listTools() // o SDK guarda os outputSchema e valida cada structuredContent
    for (const name of READ_TOOLS) {
      const res = await client.callTool({ name, arguments: args[name] })
      expect(res.isError, `${name}: ${JSON.stringify(res.structuredContent)}`).toBeFalsy()
      const [first] = res.content as { type: string; text: string }[]
      expect(first!.type, name).toBe('text')
      expect(first!.text.length, name).toBeGreaterThan(0)
      const def = TOOLS.find((t) => t.name === name)!
      expect(def.output.safeParse(res.structuredContent).success, name).toBe(true)
    }
    // Os dados do seed aparecem de fato (não é lista vazia).
    const posts = await client.callTool({ name: 'list_posts', arguments: { account: data.ownHandle } })
    expect((posts.structuredContent as { posts: unknown[] }).posts.length).toBeGreaterThan(0)
    const hits = await client.callTool({ name: 'search_posts', arguments: { query: 'x' } })
    expect((hits.structuredContent as { posts: { id: string }[] }).posts.map((p) => p.id)).toEqual([data.postIds[0]])
    const card = await client.callTool({ name: 'get_pipeline_card', arguments: { card_id: data.cardId } })
    expect(card.structuredContent).toMatchObject({ id: data.cardId, title: 'Três erros na primeira consulta' })
    await client.close()

    const adminClient = await mcpClient(srv.url, adminToken)
    const res = await adminClient.callTool({ name: 'list_companies', arguments: { query: 'Lumen da Suite' } })
    expect(res.isError).toBeFalsy()
    expect((res.content as { text: string }[])[0]!.text.length).toBeGreaterThan(0)
    expect((res.structuredContent as { companies: { id: string }[] }).companies.map((c) => c.id)).toContain(creator.companyId)
    await adminClient.close()
  })
})

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import {
  CallToolRequestSchema,
  ErrorCode,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'
import type { ActionDeps, AiPort, JobsPort } from '@repo/core'
import {
  clientLabel,
  getPrompt,
  playbookCatalog,
  PromptArgumentError,
  PROMPTS,
  readFrameworkResource,
  readWorkspaceResource,
  RESOURCES,
  runTool,
  toolInputSchema,
  TOOLS,
  WORKSPACE_URI,
  type ToolContext,
} from '@repo/core/mcp'
import { schema, withUser, type Sql } from '@repo/db'
import type { SupabaseClient } from '@supabase/supabase-js'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { cors } from 'hono/cors'
import { z } from 'zod'
import { recordToolCall } from './audit.js'
import { activeSession, verifyMcpToken, type ClientNameLookup, type SessionCheck } from './auth.js'

/**
 * `publicUrl` é a URL pública do serviço (sem `/mcp`); `supabaseUrl` é a do
 * projeto Supabase, cujo Auth (`/auth/v1`) é o authorization server.
 * `clientName` descobre o `client_name` do registro OAuth (sem ele, o rótulo
 * cai no cabeçalho `mcp-client-name` ou no `client_id`).
 */
export type McpAppDeps = {
  sql: Sql
  supabase: SupabaseClient
  jobs: JobsPort
  ai?: AiPort
  publicUrl: string
  supabaseUrl: string
  clientName?: ClientNameLookup
  /** Confere no Auth se a sessão do token segue viva (padrão: `activeSession(supabase)`, cache de 60 s). */
  sessionCheck?: SessionCheck
  /** Porta em que o processo escuta (padrão: a do `publicUrl`); entra nos hosts aceitos. */
  port?: number
  /** `Host` extras aceitos (`host[:porta]`, do `MCP_ALLOWED_HOSTS`). */
  extraAllowedHosts?: string[]
  /** H — URL pública do app web (`WEB_PUBLIC_URL`): link do editor de carrossel. */
  webUrl?: string
  /** Gerar imagem do Canva por prompt está ligado (o worker da api gera; aqui só vira o `image_generation` do kit). */
  imageGeneration?: boolean
}

/** Teto do corpo de `/mcp`: um JSON-RPC das tools nunca chega perto disso. */
export const MCP_BODY_LIMIT_BYTES = 1024 * 1024

/**
 * Hosts aceitos no `Host` (proteção contra DNS rebinding; o SDK compara com a
 * porta): o do `publicUrl`, localhost/127.0.0.1 na porta local e os `extra`.
 */
export function allowedHosts(publicUrl: string, port?: number, extra: string[] = []): string[] {
  const url = new URL(publicUrl)
  const local = port ?? (url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80)
  return [...new Set([url.host, `localhost:${local}`, `127.0.0.1:${local}`, ...extra])]
}

/**
 * Nome e logo do conector no assistente. Os ícones são os arquivos de `public/`,
 * que a Vercel serve antes do rewrite para a função (o mesmo logo do web).
 */
export function serverInfo(publicUrl: string) {
  const base = publicUrl.replace(/\/+$/, '')
  return {
    name: 'artify',
    version: '0.1.0',
    icons: [
      { src: `${base}/icon-512.png`, mimeType: 'image/png', sizes: ['512x512'] },
      { src: `${base}/favicon.png`, mimeType: 'image/png', sizes: ['64x64'] },
    ],
  }
}

/**
 * Um `McpServer` por requisição (transporte sem estado): as tools do
 * `packages/core/src/mcp` com handlers próprios de `tools/list`/`tools/call`,
 * para que validação de entrada e erros sigam o `runTool` (código + orientação)
 * e as tools `adminOnly` só apareçam para o superadmin. Prompts e recursos
 * também vêm do `core` (`PROMPTS`, `RESOURCES`).
 */
export function buildMcpServer(tc: ToolContext, publicUrl: string): McpServer {
  const server = new McpServer(serverInfo(publicUrl), {
    instructions:
      'Ferramentas do artify: posts próprios, perfis de inspiração, a pesquisa do dia, as perguntas do público ' +
      '(`list_audience_questions`, o que os comentários pedem), a base de conhecimento (artigos, PDFs e páginas ' +
      'que a pessoa salvou: `search_knowledge`, `get_knowledge_item`; cite pelo título e ano) e a pipeline de conteúdo. ' +
      'Comece por `get_workspace` para saber a company, as contas e o que está em andamento. ' +
      'Antes de gerar ideias, roteiros ou posts, chame `get_business_profile` e siga o tom, o sempre/nunca fazer, ' +
      'a oferta e o CTA da pessoa; grave com `update_business_profile` só o que ela confirmar. ' +
      'Antes de gerar ideias, desenvolver uma ideia, escrever roteiro ou analisar conteúdo, chame `get_playbook` ' +
      'com o nome certo e siga o passo a passo:\n' +
      playbookCatalog(),
  })
  const tools = TOOLS.filter((t) => !t.adminOnly || tc.isPlatformAdmin)

  server.server.registerCapabilities({ tools: {}, prompts: {}, resources: {} })
  server.server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.map((def) => ({
      name: def.name,
      title: def.title,
      description: def.description,
      inputSchema: z.toJSONSchema(toolInputSchema(def), { target: 'draft-7', io: 'input' }) as {
        type: 'object'
        [k: string]: unknown
      },
      outputSchema: z.toJSONSchema(def.output, { target: 'draft-7', io: 'output' }) as {
        type: 'object'
        [k: string]: unknown
      },
      annotations: { title: def.title, openWorldHint: false, ...def.annotations },
    })),
  }))
  server.server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const def = tools.find((t) => t.name === req.params.name)
    if (!def) throw new McpError(ErrorCode.InvalidParams, `Tool ${req.params.name} não existe`)
    const started = performance.now()
    const res = await runTool(def, req.params.arguments, tc)
    // Depois do resultado e sem esperar o banco falhar: a auditoria nunca altera a resposta.
    await recordToolCall(tc.deps.sql, {
      userId: tc.userId,
      companyId: res.companyId,
      clientId: tc.clientId,
      clientName: clientLabel(tc.clientName, tc.clientId),
      tool: def.name,
      durationMs: performance.now() - started,
      errorCode: res.errorCode,
    })
    // Erro sem `structuredContent`: o client do SDK o validaria contra o `outputSchema` e lançaria.
    return res.isError
      ? { content: res.content, isError: true, _meta: res._meta }
      : { content: res.content, structuredContent: res.structuredContent }
  })

  server.server.setRequestHandler(ListPromptsRequestSchema, () => ({
    prompts: PROMPTS.map((p) => ({ name: p.name, title: p.title, description: p.description, arguments: p.arguments })),
  }))
  server.server.setRequestHandler(GetPromptRequestSchema, (req) => {
    const prompt = getPrompt(req.params.name)
    if (!prompt) throw new McpError(ErrorCode.InvalidParams, `Prompt ${req.params.name} não existe`)
    const args = req.params.arguments ?? {}
    const missing = prompt.arguments.filter((a) => a.required && !args[a.name]?.trim()).map((a) => a.name)
    if (missing.length) throw new McpError(ErrorCode.InvalidParams, `Faltou o argumento: ${missing.join(', ')}`)
    try {
      const text = prompt.render(args)
      return { description: prompt.description, messages: [{ role: 'user' as const, content: { type: 'text' as const, text } }] }
    } catch (err) {
      if (err instanceof PromptArgumentError) throw new McpError(ErrorCode.InvalidParams, err.message)
      throw err
    }
  })
  server.server.setRequestHandler(ListResourcesRequestSchema, () => ({ resources: RESOURCES }))
  server.server.setRequestHandler(ListResourceTemplatesRequestSchema, () => ({ resourceTemplates: [] }))
  server.server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
    const { uri } = req.params
    const content = uri === WORKSPACE_URI ? await readWorkspaceResource(tc) : readFrameworkResource(uri)
    if (!content) throw new McpError(ErrorCode.InvalidParams, `Recurso ${uri} não existe`)
    return { contents: [content] }
  })
  return server
}

async function isPlatformAdmin(sql: Sql, userId: string): Promise<boolean> {
  const [me] = await withUser(sql, userId, (tx) =>
    tx.select({ admin: schema.profile.isPlatformAdmin }).from(schema.profile).where(eq(schema.profile.id, userId)),
  )
  return me?.admin ?? false
}

export function createMcpApp(deps: McpAppDeps): Hono {
  const app = new Hono()
  const publicUrl = deps.publicUrl.replace(/\/+$/, '')
  const resourceMetadataUrl = `${publicUrl}/.well-known/oauth-protected-resource`
  const hosts = allowedHosts(publicUrl, deps.port, deps.extraAllowedHosts)
  const actions: ActionDeps = {
    sql: deps.sql,
    jobs: deps.jobs,
    ...(deps.ai ? { ai: deps.ai } : {}),
    ...(deps.webUrl ? { webUrl: deps.webUrl } : {}),
    ...(deps.imageGeneration ? { imageGeneration: true } : {}),
  }
  const sessionCheck = deps.sessionCheck ?? activeSession(deps.supabase)

  // Clientes no navegador (ex.: MCP Inspector) precisam ler o WWW-Authenticate.
  app.use(
    '*',
    cors({
      origin: '*',
      allowHeaders: ['authorization', 'content-type', 'mcp-protocol-version', 'mcp-session-id', 'mcp-client-name', 'last-event-id'],
      allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      exposeHeaders: ['www-authenticate', 'mcp-session-id'],
    }),
  )

  app.get('/health', (c) => c.json({ ok: true }))

  // RFC 9728. Também no caminho com o sufixo do recurso, que alguns clientes tentam primeiro.
  const metadata = {
    resource: `${publicUrl}/mcp`,
    authorization_servers: [`${deps.supabaseUrl.replace(/\/+$/, '')}/auth/v1`],
    bearer_methods_supported: ['header'],
  }
  app.get('/.well-known/oauth-protected-resource', (c) => c.json(metadata))
  app.get('/.well-known/oauth-protected-resource/mcp', (c) => c.json(metadata))

  app.use(
    '/mcp',
    bodyLimit({ maxSize: MCP_BODY_LIMIT_BYTES, onError: (c) => c.json({ error: 'payload_too_large' }, 413) }),
  )

  app.on(['GET', 'POST', 'DELETE'], '/mcp', async (c) => {
    const authorization = c.req.header('authorization')
    // O `initialize` não persiste (sem estado): o cliente pode mandar o nome a cada requisição;
    // só sem ele vale consultar o registro OAuth.
    const headerName = c.req.header('mcp-client-name')?.trim() || null
    const auth = await verifyMcpToken(deps.supabase, authorization, sessionCheck, headerName ? undefined : deps.clientName)
    if (!auth) {
      const error = authorization ? ', error="invalid_token"' : ''
      c.header('WWW-Authenticate', `Bearer resource_metadata="${resourceMetadataUrl}"${error}`)
      return c.json({ error: 'unauthorized' }, 401)
    }
    // Sem estado: não há stream iniciado pelo servidor (GET) nem sessão para encerrar (DELETE).
    if (c.req.method !== 'POST') {
      c.header('Allow', 'POST')
      return c.json({ error: 'method_not_allowed' }, 405)
    }

    const tc: ToolContext = {
      deps: actions,
      userId: auth.userId,
      isPlatformAdmin: await isPlatformAdmin(deps.sql, auth.userId),
      clientName: headerName ?? auth.clientName,
      clientId: auth.clientId,
    }
    const server = buildMcpServer(tc, publicUrl)
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      enableDnsRebindingProtection: true,
      allowedHosts: hosts,
    })
    try {
      await server.connect(transport)
      return await transport.handleRequest(c.req.raw)
    } finally {
      void transport.close().catch(() => {})
      void server.close().catch(() => {})
    }
  })

  app.onError((err, c) => {
    console.error(err)
    return c.json({ error: 'internal' }, 500)
  })

  return app
}

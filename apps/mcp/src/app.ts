import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError } from '@modelcontextprotocol/sdk/types.js'
import type { ActionDeps, AiPort, JobsPort } from '@repo/core'
import { clientLabel, runTool, toolInputSchema, TOOLS, type ToolContext } from '@repo/core/mcp'
import { schema, withUser, type Sql } from '@repo/db'
import type { SupabaseClient } from '@supabase/supabase-js'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { z } from 'zod'
import { recordToolCall } from './audit.js'
import { verifyMcpToken, type ClientNameLookup } from './auth.js'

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
  /** Porta em que o processo escuta (padrão: a do `publicUrl`); entra nos hosts aceitos. */
  port?: number
}

/**
 * Hosts aceitos no `Host` (proteção contra DNS rebinding; o SDK compara com a
 * porta): o do `publicUrl` e localhost/127.0.0.1 na porta local.
 */
export function allowedHosts(publicUrl: string, port?: number): string[] {
  const url = new URL(publicUrl)
  const local = port ?? (url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80)
  return [...new Set([url.host, `localhost:${local}`, `127.0.0.1:${local}`])]
}

const SERVER_INFO = { name: 'autor.ai', version: '0.1.0' }

/**
 * Um `McpServer` por requisição (transporte sem estado): as tools do
 * `packages/core/src/mcp` com handlers próprios de `tools/list`/`tools/call`,
 * para que validação de entrada e erros sigam o `runTool` (código + orientação)
 * e as tools `adminOnly` só apareçam para o superadmin.
 */
export function buildMcpServer(tc: ToolContext): McpServer {
  const server = new McpServer(SERVER_INFO, {
    instructions:
      'Ferramentas do autor.ai: posts próprios, rivais, Reddit e a pipeline de conteúdo. ' +
      'Comece por `get_workspace` para saber a company, as contas e o que está em andamento.',
  })
  const tools = TOOLS.filter((t) => !t.adminOnly || tc.isPlatformAdmin)

  server.server.registerCapabilities({ tools: {} })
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
    const { content, structuredContent, isError, companyId, errorCode } = await runTool(def, req.params.arguments, tc)
    // Depois do resultado e sem esperar o banco falhar: a auditoria nunca altera a resposta.
    await recordToolCall(tc.deps.sql, {
      userId: tc.userId,
      companyId,
      clientId: tc.clientId,
      clientName: clientLabel(tc.clientName, tc.clientId),
      tool: def.name,
      durationMs: performance.now() - started,
      errorCode,
    })
    return { content, structuredContent, ...(isError ? { isError } : {}) }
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
  const hosts = allowedHosts(publicUrl, deps.port)
  const actions: ActionDeps = { sql: deps.sql, jobs: deps.jobs, ...(deps.ai ? { ai: deps.ai } : {}) }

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

  app.on(['GET', 'POST', 'DELETE'], '/mcp', async (c) => {
    const authorization = c.req.header('authorization')
    // O `initialize` não persiste (sem estado): o cliente pode mandar o nome a cada requisição;
    // só sem ele vale consultar o registro OAuth.
    const headerName = c.req.header('mcp-client-name')?.trim() || null
    const auth = await verifyMcpToken(deps.supabase, authorization, headerName ? undefined : deps.clientName)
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
    const server = buildMcpServer(tc)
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

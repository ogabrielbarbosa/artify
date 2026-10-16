// Servidores de verdade para o e2e do OAuth: o `apps/mcp` em processo (porta
// 8788) e o `apps/web` (3000), reaproveitado se já estiver de pé.
import { spawn, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { serve, type ServerType } from '@hono/node-server'
import type { Sql } from '@repo/db'
import { createJobsPort } from '@repo/jobs'
import type { AddressInfo } from 'node:net'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createMcpApp, type McpAppDeps } from '../../src/app.js'
import { grantsClientName } from '../../src/auth.js'
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabaseClient } from './oauth.js'

export const MCP_PORT = 8788
export const MCP_URL = `http://localhost:${MCP_PORT}`
export const WEB_URL = 'http://localhost:3000'

export async function startMcp(sql: Sql): Promise<() => Promise<void>> {
  const app = createMcpApp({
    sql,
    supabase: supabaseClient(),
    jobs: createJobsPort({ sql, enqueue: async () => {} }),
    publicUrl: MCP_URL,
    supabaseUrl: SUPABASE_URL,
    clientName: grantsClientName(SUPABASE_URL, SUPABASE_ANON_KEY),
  })
  const server: ServerType = await new Promise((resolve, reject) => {
    const s = serve({ fetch: app.fetch, port: MCP_PORT }, () => resolve(s))
    s.once('error', reject)
  })
  return () => new Promise<void>((resolve) => server.close(() => resolve()))
}

/**
 * O `apps/mcp` de verdade numa porta efêmera de 127.0.0.1 (o `publicUrl` é essa
 * URL, então o Host bate com a proteção contra DNS rebinding). `extra` troca
 * dependências (ex.: `ai` falso para a busca semântica).
 */
export async function listenMcp(sql: Sql, extra: Partial<McpAppDeps> = {}): Promise<{ url: string; stop: () => Promise<void> }> {
  let app: ReturnType<typeof createMcpApp> | undefined
  const server: ServerType = await new Promise((resolve, reject) => {
    const s = serve({ fetch: (req) => app!.fetch(req), port: 0, hostname: '127.0.0.1' }, () => resolve(s))
    s.once('error', reject)
  })
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  app = createMcpApp({
    sql,
    supabase: supabaseClient(),
    jobs: createJobsPort({ sql, enqueue: async () => {} }),
    publicUrl: url,
    supabaseUrl: SUPABASE_URL,
    clientName: grantsClientName(SUPABASE_URL, SUPABASE_ANON_KEY),
    ...extra,
  })
  return { url, stop: () => new Promise<void>((resolve) => server.close(() => resolve())) }
}

async function isUp(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { redirect: 'manual' })
    return res.status < 500
  } catch {
    return false
  }
}

/** Sobe o `next dev` do web se a porta 3000 não responder; devolve como parar o que subiu. */
export async function ensureWeb(timeoutMs = 120_000): Promise<() => Promise<void>> {
  if (await isUp(`${WEB_URL}/login`)) return async () => {}
  const cwd = fileURLToPath(new URL('../../../web', import.meta.url))
  const child: ChildProcess = spawn('pnpm', ['dev'], {
    cwd,
    env: {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: SUPABASE_ANON_KEY,
      NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787',
      WEB_PORT: '3000',
    },
    stdio: 'ignore',
    detached: true,
  })
  const deadline = Date.now() + timeoutMs
  while (!(await isUp(`${WEB_URL}/login`))) {
    if (Date.now() > deadline) {
      process.kill(-child.pid!, 'SIGTERM')
      throw new Error('web não subiu em :3000')
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  return async () => {
    // Grupo inteiro (pnpm → next): sem isso o next dev fica órfão segurando a porta.
    try {
      process.kill(-child.pid!, 'SIGTERM')
    } catch {
      // já saiu
    }
    await new Promise((r) => setTimeout(r, 500))
  }
}

/** Cliente MCP do SDK oficial pela rede, com o token OAuth no `Authorization`. */
export async function mcpClient(url: string, accessToken: string, name = 'claude-ai'): Promise<Client> {
  const client = new Client({ name, version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${accessToken}` } },
    }),
  )
  return client
}

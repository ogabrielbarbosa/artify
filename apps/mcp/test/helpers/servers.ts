// Servidores de verdade para o e2e do OAuth: o `apps/mcp` em processo (porta
// 8788) e o `apps/web` (3000), reaproveitado se já estiver de pé.
import { spawn, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { serve, type ServerType } from '@hono/node-server'
import type { Sql } from '@repo/db'
import { createJobsPort } from '@repo/jobs'
import { createMcpApp } from '../../src/app.js'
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

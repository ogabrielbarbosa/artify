import { serve } from '@hono/node-server'
import { createSql } from '@repo/db'
import { createGemini } from '@repo/integrations'
import { bossEnqueue, createBoss, createJobsPort, createQueues } from '@repo/jobs'
import { createClient } from '@supabase/supabase-js'
import { createMcpApp } from './app.js'
import { grantsClientName } from './auth.js'
import { envSchema, geminiOptions, imageGenerationEnabled, sqlOptions } from './env.js'

const env = envSchema.parse(process.env)

const sql = createSql(env.DATABASE_URL, sqlOptions(env.DATABASE_URL, env.DB_POOL_MAX))
const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})

// O MCP só enfileira: os workers rodam no apps/api.
const boss = createBoss(env.DATABASE_URL, { max: env.BOSS_POOL_MAX })
boss.on('error', (err) => console.error('pg-boss:', err))
await boss.start()
await createQueues(boss)

const gemini = geminiOptions(env)
const ai = gemini ? createGemini(gemini) : undefined

const app = createMcpApp({
  sql,
  supabase,
  jobs: createJobsPort({ sql, enqueue: bossEnqueue(boss) }),
  ...(ai ? { ai } : {}),
  publicUrl: env.MCP_PUBLIC_URL,
  webUrl: env.WEB_PUBLIC_URL,
  ...(imageGenerationEnabled(env) ? { imageGeneration: true } : {}),
  port: env.PORT,
  extraAllowedHosts: env.MCP_ALLOWED_HOSTS,
  supabaseUrl: env.SUPABASE_URL,
  clientName: grantsClientName(env.SUPABASE_URL, env.SUPABASE_ANON_KEY),
})

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`mcp ouvindo em http://localhost:${info.port}/mcp (público: ${env.MCP_PUBLIC_URL}/mcp)`)
})

let stopping = false
async function shutdown(signal: string) {
  if (stopping) return
  stopping = true
  console.log(`${signal}: encerrando`)
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await boss.stop({ graceful: true })
  await sql.end()
  process.exit(0)
}
process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))

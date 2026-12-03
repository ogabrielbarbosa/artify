// Entrada serverless (Vercel): o mesmo app do `server.ts`, sem `serve` e sem
// shutdown. O pg-boss sobe só para enviar (`sendOnly`); filas, manutenção e
// workers ficam com o processo dos workers (`apps/api` com ENABLE_WORKERS).
import { createSql } from '@repo/db'
import { createGemini } from '@repo/integrations'
import { bossEnqueue, createBoss, createJobsPort } from '@repo/jobs'
import { createClient } from '@supabase/supabase-js'
import { createMcpApp } from './app.js'
import { grantsClientName } from './auth.js'
import { envSchema, geminiOptions, imageGenerationEnabled, sqlOptions } from './env.js'

const env = envSchema.parse(process.env)

const sql = createSql(env.DATABASE_URL, sqlOptions(env.DATABASE_URL, env.DB_POOL_MAX))
const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const boss = createBoss(env.DATABASE_URL, { max: env.BOSS_POOL_MAX, sendOnly: true })
boss.on('error', (err) => console.error('pg-boss:', err))
await boss.start()

const gemini = geminiOptions(env)
const ai = gemini ? createGemini(gemini) : undefined

export default createMcpApp({
  sql,
  supabase,
  jobs: createJobsPort({ sql, enqueue: bossEnqueue(boss) }),
  ...(ai ? { ai } : {}),
  publicUrl: env.MCP_PUBLIC_URL,
  webUrl: env.WEB_PUBLIC_URL,
  ...(imageGenerationEnabled(env) ? { imageGeneration: true } : {}),
  extraAllowedHosts: env.MCP_ALLOWED_HOSTS,
  supabaseUrl: env.SUPABASE_URL,
  clientName: grantsClientName(env.SUPABASE_URL, env.SUPABASE_ANON_KEY),
})

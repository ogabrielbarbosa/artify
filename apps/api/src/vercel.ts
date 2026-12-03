// Entrada serverless (Vercel): o mesmo app do `server.ts`, sempre sem workers
// (função serverless não segura fila nem rotina diária). O pg-boss sobe só para
// enviar (`sendOnly`); quem processa é o processo com ENABLE_WORKERS=true.
import { createSql } from '@repo/db'
import { createGemini } from '@repo/integrations'
import { bossEnqueue, createBoss, createJobsPort } from '@repo/jobs'
import { createClient } from '@supabase/supabase-js'
import { createApp } from './app.js'
import { envSchema, geminiOptions, imageGenerationEnabled } from './env.js'

const env = envSchema.parse({ ...process.env, ENABLE_WORKERS: 'false' })

const sql = createSql(env.DATABASE_URL, { max: env.DB_POOL_MAX })
const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
  auth: { persistSession: false },
})

const boss = createBoss(env.DATABASE_URL, { max: env.BOSS_POOL_MAX, sendOnly: true })
boss.on('error', (err) => console.error('pg-boss:', err))
await boss.start()

const gemini = geminiOptions(env)
const ai = gemini ? createGemini(gemini) : undefined

export default createApp({
  sql,
  supabase,
  jobs: createJobsPort({ sql, enqueue: bossEnqueue(boss) }),
  ...(ai ? { ai } : {}),
  webOrigins: env.WEB_ORIGIN,
  webUrl: env.WEB_PUBLIC_URL,
  ...(imageGenerationEnabled(env) ? { imageGeneration: true } : {}),
})

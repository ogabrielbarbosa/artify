import { tmpdir } from 'node:os'
import { serve } from '@hono/node-server'
import { createSql } from '@repo/db'
import { createGemini, createPlatforms, createRedditSource, createTrendsSource } from '@repo/integrations'
import {
  bossEnqueue,
  createAvatarStore,
  createBoss,
  createJobsPort,
  createQueues,
  registerWorkers,
  scheduleCrons,
  type JobDeps,
} from '@repo/jobs'
import { createClient } from '@supabase/supabase-js'
import { createApp } from './app.js'
import { envSchema, geminiOptions } from './env.js'

const env = envSchema.parse(process.env)

const sql = createSql(env.DATABASE_URL, { max: env.DB_POOL_MAX })
const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
  auth: { persistSession: false },
})

// O pg-boss sobe sempre: mesmo sem workers, a api enfileira.
const boss = createBoss(env.DATABASE_URL, { max: env.BOSS_POOL_MAX })
boss.on('error', (err) => console.error('pg-boss:', err))
await boss.start()
await createQueues(boss)
const enqueue = bossEnqueue(boss)

// Com chave e modelo de embedding, o Gemini sobe mesmo sem workers: a busca semântica usa.
const gemini = geminiOptions(env)
const ai = gemini ? createGemini(gemini) : undefined

if (env.ENABLE_WORKERS) {
  // O superRefine do env garante as chaves quando ENABLE_WORKERS é true.
  const deps: JobDeps = {
    sql,
    platforms: createPlatforms({ apifyToken: env.APIFY_TOKEN! }),
    reddit: createRedditSource(env.APIFY_TOKEN!),
    trends: createTrendsSource(env.APIFY_TOKEN!),
    ai: ai!,
    avatars: createAvatarStore({ supabaseUrl: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY! }),
    enqueue,
    now: () => new Date(),
    tmpDir: tmpdir(),
    downloadMaxBytes: env.DOWNLOAD_MAX_BYTES,
  }
  await registerWorkers(boss, deps)
  await scheduleCrons(boss)
}

const app = createApp({
  sql,
  supabase,
  jobs: createJobsPort({ sql, enqueue }),
  ...(ai ? { ai } : {}),
  webOrigins: env.WEB_ORIGIN,
})

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`api ouvindo em http://localhost:${info.port} (workers ${env.ENABLE_WORKERS ? 'ligados' : 'desligados'})`)
})

let stopping = false
async function shutdown(signal: string) {
  if (stopping) return
  stopping = true
  console.log(`${signal}: encerrando`)
  // Para de aceitar requisições e espera as em andamento antes de fechar a fila e o banco.
  await new Promise<void>((resolve) => server.close(() => resolve()))
  // graceful: espera os jobs em andamento terminarem antes de soltar a conexão.
  await boss.stop({ graceful: true })
  await sql.end()
  process.exit(0)
}
process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))

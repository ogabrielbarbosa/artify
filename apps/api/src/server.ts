import { tmpdir } from 'node:os'
import { serve } from '@hono/node-server'
import { attachCanvasImage, attachLinkedInProfile, clearCanvasImage, ContextError, resolveRequestContext } from '@repo/core'
import { createSql } from '@repo/db'
import {
  createGemini,
  createLinkedInProfileSearch,
  createInstagramOAuth,
  createInstagramOfficial,
  createLinkedInOAuth,
  createLinkedInOfficial,
  createPlatforms,
  createRedditSource,
  createTrendsSource,
  setCollectionPaused,
  setUsageListener,
} from '@repo/integrations'
import {
  bossEnqueue,
  configureConnectionKeys,
  createAvatarStore,
  createCardMediaStore,
  type ConnectionDeps,
  createBoss,
  createJobsPort,
  createQueues,
  createUsageRecorder,
  registerWorkers,
  scheduleCrons,
  type JobDeps,
} from '@repo/jobs'
import { createClient } from '@supabase/supabase-js'
import { createApp, type MagicLinkPort } from './app.js'
import { connectionsConfigured, envSchema, geminiOptions, imageGenerationEnabled } from './env.js'

const env = envSchema.parse(process.env)

const sql = createSql(env.DATABASE_URL, { max: env.DB_POOL_MAX })
const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
  auth: { persistSession: false },
})

// D — conexões oficiais: só as redes com as três variáveis e a chave de cifra.
const configured = connectionsConfigured(env)
let connections: ConnectionDeps | undefined
if (env.CONNECTION_ENCRYPTION_KEY) {
  configureConnectionKeys({
    current: env.CONNECTION_ENCRYPTION_KEY,
    ...(env.CONNECTION_ENCRYPTION_KEY_PREVIOUS ? { previous: env.CONNECTION_ENCRYPTION_KEY_PREVIOUS } : {}),
  })
  connections = {
    sql,
    now: () => new Date(),
    ...(configured.instagram
      ? {
          instagram: {
            oauth: createInstagramOAuth({
              appId: env.META_APP_ID!,
              appSecret: env.META_APP_SECRET!,
              redirectUri: env.META_REDIRECT_URI!,
            }),
            client: (token: string) => createInstagramOfficial(token),
          },
        }
      : {}),
    ...(configured.linkedin
      ? {
          linkedin: {
            oauth: createLinkedInOAuth({
              clientId: env.LINKEDIN_CLIENT_ID!,
              clientSecret: env.LINKEDIN_CLIENT_SECRET!,
              redirectUri: env.LINKEDIN_REDIRECT_URI!,
            }),
            client: (token: string) => createLinkedInOfficial(token),
          },
        }
      : {}),
  }
}

// Mídia do card no Storage: só com a service role (obrigatória com workers).
const cardMedia = env.SUPABASE_SERVICE_ROLE_KEY
  ? createCardMediaStore({ supabaseUrl: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY })
  : undefined
const carouselPhotos = env.SUPABASE_SERVICE_ROLE_KEY
  ? createCardMediaStore({ supabaseUrl: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY, bucket: 'carousel-photos' })
  : undefined
// Base de conhecimento: arquivos (PDF e HTML) no bucket privado `knowledge-files`.
const knowledgeFiles = env.SUPABASE_SERVICE_ROLE_KEY
  ? createCardMediaStore({ supabaseUrl: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY, bucket: 'knowledge-files' })
  : undefined

// O pg-boss sobe sempre: mesmo sem workers, a api enfileira.
const boss = createBoss(env.DATABASE_URL, { max: env.BOSS_POOL_MAX })
boss.on('error', (err) => console.error('pg-boss:', err))
await boss.start()
await createQueues(boss)
const enqueue = bossEnqueue(boss)

// Com chave e modelo de embedding, o Gemini sobe mesmo sem workers: a busca semântica usa.
const gemini = geminiOptions(env)
const ai = gemini ? createGemini(gemini) : undefined
// Custos: cada run do Apify e chamada do Gemini deste processo vira `usage_event` (o worker diz de quem é).
setUsageListener(createUsageRecorder(sql))

setCollectionPaused(env.COLLECTION_PAUSED)

const jobsPort = createJobsPort({ sql, enqueue })

if (env.ENABLE_WORKERS) {
  // O superRefine do env garante as chaves quando ENABLE_WORKERS é true.
  const deps: JobDeps = {
    sql,
    collectionPaused: env.COLLECTION_PAUSED,
    platforms: createPlatforms({ apifyToken: env.APIFY_TOKEN! }),
    reddit: createRedditSource(env.APIFY_TOKEN!),
    trends: createTrendsSource(env.APIFY_TOKEN!),
    ai: ai!,
    avatars: createAvatarStore({ supabaseUrl: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY! }),
    enqueue,
    now: () => new Date(),
    tmpDir: tmpdir(),
    downloadMaxBytes: env.DOWNLOAD_MAX_BYTES,
    ...(connections ? { connections } : {}),
    ...(cardMedia ? { cardMedia } : {}),
    ...(carouselPhotos ? { carouselPhotos } : {}),
    ...(knowledgeFiles ? { knowledgeFiles } : {}),
    // LinkedIn só com o botão: o worker acha o perfil e liga pelo caso de uso do core, como quem conectou.
    linkedinSearch: createLinkedInProfileSearch(env.APIFY_TOKEN!),
    attachLinkedInProfile: async ({ companyId, userId, handle }) => {
      const ctx = await resolveRequestContext(sql, {
        userId,
        requestedCompanyId: companyId,
        action: 'linkedin_match',
        origin: 'automation',
        originDetail: 'linkedin_match',
      })
      await attachLinkedInProfile({ sql, jobs: jobsPort, webUrl: env.WEB_PUBLIC_URL }, ctx, { handle })
    },
    // Canva com imagens: o worker liga a foto pronta ao espaço do doc, como quem pediu.
    applyCanvasImage: async ({ companyId, userId, ...rest }) => {
      // Quem pediu perdeu o acesso à company: condição permanente, não vale retry; cai no conjunto fechado de resultados.
      const ctx = await resolveRequestContext(sql, {
        userId,
        requestedCompanyId: companyId,
        action: 'canvas_image',
        origin: 'automation',
        originDetail: 'canvas_image',
      }).catch((err) => {
        if (err instanceof ContextError) return null
        throw err
      })
      if (!ctx) return 'element_gone' as const
      return attachCanvasImage({ sql, jobs: jobsPort, webUrl: env.WEB_PUBLIC_URL }, ctx, rest)
    },
    // O pedido falhou de vez: tira o "buscando imagem…" do espaço, como quem pediu.
    clearCanvasImage: async ({ companyId, userId, ...rest }) => {
      const ctx = await resolveRequestContext(sql, {
        userId,
        requestedCompanyId: companyId,
        action: 'canvas_image',
        origin: 'automation',
        originDetail: 'canvas_image',
      }).catch((err) => {
        if (err instanceof ContextError) return null
        throw err
      })
      if (ctx) await clearCanvasImage({ sql, jobs: jobsPort, webUrl: env.WEB_PUBLIC_URL }, ctx, rest)
    },
  }
  await registerWorkers(boss, deps)
  await scheduleCrons(boss, deps)
}

// Extensão do navegador: magic link de uso único do próprio usuário (nenhum e-mail é enviado).
const magicLink: MagicLinkPort | undefined = env.SUPABASE_SERVICE_ROLE_KEY
  ? (() => {
      const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
      return async (email: string) => {
        const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
        if (error) throw error
        return { tokenHash: data.properties.hashed_token }
      }
    })()
  : undefined

const app = createApp({
  sql,
  supabase,
  jobs: jobsPort,
  ...(ai ? { ai } : {}),
  webOrigins: env.WEB_ORIGIN,
  extensionOrigins: env.EXTENSION_ORIGINS,
  ...(magicLink ? { magicLink } : {}),
  webUrl: env.WEB_PUBLIC_URL,
  ...(imageGenerationEnabled(env) ? { imageGeneration: true } : {}),
  ...(cardMedia ? { media: cardMedia } : {}),
  ...(carouselPhotos ? { photos: carouselPhotos } : {}),
  ...(knowledgeFiles ? { knowledgeFiles } : {}),
  ...(connections
    ? {
        oauth: {
          connections,
          redirectUris: {
            ...(configured.instagram ? { instagram: env.META_REDIRECT_URI! } : {}),
            ...(configured.linkedin ? { linkedin: env.LINKEDIN_REDIRECT_URI! } : {}),
          },
          metaAppSecret: env.META_APP_SECRET ?? null,
        },
      }
    : {}),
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

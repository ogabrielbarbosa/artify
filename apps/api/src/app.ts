import type { ActionDeps, AiPort, CardMediaPort, JobsPort, KnowledgeFilesPort, RequestContext } from '@repo/core'
import type { Sql } from '@repo/db'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Hono } from 'hono'
import { except } from 'hono/combine'
import { cors } from 'hono/cors'
import { actionErrorResponse } from './http.js'
import { auth } from './middleware/auth.js'
import { company } from './middleware/company.js'
import { accountRoutes } from './routes/accounts.js'
import { adminRoutes } from './routes/admin.js'
import { creatorRoutes } from './routes/creators.js'
import { meRoutes } from './routes/me.js'
import { pipelineRoutes } from './routes/pipeline.js'
import { postRoutes } from './routes/posts.js'
import { researchRoutes } from './routes/research.js'
import { workspaceRoutes } from './routes/workspace.js'
import { cardMediaRoutes } from './routes/card-media.js'
import { knowledgeRoutes } from './routes/knowledge.js'
import { publishingRoutes } from './routes/publishing.js'
import { connectionRoutes, PUBLIC_CONNECTION_PATHS, type OAuthHttpDeps } from './routes/connections.js'
import { audienceRoutes } from './routes/audience.js'
import { carouselRoutes } from './routes/carousel.js'
import { canvasRoutes } from './routes/canvas.js'
import { carouselEditorRoutes } from './routes/carousel-editor.js'
import { extensionRoutes } from './routes/extension.js'
import { jobRoutes } from './routes/jobs.js'

/**
 * `ai` só existe com o Gemini configurado (sem ele a busca responde
 * `not_configured`). `webOrigins` são as origens do app web liberadas no CORS
 * (env `WEB_ORIGIN`, lista separada por vírgula; padrão `DEFAULT_WEB_ORIGIN`).
 */
export type AppDeps = {
  sql: Sql
  supabase: SupabaseClient
  jobs: JobsPort
  ai?: AiPort
  webOrigins?: string[]
  /** Magic link de uso único do usuário (service role); sem ele `POST /v1/extension/link` responde `503 not_configured`. */
  magicLink?: MagicLinkPort
  /** Origens da extensão do navegador (`EXTENSION_ORIGINS`), liberadas no CORS junto com as do web. */
  extensionOrigins?: string[]
  /** H — URL pública do app web (`WEB_PUBLIC_URL`): link do editor de carrossel. */
  webUrl?: string
  // D — conexão oficial e publicação
  /** Redes oficiais configuradas; sem ele as conexões respondem `503 not_configured`. */
  oauth?: OAuthHttpDeps
  /** Storage da mídia do card (service role); sem ele as rotas de mídia respondem `503 not_configured`. */
  media?: CardMediaPort
  /** Storage das fotos do carrossel (bucket `carousel-photos`); sem ele as rotas de foto respondem `503 not_configured`. */
  photos?: CardMediaPort
  /** Storage da base de conhecimento (bucket `knowledge-files`); sem ele enviar PDF e abrir o arquivo respondem `503 not_configured`. */
  knowledgeFiles?: KnowledgeFilesPort
  /** Gerar imagem com IA do Canva está ligado (`GEMINI_API_KEY` + `GEMINI_MODEL_IMAGE`); sem ele, pedir por `prompt` responde `503 not_configured`. */
  imageGeneration?: boolean
}

/** Gera o magic link do e-mail sem enviá-lo e devolve só o hash do token (`verifyOtp({ token_hash, type: 'magiclink' })`). */
export type MagicLinkPort = (email: string) => Promise<{ tokenHash: string }>

export const DEFAULT_WEB_ORIGIN = 'http://localhost:3000'
export type AppEnv = { Variables: { userId: string; ctx: RequestContext } }

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  const allowed = new Set(deps.webOrigins?.length ? deps.webOrigins : [DEFAULT_WEB_ORIGIN])
  const corsAllowed = new Set([...allowed, ...(deps.extensionOrigins ?? [])])

  // Antes da auth: o preflight (OPTIONS) não leva token e é respondido aqui.
  app.use(
    '/v1/*',
    cors({
      // Origem fora da lista: sem header, o navegador barra.
      origin: (origin) => (corsAllowed.has(origin) ? origin : null),
      allowHeaders: ['authorization', 'content-type', 'x-company-id', 'x-client'],
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  )

  app.get('/v1/health', (c) => c.json({ ok: true }))

  // Tudo em /v1 exige usuário e company, menos o health e as rotas públicas do OAuth
  // (authorize, callback, deauthorize e data-deletion: quem chama é o navegador vindo da rede ou a Meta).
  app.use(
    '/v1/*',
    except(
      (c) => c.req.path === '/v1/health' || PUBLIC_CONNECTION_PATHS.test(c.req.path),
      auth(deps.supabase),
      company(deps.sql),
    ),
  )
  app.route('/v1/me', meRoutes(deps.sql))
  const actions: ActionDeps = {
    sql: deps.sql,
    jobs: deps.jobs,
    ...(deps.ai ? { ai: deps.ai } : {}),
    ...(deps.media ? { media: deps.media } : {}),
    ...(deps.photos ? { photos: deps.photos } : {}),
    ...(deps.knowledgeFiles ? { knowledgeFiles: deps.knowledgeFiles } : {}),
    ...(deps.webUrl ? { webUrl: deps.webUrl } : {}),
    ...(deps.imageGeneration ? { imageGeneration: true } : {}),
  }
  app.route('/v1', accountRoutes(actions))
  app.route('/v1', creatorRoutes(actions))
  app.route('/v1', pipelineRoutes(actions))
  app.route('/v1', carouselEditorRoutes(actions))
  app.route('/v1', canvasRoutes(actions))
  app.route('/v1', postRoutes(actions))
  app.route('/v1', researchRoutes(actions))
  app.route('/v1', workspaceRoutes(actions))
  app.route('/v1', adminRoutes())
  // D — conexão oficial e publicação
  app.route(
    '/v1',
    connectionRoutes({ sql: deps.sql, actions, oauth: deps.oauth, webOrigins: [...allowed], media: Boolean(deps.media) }),
  )
  app.route('/v1', cardMediaRoutes(actions))
  app.route('/v1', knowledgeRoutes(actions))
  app.route('/v1', publishingRoutes(actions))
  // E — comentários e carrossel
  app.route('/v1', audienceRoutes(actions))
  app.route('/v1', carouselRoutes(actions))
  // I — coletas
  app.route('/v1', jobRoutes(actions))
  // Extensão do navegador
  app.route('/v1', extensionRoutes(deps.sql, deps.magicLink))

  app.onError((err, c) => {
    const mapped = actionErrorResponse(c, err)
    if (mapped) return mapped
    console.error(err)
    return c.json({ error: 'internal' }, 500)
  })

  return app
}

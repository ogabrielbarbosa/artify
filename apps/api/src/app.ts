import type { ActionDeps, AiPort, JobsPort, RequestContext } from '@repo/core'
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
import { meRoutes } from './routes/me.js'
import { pipelineRoutes } from './routes/pipeline.js'
import { postRoutes } from './routes/posts.js'
import { redditRoutes } from './routes/reddit.js'
import { workspaceRoutes } from './routes/workspace.js'

/**
 * `ai` só existe com o Gemini configurado (sem ele a busca responde
 * `not_configured`). `webOrigin` é a origem do app web liberada no CORS
 * (env `WEB_ORIGIN`, padrão `DEFAULT_WEB_ORIGIN`).
 */
export type AppDeps = { sql: Sql; supabase: SupabaseClient; jobs: JobsPort; ai?: AiPort; webOrigin?: string }

export const DEFAULT_WEB_ORIGIN = 'http://localhost:3000'
export type AppEnv = { Variables: { userId: string; ctx: RequestContext } }

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  // Antes da auth: o preflight (OPTIONS) não leva token e é respondido aqui.
  app.use(
    '/v1/*',
    cors({
      origin: deps.webOrigin ?? DEFAULT_WEB_ORIGIN,
      allowHeaders: ['authorization', 'content-type', 'x-company-id'],
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  )

  app.get('/v1/health', (c) => c.json({ ok: true }))

  // Tudo em /v1 exige usuário e company, menos o health.
  app.use('/v1/*', except('/v1/health', auth(deps.supabase), company(deps.sql)))
  app.route('/v1/me', meRoutes(deps.sql))
  const actions: ActionDeps = { sql: deps.sql, jobs: deps.jobs, ...(deps.ai ? { ai: deps.ai } : {}) }
  app.route('/v1', accountRoutes(actions))
  app.route('/v1', redditRoutes(actions))
  app.route('/v1', pipelineRoutes(actions))
  app.route('/v1', postRoutes(actions))
  app.route('/v1', workspaceRoutes(actions))
  app.route('/v1', adminRoutes())

  app.onError((err, c) => {
    const mapped = actionErrorResponse(c, err)
    if (mapped) return mapped
    console.error(err)
    return c.json({ error: 'internal' }, 500)
  })

  return app
}

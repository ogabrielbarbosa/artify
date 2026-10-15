import type { JobsPort, RequestContext } from '@repo/core'
import type { Sql } from '@repo/db'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Hono } from 'hono'
import { except } from 'hono/combine'
import { actionErrorResponse } from './http.js'
import { auth } from './middleware/auth.js'
import { company } from './middleware/company.js'
import { accountRoutes } from './routes/accounts.js'
import { meRoutes } from './routes/me.js'
import { pipelineRoutes } from './routes/pipeline.js'
import { redditRoutes } from './routes/reddit.js'

export type AppDeps = { sql: Sql; supabase: SupabaseClient; jobs: JobsPort }
export type AppEnv = { Variables: { userId: string; ctx: RequestContext } }

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  app.get('/v1/health', (c) => c.json({ ok: true }))

  // Tudo em /v1 exige usuário e company, menos o health.
  app.use('/v1/*', except('/v1/health', auth(deps.supabase), company(deps.sql)))
  app.route('/v1/me', meRoutes(deps.sql))
  const actions = { sql: deps.sql, jobs: deps.jobs }
  app.route('/v1', accountRoutes(actions))
  app.route('/v1', redditRoutes(actions))
  app.route('/v1', pipelineRoutes(actions))

  app.onError((err, c) => {
    const mapped = actionErrorResponse(c, err)
    if (mapped) return mapped
    console.error(err)
    return c.json({ error: 'internal' }, 500)
  })

  return app
}

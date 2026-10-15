import type { RequestContext } from '@repo/core'
import type { Sql } from '@repo/db'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Hono } from 'hono'
import { except } from 'hono/combine'
import { auth } from './middleware/auth.js'
import { company } from './middleware/company.js'
import { meRoutes } from './routes/me.js'

export type AppDeps = { sql: Sql; supabase: SupabaseClient }
export type AppEnv = { Variables: { userId: string; ctx: RequestContext } }

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  app.get('/v1/health', (c) => c.json({ ok: true }))

  // Tudo em /v1 exige usuário e company, menos o health.
  app.use('/v1/*', except('/v1/health', auth(deps.supabase), company(deps.sql)))
  app.route('/v1/me', meRoutes(deps.sql))

  app.onError((err, c) => {
    console.error(err)
    return c.json({ error: 'internal' }, 500)
  })

  return app
}

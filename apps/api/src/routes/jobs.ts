import { cancelJob, type ActionDeps } from '@repo/core'
import { Hono } from 'hono'
import type { AppEnv } from '../app.js'

/** I — coletas: cancelar um job na fila ou rodando (a leitura é pelo Supabase). Montado em `/v1`. */
export function jobRoutes(deps: ActionDeps) {
  return new Hono<AppEnv>().post('/jobs/:id/cancel', async (c) => {
    return c.json(await cancelJob(deps, c.get('ctx'), c.req.param('id')))
  })
}

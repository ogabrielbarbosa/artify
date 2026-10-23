import { cancelPublication, publishNow, schedulePublication, type ActionDeps } from '@repo/core'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'

const PublishBody = z.object({ force: z.boolean().optional() })
const ScheduleBody = z.object({ plannedFor: z.string().optional() })

/** Corpo opcional: sem corpo vale `{}`. */
async function optionalBody<T extends z.ZodType>(c: Parameters<typeof readBody>[0], schema: T) {
  const len = c.req.header('content-length')
  if (!c.req.header('content-type')?.includes('json') || len === '0') return schema.parse({}) as z.infer<T>
  return readBody(c, schema)
}

/** Publicar agora, agendar e cancelar (o worker publica; o core valida). */
export function publishingRoutes(actions: ActionDeps) {
  const app = new Hono<AppEnv>()

  app.post('/pipeline/:id/publish', async (c) => {
    const body = await optionalBody(c, PublishBody)
    if (!body) return invalidBody(c)
    return c.json(await publishNow(actions, c.get('ctx'), c.req.param('id'), body), 202)
  })

  app.post('/pipeline/:id/schedule', async (c) => {
    const body = await optionalBody(c, ScheduleBody)
    if (!body) return invalidBody(c)
    return c.json(await schedulePublication(actions, c.get('ctx'), c.req.param('id'), body))
  })

  app.delete('/pipeline/:id/schedule', async (c) => c.json(await cancelPublication(actions, c.get('ctx'), c.req.param('id'))))

  return app
}

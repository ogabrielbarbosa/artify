import {
  completeCardMediaUpload,
  createCardMediaUpload,
  deleteCardMedia,
  reorderCardMedia,
  type ActionDeps,
} from '@repo/core'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'

const CreateBody = z.object({
  kind: z.enum(['video', 'image', 'document']),
  mime: z.string().min(1),
  bytes: z.number().int().positive(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  durationSeconds: z.number().positive().optional(),
})
const OrderBody = z.object({ mediaIds: z.array(z.string()).max(40) })

/** Mídia do card: o navegador sobe direto ao Storage com a URL assinada daqui. */
export function cardMediaRoutes(actions: ActionDeps) {
  const app = new Hono<AppEnv>()

  app.post('/pipeline/:id/media', async (c) => {
    const body = await readBody(c, CreateBody)
    if (!body) return invalidBody(c)
    return c.json(await createCardMediaUpload(actions, c.get('ctx'), c.req.param('id'), body), 201)
  })

  app.post('/pipeline/:id/media/:mediaId/complete', async (c) =>
    c.json({ media: await completeCardMediaUpload(actions, c.get('ctx'), c.req.param('id'), c.req.param('mediaId')) }),
  )

  app.patch('/pipeline/:id/media/order', async (c) => {
    const body = await readBody(c, OrderBody)
    if (!body) return invalidBody(c)
    return c.json({ media: await reorderCardMedia(actions, c.get('ctx'), c.req.param('id'), body.mediaIds) })
  })

  app.delete('/pipeline/:id/media/:mediaId', async (c) => {
    await deleteCardMedia(actions, c.get('ctx'), c.req.param('id'), c.req.param('mediaId'))
    return c.body(null, 204)
  })

  return app
}

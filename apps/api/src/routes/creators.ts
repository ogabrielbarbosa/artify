import { createCreator, linkAccountToCreator, removeCreator, updateCreator, type ActionDeps } from '@repo/core'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'

const CreateBody = z.object({
  displayName: z.string(),
  kind: z.enum(['own', 'rival']),
  notes: z.string().nullable().optional(),
})
const UpdateBody = z.object({ displayName: z.string().optional(), notes: z.string().nullable().optional() })
const LinkBody = z.object({ creatorId: z.string() })

/** Pessoas (um creator agrupa uma conta por rede). Montado em `/v1`. */
export function creatorRoutes(deps: ActionDeps) {
  return new Hono<AppEnv>()
    .post('/creators', async (c) => {
      const body = await readBody(c, CreateBody)
      if (!body) return invalidBody(c)
      return c.json(await createCreator(deps, c.get('ctx'), body), 201)
    })
    .patch('/creators/:id', async (c) => {
      const body = await readBody(c, UpdateBody)
      if (!body) return invalidBody(c)
      return c.json(await updateCreator(deps, c.get('ctx'), c.req.param('id'), body))
    })
    .delete('/creators/:id', async (c) => {
      await removeCreator(deps, c.get('ctx'), c.req.param('id'))
      return c.body(null, 204)
    })
    .post('/accounts/:id/creator', async (c) => {
      const body = await readBody(c, LinkBody)
      if (!body) return invalidBody(c)
      return c.json(await linkAccountToCreator(deps, c.get('ctx'), { accountId: c.req.param('id'), creatorId: body.creatorId }))
    })
}

import { addAccount, analyzePostUrl, ingestAccountNow, removeAccount, syncAccountNow, syncProfileNow, type ActionDeps } from '@repo/core'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'

// `handle` segue como sinônimo de `input` para o web atual (até a Task 11).
const AddAccountBody = z
  .object({
    input: z.string().optional(),
    handle: z.string().optional(),
    kind: z.enum(['own', 'rival']),
    creatorId: z.string().optional(),
    displayName: z.string().optional(),
  })
  .refine((b) => b.input !== undefined || b.handle !== undefined)
const AnalyzeBody = z.object({ url: z.string() })

/** Contas e posts avulsos do Instagram. Montado em `/v1`. */
export function accountRoutes(deps: ActionDeps) {
  return new Hono<AppEnv>()
    .post('/accounts', async (c) => {
      const body = await readBody(c, AddAccountBody)
      if (!body) return invalidBody(c)
      const { input, handle, ...rest } = body
      return c.json(await addAccount(deps, c.get('ctx'), { ...rest, input: (input ?? handle)! }), 201)
    })
    .delete('/accounts/:id', async (c) => {
      await removeAccount(deps, c.get('ctx'), c.req.param('id'))
      return c.body(null, 204)
    })
    .post('/accounts/:id/sync', async (c) => {
      return c.json(await syncAccountNow(deps, c.get('ctx'), c.req.param('id')), 202)
    })
    .post('/accounts/:id/ingest', async (c) => {
      return c.json(await ingestAccountNow(deps, c.get('ctx'), c.req.param('id')), 202)
    })
    .post('/accounts/:id/sync-profile', async (c) => {
      return c.json(await syncProfileNow(deps, c.get('ctx'), c.req.param('id')), 202)
    })
    .post('/posts/analyze', async (c) => {
      const body = await readBody(c, AnalyzeBody)
      if (!body) return invalidBody(c)
      return c.json(await analyzePostUrl(deps, c.get('ctx'), body.url), 202)
    })
}

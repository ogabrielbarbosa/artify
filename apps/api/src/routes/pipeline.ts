import {
  adaptPipelineCard,
  createPipelineCard,
  deletePipelineCard,
  reorderPipelineCard,
  updatePipelineCard,
  type ActionDeps,
} from '@repo/core'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'

const Status = z.enum(['idea', 'script', 'ready', 'published'])
const Platform = z.enum(['instagram', 'linkedin'])
const Format = z.enum(['reel', 'carousel', 'text', 'image', 'document', 'video'])
const Title = z.string().trim().min(1)

// O `content` é validado no core, pelo schema do formato (erro `invalid_content`).
const CreateBody = z.object({
  title: Title,
  platform: Platform,
  format: Format,
  status: Status.optional(),
  sourcePostId: z.string().optional(),
  sourceRedditPostId: z.string().optional(),
  sourceResearchIdeaId: z.string().optional(),
  content: z.unknown().optional(),
  research: z.string().optional(),
  parentCardId: z.string().optional(),
  plannedFor: z.string().nullable().optional(),
})
const AdaptBody = z.object({ platform: Platform, format: Format })
const UpdateBody = z.object({
  title: Title.optional(),
  format: Format.optional(),
  status: Status.optional(),
  content: z.record(z.string(), z.unknown()).optional(),
  // Sem `appendResearch`: o acréscimo é só do MCP. O limite de tamanho é validado no core.
  research: z.string().optional(),
  publishedPostId: z.string().nullable().optional(),
  plannedFor: z.string().nullable().optional(),
  expectedUpdatedAt: z.iso.datetime({ offset: true }).optional(),
})
const MoveBody = z.object({
  status: Status,
  beforeCardId: z.string().nullable().optional(),
  afterCardId: z.string().nullable().optional(),
})

/** Cards do pipeline (escrita; o web lê pelo Supabase). Montado em `/v1`. */
export function pipelineRoutes(deps: ActionDeps) {
  return new Hono<AppEnv>()
    .post('/pipeline', async (c) => {
      const body = await readBody(c, CreateBody)
      if (!body) return invalidBody(c)
      return c.json({ card: await createPipelineCard(deps, c.get('ctx'), body) }, 201)
    })
    .patch('/pipeline/:id', async (c) => {
      const body = await readBody(c, UpdateBody)
      if (!body) return invalidBody(c)
      return c.json({ card: await updatePipelineCard(deps, c.get('ctx'), c.req.param('id'), body) })
    })
    .post('/pipeline/:id/adapt', async (c) => {
      const body = await readBody(c, AdaptBody)
      if (!body) return invalidBody(c)
      return c.json({ card: await adaptPipelineCard(deps, c.get('ctx'), { cardId: c.req.param('id'), ...body }) }, 201)
    })
    .post('/pipeline/:id/move', async (c) => {
      const body = await readBody(c, MoveBody)
      if (!body) return invalidBody(c)
      return c.json({ card: await reorderPipelineCard(deps, c.get('ctx'), c.req.param('id'), body) })
    })
    .delete('/pipeline/:id', async (c) => {
      await deletePipelineCard(deps, c.get('ctx'), c.req.param('id'))
      return c.body(null, 204)
    })
}

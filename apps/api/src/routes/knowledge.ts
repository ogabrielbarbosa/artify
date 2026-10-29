import {
  addKnowledgeLink,
  completeKnowledgeUpload,
  createKnowledgeUpload,
  deleteKnowledgeItem,
  knowledgeFileUrl,
  type ActionDeps,
} from '@repo/core'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'

const LinkBody = z.object({ url: z.string().min(1) })
const UploadBody = z.object({ filename: z.string().min(1), bytes: z.number().int().positive() })

/** Base de conhecimento: a lista o web lê do Supabase; aqui só o que tem efeito (e a URL do arquivo). */
export function knowledgeRoutes(actions: ActionDeps) {
  return new Hono<AppEnv>()
    .post('/knowledge', async (c) => {
      const body = await readBody(c, LinkBody)
      if (!body) return invalidBody(c)
      return c.json(await addKnowledgeLink(actions, c.get('ctx'), body), 201)
    })
    .post('/knowledge/upload', async (c) => {
      const body = await readBody(c, UploadBody)
      if (!body) return invalidBody(c)
      return c.json(await createKnowledgeUpload(actions, c.get('ctx'), body), 201)
    })
    .post('/knowledge/:id/complete', async (c) =>
      c.json(await completeKnowledgeUpload(actions, c.get('ctx'), { id: c.req.param('id') })),
    )
    .get('/knowledge/:id/file', async (c) => c.json(await knowledgeFileUrl(actions, c.get('ctx'), { id: c.req.param('id') })))
    .delete('/knowledge/:id', async (c) => {
      await deleteKnowledgeItem(actions, c.get('ctx'), { id: c.req.param('id') })
      return c.body(null, 204)
    })
}

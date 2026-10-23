import { collectComments, updateAudienceQuestion, type ActionDeps } from '@repo/core'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'

const PatchBody = z.object({
  status: z.enum(['open', 'used', 'dismissed']),
  cardId: z.string().nullable().optional(),
})

/** E — perguntas do público (leitura pelo Supabase): status e "Ler comentários agora". Montado em `/v1`. */
export function audienceRoutes(deps: ActionDeps) {
  return new Hono<AppEnv>()
    .post('/audience-questions/collect', async (c) => c.json(await collectComments(deps, c.get('ctx')), 202))
    .patch('/audience-questions/:id', async (c) => {
      const body = await readBody(c, PatchBody)
      if (!body) return invalidBody(c)
      const question = await updateAudienceQuestion(deps, c.get('ctx'), {
        questionId: c.req.param('id'),
        status: body.status,
        ...(body.cardId ? { cardId: body.cardId } : {}),
      })
      return c.json({ question })
    })
}

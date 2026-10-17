import { deletePosts, reanalyzePosts, searchPosts, type ActionDeps } from '@repo/core'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'

// O tamanho da lista (1 a 50) é regra do core.
const IdsBody = z.object({ postIds: z.array(z.string()) })
const SearchQuery = z.object({
  q: z.string().trim().min(1),
  kind: z.enum(['own', 'rival', 'reference']).optional(),
  platform: z.enum(['instagram', 'linkedin']).optional(),
  limit: z.coerce.number().int().optional(),
})

/** Posts: apagar, reanalisar e busca semântica. Montado em `/v1`. */
export function postRoutes(deps: ActionDeps) {
  return new Hono<AppEnv>()
    .post('/posts/delete', async (c) => {
      const body = await readBody(c, IdsBody)
      if (!body) return invalidBody(c)
      return c.json(await deletePosts(deps, c.get('ctx'), body.postIds))
    })
    .post('/posts/reanalyze', async (c) => {
      const body = await readBody(c, IdsBody)
      if (!body) return invalidBody(c)
      return c.json(await reanalyzePosts(deps, c.get('ctx'), body.postIds), 202)
    })
    .get('/posts/search', async (c) => {
      const parsed = SearchQuery.safeParse(c.req.query())
      if (!parsed.success) return invalidBody(c)
      const { q, kind, platform, limit } = parsed.data
      const hits = await searchPosts(deps, c.get('ctx'), {
        query: q,
        ...(kind === undefined ? {} : { kind }),
        ...(platform === undefined ? {} : { platform }),
        ...(limit === undefined ? {} : { limit }),
      })
      return c.json({ hits })
    })
}

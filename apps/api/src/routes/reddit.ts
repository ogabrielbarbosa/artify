import { addSubreddit, removeSubreddit, syncRedditNow, type ActionDeps } from '@repo/core'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'

const AddSubredditBody = z.object({ name: z.string() })

/** Subreddits seguidos e coleta do Reddit. Montado em `/v1`. */
export function redditRoutes(deps: ActionDeps) {
  return new Hono<AppEnv>()
    .post('/subreddits', async (c) => {
      const body = await readBody(c, AddSubredditBody)
      if (!body) return invalidBody(c)
      return c.json(await addSubreddit(deps, c.get('ctx'), body.name), 201)
    })
    .delete('/subreddits/:id', async (c) => {
      await removeSubreddit(deps, c.get('ctx'), c.req.param('id'))
      return c.body(null, 204)
    })
    .post('/reddit/sync', async (c) => {
      return c.json(await syncRedditNow(deps, c.get('ctx')), 202)
    })
}

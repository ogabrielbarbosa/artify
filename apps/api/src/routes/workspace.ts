import { setSubredditActive, updateCompany, updateProfile, type ActionDeps } from '@repo/core'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'

// Nome vazio e patch sem campos são regra do core (`invalid_body`).
const CompanyBody = z.object({ name: z.string().optional(), niche: z.string().nullable().optional() })
const ProfileBody = z.object({ name: z.string() })
const SubredditBody = z.object({ isActive: z.boolean() })

/** Configurações do workspace: company, perfil e subreddits seguidos. Montado em `/v1`. */
export function workspaceRoutes(deps: ActionDeps) {
  return new Hono<AppEnv>()
    .patch('/company', async (c) => {
      const body = await readBody(c, CompanyBody)
      if (!body) return invalidBody(c)
      return c.json({ company: await updateCompany(deps, c.get('ctx'), body) })
    })
    .patch('/profile', async (c) => {
      const body = await readBody(c, ProfileBody)
      if (!body) return invalidBody(c)
      return c.json({ profile: await updateProfile(deps, c.get('ctx'), body) })
    })
    .patch('/subreddits/:id', async (c) => {
      const body = await readBody(c, SubredditBody)
      if (!body) return invalidBody(c)
      return c.json({ subreddit: await setSubredditActive(deps, c.get('ctx'), c.req.param('id'), body.isActive) })
    })
}

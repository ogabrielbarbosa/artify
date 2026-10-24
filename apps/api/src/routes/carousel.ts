import { renderCarousel, type ActionDeps } from '@repo/core'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'

/** O visual vem do card/marca; um `template` enviado é ignorado (z.object descarta chaves extras). */
const RenderBody = z.object({ replace: z.boolean().optional() })

/**
 * E — carrossel desenhado: gerar as imagens do card no template dele. Montado em
 * `/v1`. (H: o visual e a prévia JPEG saíram; o visual é o template, e a prévia
 * roda no navegador.)
 */
export function carouselRoutes(deps: ActionDeps) {
  return new Hono<AppEnv>().post('/pipeline/:id/render', async (c) => {
    const hasBody = c.req.header('content-type')?.includes('json') && c.req.header('content-length') !== '0'
    const body = hasBody ? await readBody(c, RenderBody) : {}
    if (!body) return invalidBody(c)
    return c.json(await renderCarousel(deps, c.get('ctx'), { cardId: c.req.param('id'), ...body }), 202)
  })
}

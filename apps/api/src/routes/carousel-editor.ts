import {
  completeCarouselPhoto,
  createCarouselFromCard,
  createCarouselPhoto,
  deleteCarouselPhoto,
  setCarouselDesign,
  setCarouselMeta,
  setCarouselSlide,
  type ActionDeps,
} from '@repo/core'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'

/**
 * Editor de carrossel: texto e foto de cada slide, CTA/legenda, visual e fotos. Estrutura
 * (criar, remover, reordenar slides) só pelo MCP. Montado em `/v1`.
 */
const SlideBody = z.object({
  title: z.string().optional(),
  body: z.string().optional(),
  photoId: z.string().nullable().optional(),
})
const CarouselBody = z.object({
  cta: z.string().nullable().optional(),
  caption: z.string().nullable().optional(),
})
// Visual: qualquer objeto; o core valida faixas e devolve invalid_args.
const DesignPatchBody = z.object({
  patch: z.record(z.string(), z.unknown()).optional(),
  reset: z.boolean().optional(),
  promote: z.boolean().optional(),
})
const LookBody = z.object({ design: z.record(z.string(), z.unknown()) })
const PhotoBody = z.object({
  bytes: z.number(),
  width: z.number(),
  height: z.number(),
  mime: z.enum(['image/jpeg', 'image/png']).optional(),
  cutoutOf: z.string().optional(),
})
const FromBody = z.object({ platform: z.enum(['instagram', 'linkedin']).optional() })
const opt = <T extends Record<string, unknown>>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as { [K in keyof T]?: Exclude<T[K], undefined> }

export function carouselEditorRoutes(deps: ActionDeps) {
  return new Hono<AppEnv>()
    .patch('/pipeline/:id/slides/:slideId', async (c) => {
      const body = await readBody(c, SlideBody)
      if (!body) return invalidBody(c)
      const r = await setCarouselSlide(deps, c.get('ctx'), { cardId: c.req.param('id'), slideId: c.req.param('slideId'), ...opt(body) })
      return c.json(r)
    })
    .patch('/pipeline/:id/carousel', async (c) => {
      const body = await readBody(c, CarouselBody)
      if (!body) return invalidBody(c)
      return c.json(await setCarouselMeta(deps, c.get('ctx'), { cardId: c.req.param('id'), ...opt(body) }))
    })
    .patch('/pipeline/:id/carousel-design', async (c) => {
      const body = await readBody(c, DesignPatchBody)
      if (!body) return invalidBody(c)
      const cardId = c.req.param('id')
      // promote passa o override do card para a marca: escopo company com o card.
      const scope = body.promote ? 'company' : 'card'
      return c.json(await setCarouselDesign(deps, c.get('ctx'), { cardId, scope, ...opt(body) }))
    })
    .put('/carousel-look', async (c) => {
      const body = await readBody(c, LookBody)
      if (!body) return invalidBody(c)
      return c.json(await setCarouselDesign(deps, c.get('ctx'), { scope: 'company', patch: body.design }))
    })
    .post('/carousel-photos', async (c) => {
      const body = await readBody(c, PhotoBody)
      if (!body) return invalidBody(c)
      const { photoId, uploadUrl } = await createCarouselPhoto(deps, c.get('ctx'), opt(body) as typeof body)
      return c.json({ photoId, uploadUrl }, 201)
    })
    .post('/carousel-photos/:id/complete', async (c) =>
      c.json(await completeCarouselPhoto(deps, c.get('ctx'), { photoId: c.req.param('id') })),
    )
    .delete('/carousel-photos/:id', async (c) => {
      await deleteCarouselPhoto(deps, c.get('ctx'), { photoId: c.req.param('id') })
      return c.body(null, 204)
    })
    .post('/pipeline/:id/carousel-from', async (c) => {
      const body = await readBody(c, FromBody)
      if (!body) return invalidBody(c)
      return c.json(await createCarouselFromCard(deps, c.get('ctx'), { sourceCardId: c.req.param('id'), ...opt(body) }), 201)
    })
}

import {
  applyCarouselTemplate,
  completeCarouselPhoto,
  createCarouselFromCard,
  createCarouselPhoto,
  createCarouselTemplate,
  deleteCarouselPhoto,
  deleteCarouselTemplate,
  removeCarouselSlide,
  setCarouselDesign,
  setCarouselMeta,
  setCarouselSlide,
  setDefaultCarouselTemplate,
  updateCarouselTemplate,
  type ActionDeps,
} from '@repo/core'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'

/** H — editor de carrossel: slides um a um, CTA/legenda/ordem/template e templates da company. Montado em `/v1`. */
const SlideBody = z.object({
  title: z.string().optional(),
  body: z.string().optional(),
  position: z.number().int().min(1).optional(),
  photoId: z.string().nullable().optional(),
})
const CarouselBody = z.object({
  cta: z.string().nullable().optional(),
  caption: z.string().nullable().optional(),
  order: z.array(z.string()).optional(),
  templateId: z.string().optional(),
})
// Visual: qualquer objeto; o core valida faixas e devolve invalid_args.
const DesignPatchBody = z.object({
  patch: z.record(z.string(), z.unknown()).optional(),
  reset: z.boolean().optional(),
  promote: z.boolean().optional(),
})
const LookBody = z.object({ design: z.record(z.string(), z.unknown()) })
const PhotoBody = z.object({ bytes: z.number(), width: z.number(), height: z.number() })
const FromBody = z.object({ platform: z.enum(['instagram', 'linkedin']).optional() })
const Style = z.object({ background: z.string(), accent: z.string(), font: z.string() })
// Listas fechadas e opções validadas no core (invalid_body com o caminho).
const TemplateBody = z.object({
  name: z.string(),
  base: z.enum(['classico', 'tweet']).optional(),
  style: Style.optional(),
  options: z.record(z.string(), z.unknown()).optional(),
  fromTemplateId: z.string().optional(),
})
const TemplatePatch = TemplateBody.omit({ fromTemplateId: true }).partial()

const opt = <T extends Record<string, unknown>>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as { [K in keyof T]?: Exclude<T[K], undefined> }

export function carouselEditorRoutes(deps: ActionDeps) {
  return new Hono<AppEnv>()
    .post('/pipeline/:id/slides', async (c) => {
      const body = await readBody(c, SlideBody)
      if (!body) return invalidBody(c)
      return c.json(strip(await setCarouselSlide(deps, c.get('ctx'), { cardId: c.req.param('id'), ...opt(body) })), 201)
    })
    .patch('/pipeline/:id/slides/:slideId', async (c) => {
      const body = await readBody(c, SlideBody)
      if (!body) return invalidBody(c)
      const r = await setCarouselSlide(deps, c.get('ctx'), { cardId: c.req.param('id'), slideId: c.req.param('slideId'), ...opt(body) })
      return c.json(strip(r))
    })
    .delete('/pipeline/:id/slides/:slideId', async (c) =>
      c.json(await removeCarouselSlide(deps, c.get('ctx'), { cardId: c.req.param('id'), slideId: c.req.param('slideId') })),
    )
    .patch('/pipeline/:id/carousel', async (c) => {
      const body = await readBody(c, CarouselBody)
      if (!body) return invalidBody(c)
      const { templateId, ...meta } = body
      const cardId = c.req.param('id')
      if (templateId !== undefined) {
        const { template } = await applyCarouselTemplate(deps, c.get('ctx'), { cardId, template: templateId })
        if (Object.values(meta).every((v) => v === undefined)) return c.json({ template })
        const { slides } = await setCarouselMeta(deps, c.get('ctx'), { cardId, ...opt(meta) })
        return c.json({ template, slides })
      }
      return c.json(await setCarouselMeta(deps, c.get('ctx'), { cardId, ...opt(meta) }))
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
      const { photoId, uploadUrl } = await createCarouselPhoto(deps, c.get('ctx'), body)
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
    .post('/carousel-templates', async (c) => {
      const body = await readBody(c, TemplateBody)
      if (!body) return invalidBody(c)
      return c.json({ template: await createCarouselTemplate(deps, c.get('ctx'), opt(body) as Parameters<typeof createCarouselTemplate>[2]) }, 201)
    })
    .patch('/carousel-templates/:id', async (c) => {
      const body = await readBody(c, TemplatePatch)
      if (!body) return invalidBody(c)
      return c.json({ template: await updateCarouselTemplate(deps, c.get('ctx'), c.req.param('id'), opt(body) as never) })
    })
    .delete('/carousel-templates/:id', async (c) => c.json(await deleteCarouselTemplate(deps, c.get('ctx'), c.req.param('id'))))
    .post('/carousel-templates/:id/default', async (c) => {
      await setDefaultCarouselTemplate(deps, c.get('ctx'), c.req.param('id'))
      return c.body(null, 204)
    })
}

/** O nome do template é só para o texto da tool. */
const strip = <T extends { templateName?: string }>({ templateName: _t, ...r }: T) => r

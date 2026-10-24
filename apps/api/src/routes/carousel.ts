import { ActionError, getCarouselStyle, renderCarousel, updateCarouselStyle, type ActionDeps } from '@repo/core'
import { and, asc, eq } from 'drizzle-orm'
import { schema, withUser } from '@repo/db'
import {
  ACCENTS,
  avatarToPng,
  BACKGROUNDS,
  FONTS,
  renderSlideSvgs,
  svgToJpeg,
  TEMPLATES,
  type CarouselStyle,
  type CarouselTemplate,
} from '@repo/render'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'
import { createPreviewLimiter } from '../preview-rate.js'

const RenderBody = z.object({ template: z.enum(['classico', 'tweet']).optional(), replace: z.boolean().optional() })
// Validação fina (listas fechadas) no core.
const StyleBody = z.record(z.string(), z.unknown())

/** Slide de exemplo da prévia do visual. */
const SAMPLE = {
  slides: [{ title: 'Seu carrossel com o **seu visual**', body: 'Assim fica um slide: título, texto e a sua marca, sempre no mesmo lugar.' }],
  cta: null,
}

const pick = <T extends string>(v: string | undefined, list: readonly T[], fallback: T): T => {
  if (v === undefined || v === '') return fallback
  if (!list.includes(v as T)) throw new ActionError('invalid_body', `valor fora da lista: ${v}`)
  return v as T
}

/**
 * E — carrossel desenhado: gerar as imagens do card, visual da company e a
 * prévia do visual (renderizada na hora). Montado em `/v1`.
 */
export function carouselRoutes(
  deps: ActionDeps,
  o: { readAvatar?: (path: string) => Promise<Uint8Array | null>; limiter?: (userId: string) => boolean } = {},
) {
  const allow = o.limiter ?? createPreviewLimiter()
  return new Hono<AppEnv>()
    .post('/pipeline/:id/render', async (c) => {
      const hasBody = c.req.header('content-type')?.includes('json') && c.req.header('content-length') !== '0'
      const body = hasBody ? await readBody(c, RenderBody) : {}
      if (!body) return invalidBody(c)
      return c.json(await renderCarousel(deps, c.get('ctx'), { cardId: c.req.param('id'), ...body }), 202)
    })
    .patch('/carousel-style', async (c) => {
      const body = await readBody(c, StyleBody)
      if (!body) return invalidBody(c)
      return c.json({ style: await updateCarouselStyle(deps, c.get('ctx'), body) })
    })
    .get('/carousel-style/preview', async (c) => {
      const ctx = c.get('ctx')
      const saved = await getCarouselStyle(deps, ctx)
      const q = c.req.query()
      const template = pick<CarouselTemplate>(q.template, TEMPLATES, saved.default_template)
      const style: CarouselStyle = {
        background: pick(q.background, Object.keys(BACKGROUNDS) as CarouselStyle['background'][], saved.background),
        accent: pick(q.accent, Object.keys(ACCENTS) as CarouselStyle['accent'][], saved.accent),
        font: pick(q.font, Object.keys(FONTS) as CarouselStyle['font'][], saved.font),
      }
      if (!allow(ctx.userId)) throw new ActionError('rate_limited')
      const [acc] = await withUser(deps.sql, ctx.userId, (tx) =>
        tx
          .select({
            displayName: schema.account.displayName,
            handle: schema.account.handle,
            avatarPath: schema.account.avatarPath,
            isVerified: schema.account.isVerified,
          })
          .from(schema.account)
          .where(and(eq(schema.account.companyId, ctx.companyId), eq(schema.account.kind, 'own')))
          .orderBy(asc(schema.account.platform))
          .limit(1),
      )
      const raw = acc?.avatarPath && o.readAvatar ? await o.readAvatar(acc.avatarPath).catch(() => null) : null
      const { svgs } = await renderSlideSvgs({
        template: { base: template, style, options: {} },
        brand: {
          displayName: acc?.displayName?.trim() || acc?.handle || 'Seu nome',
          handle: acc?.handle ?? 'seu.perfil',
          avatarPng: raw ? await avatarToPng(raw) : null,
          isVerified: acc?.isVerified ?? false,
        },
        ...SAMPLE,
      })
      const jpeg = await svgToJpeg(svgs[0]!)
      return c.body(jpeg as Uint8Array<ArrayBuffer>, 200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=300' })
    })
}

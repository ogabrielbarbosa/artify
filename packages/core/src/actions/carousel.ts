import { and, eq, inArray, isNull } from 'drizzle-orm'
import { schema, withUser, type Tx } from '@repo/db'
import {
  ACCENTS,
  BACKGROUNDS,
  DEFAULT_STYLE,
  DEFAULT_TEMPLATE,
  FONTS,
  renderHash,
  TEMPLATES,
  type CarouselStyle,
  type CarouselTemplate,
  type SlideWarning,
} from '@repo/render/hash'
import type { RequestContext } from '../context.js'
import { ActionError, originOf, type ActionDeps } from './deps.js'
import { lockCard } from './pipeline.js'

/**
 * E — carrossel desenhado por template. O core valida e enfileira; quem desenha
 * é o worker (`render_carousel`). Do `@repo/render` só entra o subpath `hash`
 * (JS puro, sem sharp).
 */
export type CarouselStyleOut = { default_template: CarouselTemplate } & CarouselStyle

const SLIDE_LIMIT = { instagram: 20, linkedin: 50 } as const
const TITLE_MAX = 200
const BODY_MAX = 1200

const DEFAULTS: CarouselStyleOut = { default_template: DEFAULT_TEMPLATE, ...DEFAULT_STYLE }

async function styleOf(tx: Tx, companyId: string): Promise<CarouselStyleOut> {
  const [row] = await tx.select().from(schema.carouselStyle).where(eq(schema.carouselStyle.companyId, companyId))
  if (!row) return { ...DEFAULTS }
  return { default_template: row.defaultTemplate, background: row.background, accent: row.accent, font: row.font }
}

export async function getCarouselStyle(deps: ActionDeps, ctx: RequestContext): Promise<CarouselStyleOut> {
  return withUser(deps.sql, ctx.userId, (tx) => styleOf(tx, ctx.companyId))
}

/** Patch parcial (upsert); valores fora das listas fechadas → `invalid_body`. */
export async function updateCarouselStyle(
  deps: ActionDeps,
  ctx: RequestContext,
  patch: Partial<Record<keyof CarouselStyleOut, unknown>>,
): Promise<CarouselStyleOut> {
  const allowed: Record<keyof CarouselStyleOut, readonly string[]> = {
    default_template: TEMPLATES,
    background: Object.keys(BACKGROUNDS),
    accent: Object.keys(ACCENTS),
    font: Object.keys(FONTS),
  }
  const keys = Object.keys(patch ?? {})
  if (keys.length === 0) throw new ActionError('invalid_body', 'nada para mudar')
  for (const k of keys) {
    const list = allowed[k as keyof CarouselStyleOut]
    if (!list) throw new ActionError('invalid_body', `campo desconhecido: ${k}`)
    if (!list.includes(String(patch[k as keyof CarouselStyleOut]))) {
      throw new ActionError('invalid_body', `${k}: use ${list.join(', ')}`)
    }
  }
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const next = { ...(await styleOf(tx, ctx.companyId)), ...(patch as Partial<CarouselStyleOut>) }
    const values = {
      defaultTemplate: next.default_template,
      background: next.background,
      accent: next.accent,
      font: next.font,
      updatedAt: new Date(),
      updatedBy: ctx.userId,
    }
    await tx
      .insert(schema.carouselStyle)
      .values({ companyId: ctx.companyId, ...values })
      .onConflictDoUpdate({ target: schema.carouselStyle.companyId, set: values })
    return next
  })
}

type Slides = { slides: { title: string; body: string }[]; cta: string | null }
function slidesOf(content: unknown): Slides {
  const c = (content ?? {}) as { slides?: unknown; cta?: unknown }
  const slides = Array.isArray(c.slides)
    ? c.slides.map((s) => ({ title: String((s as { title?: unknown })?.title ?? ''), body: String((s as { body?: unknown })?.body ?? '') }))
    : []
  return { slides, cta: typeof c.cta === 'string' ? c.cta : null }
}

/**
 * Valida o card e enfileira o `render_carousel`. Carrossel do Instagram ou
 * documento do LinkedIn; 1..20 (Instagram) ou 1..50 (documento) slides, nenhum
 * vazio, título ≤ 200 e texto ≤ 1200; nunca com publicação agendada ou em
 * andamento; com mídia subida à mão só com `replace`.
 */
export async function renderCarousel(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { cardId: string; template?: CarouselTemplate; replace?: boolean },
): Promise<{ jobId: string; slideCount: number; template: CarouselTemplate }> {
  if (a.template !== undefined && !TEMPLATES.includes(a.template)) throw new ActionError('invalid_args', 'template: classico ou tweet')
  const { template, slideCount, cardId } = await withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockCard(tx, ctx, a.cardId)
    const ok = (card.platform === 'instagram' && card.format === 'carousel') || (card.platform === 'linkedin' && card.format === 'document')
    if (!ok) throw new ActionError('invalid_format', 'só carrossel do Instagram ou documento do LinkedIn viram imagens')
    const { slides } = slidesOf(card.content)
    const max = SLIDE_LIMIT[card.platform as 'instagram' | 'linkedin']
    if (slides.length === 0) throw new ActionError('invalid_content', 'slides: escreva ao menos 1 slide')
    if (slides.length > max) throw new ActionError('invalid_content', `slides: no máximo ${max}`)
    for (const [i, s] of slides.entries()) {
      if (!s.title.trim() && !s.body.trim()) throw new ActionError('invalid_content', `slides.${i}: título e texto vazios`)
      if ([...s.title].length > TITLE_MAX) throw new ActionError('invalid_content', `slides.${i}.title: até ${TITLE_MAX} caracteres`)
      if ([...s.body].length > BODY_MAX) throw new ActionError('invalid_content', `slides.${i}.body: até ${BODY_MAX} caracteres`)
    }
    if (card.publishStatus === 'scheduled' || card.publishStatus === 'publishing' || card.publishStatus === 'published') {
      throw new ActionError('conflict', 'a publicação do card está agendada ou em andamento; cancele antes de gerar as imagens')
    }
    const manual = await tx
      .select({ id: schema.cardMedia.id })
      .from(schema.cardMedia)
      .where(
        and(
          eq(schema.cardMedia.cardId, card.id),
          eq(schema.cardMedia.companyId, ctx.companyId),
          isNull(schema.cardMedia.renderId),
          inArray(schema.cardMedia.kind, ['image', 'document']),
        ),
      )
    if (manual.length && !a.replace) {
      throw new ActionError('conflict', `o card tem ${manual.length} imagens enviadas; gere com replace para substituir`)
    }
    const style = await styleOf(tx, ctx.companyId)
    return { template: a.template ?? style.default_template, slideCount: slides.length, cardId: card.id }
  })
  const { jobId } = await deps.jobs.enqueueRenderCarousel({ companyId: ctx.companyId, cardId, template, ...originOf(ctx) })
  return { jobId, slideCount, template }
}

export type CardRenderInfo = {
  template: CarouselTemplate
  created_at: string
  slide_count: number
  stale: boolean
  warnings: SlideWarning[]
}

/** O último render do card e se ficou desatualizado (texto ou visual mudou depois). */
export async function cardRenderInfo(
  tx: Tx,
  companyId: string,
  card: { id: string; content: unknown },
): Promise<CardRenderInfo | null> {
  const [r] = await tx
    .select()
    .from(schema.carouselRender)
    .where(and(eq(schema.carouselRender.cardId, card.id), eq(schema.carouselRender.companyId, companyId)))
  if (!r) return null
  const style = await styleOf(tx, companyId)
  const { slides, cta } = slidesOf(card.content)
  const hash = renderHash({
    template: r.template,
    style: { background: style.background, accent: style.accent, font: style.font },
    slides,
    cta,
  })
  return {
    template: r.template,
    created_at: new Date(r.createdAt).toISOString(),
    slide_count: r.slideCount,
    stale: hash !== r.contentHash,
    warnings: (r.warnings ?? []) as SlideWarning[],
  }
}


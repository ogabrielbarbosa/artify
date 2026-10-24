import { and, eq } from 'drizzle-orm'
import { schema, withUser, type Platform, type Tx } from '@repo/db'
import { fitSlides } from '@repo/render/fit'
import { FIT_HINTS, RENDER_LIMITS, type SlideWarning } from '@repo/render/hash'
import type { RequestContext } from '../context.js'
import { isSlideCard, lockSlideCard } from './carousel-card.js'
import { listCarouselTemplatesTx, resolveCardTemplate, resolvedOf, type CarouselTemplateOut } from './carousel-templates.js'
import { cardRenderInfo, type CardRenderInfo } from './carousel.js'
import { ActionError, isUuid, type ActionDeps } from './deps.js'
import { createPipelineCard, lockCard } from './pipeline.js'
import { logActivity, newSlideId, normalizeSlides, slidesOf } from './slides.js'

/**
 * H — editor de carrossel: uma ação por slide (o Claude escreve um por vez e o
 * editor aberto vê cada um). Sem `expectedUpdatedAt`: o card fica travado durante
 * a ação e o patch é campo a campo, então escritores em slides diferentes não se
 * pisam.
 */
export type EditorSlide = { id: string; position: number; title: string; body: string }

type CardRow = Awaited<ReturnType<typeof lockCard>>
type Slides = { id: string; title: string; body: string }[]

function contentOf(card: CardRow): { base: Record<string, unknown>; slides: Slides; cta: string | null } {
  const base = card.content && typeof card.content === 'object' ? (card.content as Record<string, unknown>) : {}
  const { slides, cta } = slidesOf(base)
  return { base, slides: normalizeSlides(slides), cta }
}

const LOCKED_PUBLISH = new Set(['scheduled', 'publishing', 'published'])

const editorSlides = (slides: Slides): EditorSlide[] => slides.map((s, i) => ({ id: s.id, position: i + 1, title: s.title, body: s.body }))

function checkSlide(s: { title?: string; body?: string }) {
  if (s.title !== undefined && [...s.title].length > RENDER_LIMITS.titleMax) {
    throw new ActionError('invalid_content', `title: até ${RENDER_LIMITS.titleMax} caracteres`)
  }
  if (s.body !== undefined && [...s.body].length > RENDER_LIMITS.bodyMax) {
    throw new ActionError('invalid_content', `body: até ${RENDER_LIMITS.bodyMax} caracteres`)
  }
}

async function save(tx: Tx, ctx: RequestContext, card: CardRow, content: Record<string, unknown>) {
  await tx
    .update(schema.pipelineCard)
    .set({ content })
    .where(and(eq(schema.pipelineCard.id, card.id), eq(schema.pipelineCard.companyId, ctx.companyId)))
}

/** Avisos de corte do card no template dele (posição 1 = primeiro slide). */
async function fitOf(tx: Tx, ctx: RequestContext, card: CardRow, slides: Slides, cta: string | null) {
  const t = await resolveCardTemplate(tx, ctx.companyId, card.carouselTemplateId)
  // O aviso de corte é ajuda, nunca bloqueio: se a medida falhar (ex.: fonte fora do pacote), o slide salva sem aviso.
  let warnings: SlideWarning[] = []
  try {
    warnings = fitSlides({ template: resolvedOf(t), slides, cta })
  } catch (err) {
    console.error('carrossel: medida do texto falhou', err)
  }
  return { warnings, templateName: t.name }
}

/**
 * Cria (sem `slideId`, na `position` 1-based ou no fim) ou muda um slide (campos
 * dados e, com `position`, a posição). Devolve o slide, o total e o aviso de corte dele.
 */
export async function setCarouselSlide(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { cardId: string; slideId?: string; position?: number; title?: string; body?: string },
): Promise<{ slide: EditorSlide; total: number; fit: SlideWarning[]; templateName: string }> {
  if (a.slideId !== undefined && a.title === undefined && a.body === undefined && a.position === undefined) {
    throw new ActionError('missing_argument', 'mande title, body ou position')
  }
  if (a.position !== undefined && (!Number.isInteger(a.position) || a.position < 1)) {
    throw new ActionError('invalid_args', 'position: inteiro a partir de 1')
  }
  checkSlide(a)
  const fields = (['title', 'body'] as const).filter((k) => a[k] !== undefined)
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockSlideCard(tx, ctx, a.cardId)
    const { base, slides, cta } = contentOf(card)
    let index: number
    if (a.slideId === undefined) {
      const max = RENDER_LIMITS.slides[card.platform as 'instagram' | 'linkedin']
      if (slides.length >= max) throw new ActionError('invalid_content', `slides: no máximo ${max}`)
      index = Math.min((a.position ?? slides.length + 1) - 1, slides.length)
      slides.splice(index, 0, { id: newSlideId(), title: a.title ?? '', body: a.body ?? '' })
      await logActivity(tx, ctx, { cardId: card.id, slideId: slides[index]!.id, action: 'slide_added', fields: [...fields] })
    } else {
      index = slides.findIndex((s) => s.id === a.slideId)
      if (index < 0) throw new ActionError('not_found', 'slide_id')
      const s = slides[index]!
      slides[index] = { ...s, ...(a.title !== undefined ? { title: a.title } : {}), ...(a.body !== undefined ? { body: a.body } : {}) }
      if (fields.length) await logActivity(tx, ctx, { cardId: card.id, slideId: s.id, action: 'slide_set', fields: [...fields] })
      if (a.position !== undefined) {
        const to = Math.min(a.position - 1, slides.length - 1)
        if (to !== index) {
          const [moved] = slides.splice(index, 1)
          slides.splice(to, 0, moved!)
          index = to
          await logActivity(tx, ctx, { cardId: card.id, slideId: s.id, action: 'slide_moved' })
        }
      }
    }
    await save(tx, ctx, card, { ...base, slides })
    const { warnings, templateName } = await fitOf(tx, ctx, card, slides, cta)
    const fit = warnings.filter((w) => w.slide === index + 1)
    return { slide: editorSlides(slides)[index]!, total: slides.length, fit, templateName }
  })
}

export async function removeCarouselSlide(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { cardId: string; slideId: string },
): Promise<{ total: number }> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockSlideCard(tx, ctx, a.cardId)
    const { base, slides } = contentOf(card)
    const index = slides.findIndex((s) => s.id === a.slideId)
    if (index < 0) throw new ActionError('not_found', 'slide_id')
    slides.splice(index, 1)
    await save(tx, ctx, card, { ...base, slides })
    await logActivity(tx, ctx, { cardId: card.id, slideId: a.slideId, action: 'slide_removed' })
    return { total: slides.length }
  })
}

/** CTA, legenda e a ordem inteira dos slides (`order` = todos os ids). */
export async function setCarouselMeta(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { cardId: string; cta?: string | null; caption?: string | null; order?: string[] },
): Promise<{ slides: EditorSlide[] }> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockSlideCard(tx, ctx, a.cardId)
    const { base, slides } = contentOf(card)
    let next = slides
    if (a.order !== undefined) {
      const byId = new Map(slides.map((s) => [s.id, s]))
      if (a.order.length !== slides.length || new Set(a.order).size !== slides.length || a.order.some((id) => !byId.has(id))) {
        throw new ActionError('invalid_args', 'order: mande todos os ids dos slides, cada um uma vez')
      }
      next = a.order.map((id) => byId.get(id)!)
      await logActivity(tx, ctx, { cardId: card.id, action: 'slide_moved' })
    }
    const meta = (['cta', 'caption'] as const).filter((k) => a[k] !== undefined)
    const content: Record<string, unknown> = { ...base, slides: next }
    for (const k of meta) content[k] = a[k]
    await save(tx, ctx, card, content)
    if (meta.length) await logActivity(tx, ctx, { cardId: card.id, action: 'meta_set', fields: [...meta] })
    return { slides: editorSlides(next) }
  })
}

/**
 * Carrossel novo a partir de um card pronto (qualquer formato): mesma rede,
 * formato `carousel` (Instagram) ou `document` (LinkedIn), roteiro, título e
 * pesquisa copiados, ligado pelo `parent_card_id`. Os slides o assistente escreve.
 */
export async function createCarouselFromCard(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { sourceCardId: string; platform?: Platform },
): Promise<{ cardId: string }> {
  if (!isUuid(a.sourceCardId)) throw new ActionError('not_found')
  const [src] = await withUser(deps.sql, ctx.userId, (tx) =>
    tx
      .select({ id: schema.pipelineCard.id, title: schema.pipelineCard.title, platform: schema.pipelineCard.platform, research: schema.pipelineCard.research })
      .from(schema.pipelineCard)
      .where(and(eq(schema.pipelineCard.id, a.sourceCardId), eq(schema.pipelineCard.companyId, ctx.companyId))),
  )
  if (!src) throw new ActionError('not_found')
  const platform = a.platform ?? src.platform
  const card = await createPipelineCard(deps, ctx, {
    title: src.title,
    platform,
    format: platform === 'linkedin' ? 'document' : 'carousel',
    status: 'script',
    research: src.research,
    parentCardId: src.id,
  })
  return { cardId: card.id }
}

export const cardEditorUrl = (webUrl: string, cardId: string): string => `${webUrl.replace(/\/+$/, '')}/carrosseis/${cardId}`

export type CarouselKit = {
  templates: CarouselTemplateOut[]
  default_template_id: string
  fit_hints: typeof FIT_HINTS
  card?: {
    id: string
    title: string
    platform: Platform
    template: CarouselTemplateOut
    slides: EditorSlide[]
    cta: string | null
    caption: string | null
    render: CardRenderInfo | null
    editor_url: string
  }
}

/** Tudo o que o assistente precisa para escrever o carrossel: templates, limites e (com `cardId`) o card. */
export async function getCarouselKit(deps: ActionDeps, ctx: RequestContext, a: { cardId?: string; webUrl: string }): Promise<CarouselKit> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const templates = await listCarouselTemplatesTx(tx, ctx.companyId)
    const def = await resolveCardTemplate(tx, ctx.companyId, null)
    const kit: CarouselKit = { templates, default_template_id: def.id, fit_hints: FIT_HINTS }
    if (a.cardId === undefined) return kit
    if (!isUuid(a.cardId)) throw new ActionError('not_found')
    // Trava o card: o kit pode gravar os ids que faltam e não pode correr com um set_carousel_slide.
    const card = await lockCard(tx, ctx, a.cardId)
    if (!isSlideCard(card)) throw new ActionError('invalid_format', 'só carrossel do Instagram ou documento do LinkedIn têm slides')
    const { base, slides, cta } = contentOf(card)
    const { caption, slides: raw } = slidesOf(card.content)
    // Card gravado por código antigo (sem id): grava os ids agora, senão o próximo set_carousel_slide não os acha.
    // Card com publicação agendada ou feita não muda (e lá os slides também não se editam).
    if (raw.some((s) => !s.id) && !LOCKED_PUBLISH.has(card.publishStatus)) await save(tx, ctx, card, { ...base, slides })
    kit.card = {
      id: card.id,
      title: card.title,
      platform: card.platform,
      template: await resolveCardTemplate(tx, ctx.companyId, card.carouselTemplateId),
      slides: editorSlides(slides),
      cta,
      caption,
      render: await cardRenderInfo(tx, ctx.companyId, { id: card.id, content: card.content, carouselTemplateId: card.carouselTemplateId }),
      editor_url: cardEditorUrl(a.webUrl, card.id),
    }
    return kit
  })
}

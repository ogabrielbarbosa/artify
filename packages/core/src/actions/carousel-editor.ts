import { and, eq } from 'drizzle-orm'
import { schema, withUser, type Platform, type Tx } from '@repo/db'
import { fitDeck } from '@repo/render/fit'
import {
  DESIGN_PRESETS,
  FIT_HINTS,
  FONTS,
  RENDER_LIMITS,
  deckStale,
  fitHints,
  type CarouselDesign,
  type FontKey,
  type SlideWarning,
} from '@repo/render/hash'
import type { RequestContext } from '../context.js'
import { isSlideCard, lockSlideCard } from './carousel-card.js'
import { loadDesignTx } from './carousel-design.js'
import { listCarouselPhotosTx } from './carousel-photos.js'
import { listCarouselTemplatesTx, resolveCardTemplate, type CarouselTemplateOut } from './carousel-templates.js'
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
export type EditorSlide = { id: string; position: number; title: string; body: string; photo_id: string | null }

type CardRow = Awaited<ReturnType<typeof lockCard>>
type Slides = { id: string; title: string; body: string; photo_id?: string | null }[]

function contentOf(card: CardRow): { base: Record<string, unknown>; slides: Slides; cta: string | null } {
  const base = card.content && typeof card.content === 'object' ? (card.content as Record<string, unknown>) : {}
  const { slides, cta } = slidesOf(base)
  return { base, slides: normalizeSlides(slides), cta }
}

const LOCKED_PUBLISH = new Set(['scheduled', 'publishing', 'published'])

const editorSlides = (slides: Slides): EditorSlide[] => slides.map((s, i) => ({ id: s.id, position: i + 1, title: s.title, body: s.body, photo_id: s.photo_id ?? null }))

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

/** Avisos do card no visual efetivo dele (posição 1 = primeiro slide): corte, contraste e método. */
async function fitOf(tx: Tx, ctx: RequestContext, card: CardRow, slides: Slides, cta: string | null) {
  const t = await resolveCardTemplate(tx, ctx.companyId, card.carouselTemplateId)
  // O aviso é ajuda, nunca bloqueio: se a medida falhar (ex.: fonte fora do pacote), o slide salva sem aviso.
  let warnings: SlideWarning[] = []
  try {
    const { effective } = await loadDesignTx(tx, ctx.companyId, card)
    warnings = fitDeck({ design: effective, slides, cta })
  } catch (err) {
    console.error('carrossel: medida do texto falhou', err)
  }
  return { warnings, templateName: t.name }
}

/** A foto tem de ser da mesma company (a RLS já filtra; o filtro explícito é o teto). */
async function checkPhoto(tx: Tx, ctx: RequestContext, photoId: string) {
  if (!isUuid(photoId)) throw new ActionError('not_found', 'photo_id')
  const [p] = await tx
    .select({ id: schema.carouselPhoto.id })
    .from(schema.carouselPhoto)
    .where(and(eq(schema.carouselPhoto.id, photoId), eq(schema.carouselPhoto.companyId, ctx.companyId), eq(schema.carouselPhoto.ready, true)))
  if (!p) throw new ActionError('not_found', 'photo_id')
}

/**
 * Cria (sem `slideId`, na `position` 1-based ou no fim) ou muda um slide (campos
 * dados e, com `position`, a posição). Devolve o slide, o total e o aviso de corte dele.
 */
export async function setCarouselSlide(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { cardId: string; slideId?: string; afterSlideId?: string; position?: number; title?: string; body?: string; photoId?: string | null },
): Promise<{ slide: EditorSlide; total: number; fit: SlideWarning[]; warnings: SlideWarning[]; templateName: string }> {
  if (a.slideId !== undefined && a.title === undefined && a.body === undefined && a.position === undefined && a.photoId === undefined) {
    throw new ActionError('missing_argument', 'mande title, body, photoId ou position')
  }
  if (a.afterSlideId !== undefined && a.position !== undefined) {
    throw new ActionError('invalid_args', 'afterSlideId e position não andam juntos')
  }
  if (a.position !== undefined && (!Number.isInteger(a.position) || a.position < 1)) {
    throw new ActionError('invalid_args', 'position: inteiro a partir de 1')
  }
  checkSlide(a)
  const textFields = (['title', 'body'] as const).filter((k) => a[k] !== undefined)
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockSlideCard(tx, ctx, a.cardId)
    const { base, slides, cta } = contentOf(card)
    if (typeof a.photoId === 'string') await checkPhoto(tx, ctx, a.photoId)
    const fields: string[] = a.photoId !== undefined ? [...textFields, 'photo_id'] : [...textFields]
    let index: number
    if (a.slideId === undefined) {
      const max = RENDER_LIMITS.slides[card.platform as 'instagram' | 'linkedin']
      if (slides.length >= max) throw new ActionError('invalid_content', `slides: no máximo ${max}`)
      if (a.afterSlideId !== undefined) {
        const after = slides.findIndex((s) => s.id === a.afterSlideId)
        if (after < 0) throw new ActionError('not_found', 'after_slide_id')
        index = after + 1
      } else {
        index = Math.min((a.position ?? slides.length + 1) - 1, slides.length)
      }
      slides.splice(index, 0, { id: newSlideId(), title: a.title ?? '', body: a.body ?? '', ...(a.photoId !== undefined ? { photo_id: a.photoId } : {}) })
      await logActivity(tx, ctx, { cardId: card.id, slideId: slides[index]!.id, action: 'slide_added', fields })
    } else {
      index = slides.findIndex((s) => s.id === a.slideId)
      if (index < 0) throw new ActionError('not_found', 'slide_id')
      const s = slides[index]!
      slides[index] = {
        ...s,
        ...(a.title !== undefined ? { title: a.title } : {}),
        ...(a.body !== undefined ? { body: a.body } : {}),
        ...(a.photoId !== undefined ? { photo_id: a.photoId } : {}),
      }
      if (textFields.length) await logActivity(tx, ctx, { cardId: card.id, slideId: s.id, action: 'slide_set', fields })
      else if (a.photoId !== undefined) await logActivity(tx, ctx, { cardId: card.id, slideId: s.id, action: 'photo_set', fields })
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
    const mine = warnings.filter((w) => w.slide === index + 1)
    const fit = mine.filter((w) => w.code.endsWith('_truncated'))
    return { slide: editorSlides(slides)[index]!, total: slides.length, fit, warnings: mine, templateName }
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

/** Troca a lista inteira: id dado mantém o slide (título novo), sem id cria vazio, os que não vierem saem. */
export async function setCarouselOutline(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { cardId: string; slides: { slideId?: string; title: string }[] },
): Promise<{ slides: EditorSlide[]; warnings: SlideWarning[] }> {
  if (!Array.isArray(a.slides)) throw new ActionError('invalid_args', 'slides: lista de títulos')
  const ids = a.slides.map((s) => s.slideId).filter((id): id is string => id !== undefined)
  if (new Set(ids).size !== ids.length) throw new ActionError('invalid_args', 'slides: slideId repetido')
  for (const s of a.slides) checkSlide({ title: s.title })
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockSlideCard(tx, ctx, a.cardId)
    const max = RENDER_LIMITS.slides[card.platform as 'instagram' | 'linkedin']
    if (a.slides.length < 1 || a.slides.length > max) throw new ActionError('invalid_content', `slides: de 1 a ${max}`)
    const { base, slides: cur, cta } = contentOf(card)
    const byId = new Map(cur.map((s) => [s.id, s]))
    const next: Slides = a.slides.map((s) => {
      if (s.slideId === undefined) return { id: newSlideId(), title: s.title, body: '' }
      const old = byId.get(s.slideId)
      if (!old) throw new ActionError('not_found', 'slide_id')
      return { ...old, title: s.title }
    })
    await save(tx, ctx, card, { ...base, slides: next })
    await logActivity(tx, ctx, { cardId: card.id, action: 'outline_set' })
    const { warnings } = await fitOf(tx, ctx, card, next, cta)
    return { slides: editorSlides(next), warnings }
  })
}

/** A ordem inteira dos slides (`order` = todos os ids, cada um uma vez). */
export async function reorderCarouselSlides(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { cardId: string; order: string[] },
): Promise<{ slides: EditorSlide[] }> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockSlideCard(tx, ctx, a.cardId)
    const { base, slides } = contentOf(card)
    const byId = new Map(slides.map((s) => [s.id, s]))
    if (!Array.isArray(a.order) || a.order.length !== slides.length || new Set(a.order).size !== slides.length || a.order.some((id) => !byId.has(id))) {
      throw new ActionError('invalid_args', 'order: mande todos os ids dos slides, cada um uma vez')
    }
    const next = a.order.map((id) => byId.get(id)!)
    await save(tx, ctx, card, { ...base, slides: next })
    await logActivity(tx, ctx, { cardId: card.id, action: 'slide_moved' })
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

/** O método do Noe em texto curto, para o assistente seguir ao escrever. */
export const NOE_RULES = [
  'Formatos: Listicle (um item por slide, numerado), Workflow (um passo por slide), Resource Reveal (visão geral e depois os trechos), Comparison (antes/depois por slide).',
  'Capa: título de até 10 palavras, com número específico; escreva 3 opções e espere a escolha da pessoa.',
  'Cada slide do meio: título (o item) + texto de 10 a 15 palavras + uma **palavra** de destaque. Benefício, não recurso.',
  'Use de 5 a 7 slides; nunca mais de 8, a menos que a pessoa peça.',
  'A estrutura é igual em todos os slides: mesmo tipo de título, mesmo tamanho de texto.',
  'CTA no último slide: uma pergunta + "Comenta **PALAVRA**" (1 ou 2 sílabas, específica, não repetida entre carrosséis) + o que a pessoa recebe. Nunca use "grátis".',
].join('\n')

export type CardRenderInfoV2 = { created_at: string; slide_count: number; stale: boolean; warnings: SlideWarning[] }

/** O último render do card e se ficou desatualizado; render sem `design` (formato antigo) conta como desatualizado. */
export async function cardRenderInfoV2(
  tx: Tx,
  companyId: string,
  card: { id: string; content: unknown; carouselDesign: unknown },
): Promise<CardRenderInfoV2 | null> {
  const [r] = await tx
    .select()
    .from(schema.carouselRender)
    .where(and(eq(schema.carouselRender.cardId, card.id), eq(schema.carouselRender.companyId, companyId)))
  if (!r) return null
  const { effective } = await loadDesignTx(tx, companyId, card)
  const { slides, cta } = slidesOf(card.content)
  return {
    created_at: new Date(r.createdAt).toISOString(),
    slide_count: r.slideCount,
    stale: deckStale({ contentHash: r.contentHash, renderDesign: r.design, current: { design: effective, slides, cta } }),
    warnings: (r.warnings ?? []) as SlideWarning[],
  }
}

export type CarouselKitV2 = {
  brand_design: CarouselDesign
  fonts: { key: FontKey; label: string }[]
  presets: typeof DESIGN_PRESETS
  photos: { id: string; width: number; height: number }[]
  rules: string
  card?: {
    id: string
    title: string
    platform: Platform
    design: CarouselDesign
    design_override: Partial<CarouselDesign> | null
    fit_hints: { title: number; body: number }
    slides: EditorSlide[]
    cta: string | null
    caption: string | null
    render: CardRenderInfoV2 | null
    warnings: SlideWarning[]
    editor_url: string
  }
}

/** Kit do formato único: visual da marca, fontes, fotos, regras do método e (com `cardId`) o card. */
export async function getCarouselKitV2(deps: ActionDeps, ctx: RequestContext, a: { cardId?: string; webUrl: string }): Promise<CarouselKitV2> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const { brand } = await loadDesignTx(tx, ctx.companyId)
    const photos = (await listCarouselPhotosTx(tx, ctx.companyId)).map(({ id, width, height }) => ({ id, width, height }))
    const kit: CarouselKitV2 = {
      brand_design: brand,
      fonts: (Object.keys(FONTS) as FontKey[]).map((key) => ({ key, label: FONTS[key].label })),
      presets: DESIGN_PRESETS,
      photos,
      rules: NOE_RULES,
    }
    if (a.cardId === undefined) return kit
    if (!isUuid(a.cardId)) throw new ActionError('not_found')
    const card = await lockCard(tx, ctx, a.cardId)
    if (!isSlideCard(card)) throw new ActionError('invalid_format', 'só carrossel do Instagram ou documento do LinkedIn têm slides')
    const { base, slides, cta } = contentOf(card)
    const { caption, slides: raw } = slidesOf(card.content)
    if (raw.some((s) => !s.id) && !LOCKED_PUBLISH.has(card.publishStatus)) await save(tx, ctx, card, { ...base, slides })
    const { effective, override } = await loadDesignTx(tx, ctx.companyId, card)
    let warnings: SlideWarning[] = []
    try {
      warnings = fitDeck({ design: effective, slides, cta })
    } catch (err) {
      console.error('carrossel: medida do texto falhou', err)
    }
    kit.card = {
      id: card.id,
      title: card.title,
      platform: card.platform,
      design: effective,
      design_override: override,
      fit_hints: fitHints(effective),
      slides: editorSlides(slides),
      cta,
      caption,
      render: await cardRenderInfoV2(tx, ctx.companyId, card),
      warnings,
      editor_url: cardEditorUrl(a.webUrl, card.id),
    }
    return kit
  })
}

import { assertNotCanvas } from './canvas.js'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { schema, withUser, type Tx } from '@repo/db'
import { deckStale, renderContentProblem, type SlideWarning } from '@repo/render/hash'
import type { RequestContext } from '../context.js'
import { ActionError, originOf, type ActionDeps } from './deps.js'
import { lockCard } from './pipeline.js'
import { loadDesignTx } from './carousel-design.js'
import { logActivity, slidesOf } from './slides.js'

/**
 * Carrossel desenhado no formato único. O core valida e enfileira; quem desenha
 * é o worker (`render_carousel`). Do `@repo/render` só entra o subpath `hash`
 * (JS puro, sem sharp).
 */
/**
 * Valida o card e enfileira o `render_carousel`. Carrossel do Instagram ou
 * documento do LinkedIn; 1..20 (Instagram) ou 1..50 (documento) slides, nenhum
 * vazio, título ≤ 200 e texto ≤ 1200; nunca com publicação agendada ou em
 * andamento; com mídia subida à mão só com `replace`.
 */
export async function renderCarousel(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { cardId: string; replace?: boolean },
): Promise<{ jobId: string; slideCount: number }> {
  const { design, slideCount, cardId } = await withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockCard(tx, ctx, a.cardId)
    assertNotCanvas(card)
    const ok = (card.platform === 'instagram' && card.format === 'carousel') || (card.platform === 'linkedin' && card.format === 'document')
    if (!ok) throw new ActionError('invalid_format', 'só carrossel do Instagram ou documento do LinkedIn viram imagens')
    const { slides } = slidesOf(card.content)
    const problem = renderContentProblem(card.platform as 'instagram' | 'linkedin', slides)
    if (problem) throw new ActionError('invalid_content', problem)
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
    // O visual efetivo (padrão < marca < card) vai no payload: o worker desenha o que valia ao pedir.
    const { effective } = await loadDesignTx(tx, ctx.companyId, card)
    await logActivity(tx, ctx, { cardId: card.id, action: 'render_started' })
    return { design: effective, slideCount: slides.length, cardId: card.id }
  })
  const { jobId } = await deps.jobs.enqueueRenderCarousel({
    companyId: ctx.companyId,
    cardId,
    design,
    replace: a.replace ?? false,
    ...originOf(ctx),
  })
  return { jobId, slideCount }
}

export type CardRenderInfo = { created_at: string; slide_count: number; stale: boolean; warnings: SlideWarning[] }

/** O último render do card e se ficou desatualizado; render sem `design` (de antes do formato único) conta como desatualizado. */
export async function cardRenderInfo(
  tx: Tx,
  companyId: string,
  card: { id: string; content: unknown; carouselDesign: unknown },
): Promise<CardRenderInfo | null> {
  const [r] = await tx
    .select()
    .from(schema.carouselRender)
    .where(and(eq(schema.carouselRender.cardId, card.id), eq(schema.carouselRender.companyId, companyId)))
  if (!r) return null
  // Regra em `deckStale` (@repo/render/hash), a mesma do web.
  const { effective } = await loadDesignTx(tx, companyId, card)
  const { slides, cta } = slidesOf(card.content)
  return {
    created_at: new Date(r.createdAt).toISOString(),
    slide_count: r.slideCount,
    stale: deckStale({ contentHash: r.contentHash, renderDesign: r.design, current: { design: effective, slides, cta } }),
    warnings: (r.warnings ?? []) as SlideWarning[],
  }
}

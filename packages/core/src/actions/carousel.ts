import { and, eq, inArray, isNull } from 'drizzle-orm'
import { schema, withUser, type Tx } from '@repo/db'
import { renderContentProblem, renderStale, type CarouselTemplate, type SlideWarning } from '@repo/render/hash'
import type { RequestContext } from '../context.js'
import { ActionError, originOf, type ActionDeps } from './deps.js'
import { lockCard } from './pipeline.js'
import { loadDesignTx } from './carousel-design.js'
import { resolveCardTemplate, resolvedOf } from './carousel-templates.js'
import { logActivity, slidesOf } from './slides.js'

/**
 * E — carrossel desenhado por template. O core valida e enfileira; quem desenha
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
  // `template` ainda é aceito e ignorado (chamadores antigos, até as tarefas 9/10/14).
  a: { cardId: string; template?: string; replace?: boolean },
): Promise<{ jobId: string; slideCount: number; template: CarouselTemplate; templateId: string | null }> {
  const { design, slideCount, cardId } = await withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockCard(tx, ctx, a.cardId)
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
  // `template`/`templateId` só para chamadores antigos (saem na tarefa 14).
  return { jobId, slideCount, template: 'classico', templateId: null }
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
  card: { id: string; content: unknown; carouselTemplateId: string | null },
): Promise<CardRenderInfo | null> {
  const [r] = await tx
    .select()
    .from(schema.carouselRender)
    .where(and(eq(schema.carouselRender.cardId, card.id), eq(schema.carouselRender.companyId, companyId)))
  if (!r) return null
  // Regra em `renderStale` (@repo/render/hash), a mesma do web.
  const t = await resolveCardTemplate(tx, companyId, card.carouselTemplateId)
  const { slides, cta } = slidesOf(card.content)
  const stale = renderStale({
    contentHash: r.contentHash,
    renderTemplateId: r.templateId,
    renderStored: { base: r.template, style: r.style as Parameters<typeof renderStale>[0]['renderStored']['style'] },
    cardTemplateId: t.id,
    cardTemplateExplicit: card.carouselTemplateId !== null,
    cardLook: resolvedOf(t),
    slides,
    cta,
    renderCreatedAt: new Date(r.createdAt).toISOString(),
    cardTemplateCreatedAt: t.created_at,
    cardTemplateUpdatedAt: t.updated_at,
  })
  return {
    template: r.template,
    created_at: new Date(r.createdAt).toISOString(),
    slide_count: r.slideCount,
    stale,
    warnings: (r.warnings ?? []) as SlideWarning[],
  }
}


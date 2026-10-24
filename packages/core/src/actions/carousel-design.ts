import { eq } from 'drizzle-orm'
import { schema, withUser, type Tx } from '@repo/db'
import {
  DEFAULT_DESIGN,
  diffDesign,
  mergeDesign,
  methodWarnings,
  parseDesign,
  type CarouselDesign,
  type SlideWarning,
} from '@repo/render/hash'
import type { RequestContext } from '../context.js'
import { lockSlideCard } from './carousel-card.js'
import { ActionError, type ActionDeps } from './deps.js'
import { logActivity, normalizeSlides, slidesOf } from './slides.js'

type Design = Partial<CarouselDesign>

/** Camada guardada no banco; JSON inválido (ou nulo) é ignorado. */
function layer(v: unknown): Design | null {
  if (v === null || v === undefined) return null
  try {
    const d = parseDesign(v)
    return Object.keys(d).length ? d : null
  } catch {
    return null
  }
}

/** Visual da marca, do card (override) e o efetivo (padrão < marca < card). */
export async function loadDesignTx(
  tx: Tx,
  companyId: string,
  card?: { carouselDesign: unknown },
): Promise<{ brand: CarouselDesign; effective: CarouselDesign; override: Design | null }> {
  const [row] = await tx
    .select({ design: schema.carouselLook.design })
    .from(schema.carouselLook)
    .where(eq(schema.carouselLook.companyId, companyId))
  const brand = mergeDesign(layer(row?.design))
  const override = layer(card?.carouselDesign)
  return { brand, effective: mergeDesign(brand, override), override }
}

function parsePatch(patch: unknown): Design {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new ActionError('invalid_args', 'design: objeto')
  try {
    return parseDesign(patch)
  } catch (err) {
    throw new ActionError('invalid_args', err instanceof Error ? `${err.message}: valor fora do permitido` : 'design')
  }
}

const orNull = (d: Design): Design | null => (Object.keys(d).length ? d : null)

/**
 * Muda o visual: `card` grava só o que difere da marca (`reset` limpa); `company`
 * grava a marca (com `promote` e `cardId`, passa o override do card para a marca).
 */
export async function setCarouselDesign(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { cardId?: string; scope: 'card' | 'company'; patch?: unknown; reset?: boolean; promote?: boolean },
): Promise<{ brand: CarouselDesign; effective: CarouselDesign | null; override: Design | null; warnings: SlideWarning[] }> {
  if (a.scope !== 'card' && a.scope !== 'company') throw new ActionError('invalid_args', 'scope: card ou company')
  if (a.scope === 'card' && !a.cardId) throw new ActionError('missing_argument', 'cardId')
  const clearing = a.reset === true || a.promote === true
  const patch: Design = a.patch === undefined || (a.patch === null && clearing) ? {} : parsePatch(a.patch)
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const card = a.cardId ? await lockSlideCard(tx, ctx, a.cardId) : null
    const cur = await loadDesignTx(tx, ctx.companyId, card ?? undefined)
    let brand = cur.brand
    let override = cur.override
    let fields = Object.keys(patch)
    if (a.scope === 'card') {
      override = a.reset ? null : orNull(diffDesign(brand, mergeDesign(brand, override, patch)))
    } else {
      const promoted = a.promote && card ? cur.override ?? {} : {}
      if (a.promote && card) fields = ['promote']
      const next = mergeDesign(brand, promoted, patch)
      const stored = diffDesign(DEFAULT_DESIGN, next)
      await tx
        .insert(schema.carouselLook)
        .values({ companyId: ctx.companyId, design: stored, updatedBy: ctx.userId })
        .onConflictDoUpdate({
          target: schema.carouselLook.companyId,
          set: { design: stored, updatedBy: ctx.userId },
        })
      brand = next
      if (a.promote && card) override = null
    }
    if (!card) return { brand, effective: null, override: null, warnings: [] }
    if (a.scope === 'company' && !(a.promote && cur.override)) {
      // marca mudou: o override do card continua valendo sobre a nova marca
      override = orNull(diffDesign(brand, mergeDesign(brand, override)))
    }
    await tx.update(schema.pipelineCard).set({ carouselDesign: override }).where(eq(schema.pipelineCard.id, card.id))
    await logActivity(tx, ctx, { cardId: card.id, action: 'design_set', fields })
    const effective = mergeDesign(brand, override)
    const content = card.content && typeof card.content === 'object' ? (card.content as Record<string, unknown>) : {}
    const slides = normalizeSlides(slidesOf(content).slides)
    const warnings = methodWarnings(effective, slides).filter((w) => w.code === 'low_contrast')
    return { brand, effective, override, warnings }
  })
}

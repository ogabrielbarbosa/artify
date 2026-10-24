import { randomBytes } from 'node:crypto'
import { schema, type CardActivityAction, type Tx } from '@repo/db'
import type { RequestContext } from '../context.js'
import { originOf } from './deps.js'

/** H — id estável de slide: `s_` + 8 caracteres `[0-9a-z]`. */
export const SLIDE_ID = /^s_[0-9a-z]{8}$/

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'
export function newSlideId(): string {
  return `s_${[...randomBytes(8)].map((b) => ALPHABET[b % 36]).join('')}`
}

/** Slide sem id, ou com id repetido no mesmo card, ganha um novo; os outros ficam. */
export function normalizeSlides<T extends { id?: string }>(slides: T[]): (T & { id: string })[] {
  const seen = new Set<string>()
  return slides.map((s) => {
    let id = s.id && SLIDE_ID.test(s.id) && !seen.has(s.id) ? s.id : newSlideId()
    while (seen.has(id)) id = newSlideId()
    seen.add(id)
    return { ...s, id }
  })
}

export type CardSlide = { id?: string; title: string; body: string; photo_id?: string | null }
/** Slides, CTA e legenda de um `content` de carrossel/documento (tolerante a lixo). */
export function slidesOf(content: unknown): { slides: CardSlide[]; cta: string | null; caption: string | null } {
  const c = (content ?? {}) as { slides?: unknown; cta?: unknown; caption?: unknown }
  const slides = Array.isArray(c.slides)
    ? c.slides.map((s) => {
        const o = (s ?? {}) as { id?: unknown; title?: unknown; body?: unknown; photo_id?: unknown }
        return {
          ...(typeof o.id === 'string' ? { id: o.id } : {}),
          title: String(o.title ?? ''),
          body: String(o.body ?? ''),
          ...(typeof o.photo_id === 'string' || o.photo_id === null ? { photo_id: o.photo_id } : {}),
        }
      })
    : []
  return { slides, cta: typeof c.cta === 'string' ? c.cta : null, caption: typeof c.caption === 'string' ? c.caption : null }
}

export type { CardActivityAction }

/** Uma linha em `card_activity`, na mesma transação da ação (o editor escuta pelo Realtime). */
export async function logActivity(
  tx: Tx,
  ctx: RequestContext,
  a: { cardId: string; slideId?: string | null; action: CardActivityAction; fields?: string[] },
): Promise<void> {
  const o = originOf(ctx)
  await tx.insert(schema.cardActivity).values({
    companyId: ctx.companyId,
    cardId: a.cardId,
    slideId: a.slideId ?? null,
    action: a.action,
    fields: a.fields ?? [],
    origin: o.origin,
    originDetail: o.originDetail,
    createdBy: o.createdBy,
  })
}

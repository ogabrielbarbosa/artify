import { assertNotCanvas } from './canvas.js'
import type { Tx } from '@repo/db'
import type { RequestContext } from '../context.js'
import { ActionError } from './deps.js'
import { lockCard } from './pipeline.js'

/** Card de slides: carrossel do Instagram ou documento do LinkedIn. */
export const isSlideCard = (c: { platform: string; format: string }) =>
  (c.platform === 'instagram' && c.format === 'carousel') || (c.platform === 'linkedin' && c.format === 'document')

const LOCKED = new Set(['scheduled', 'publishing', 'published'])

/** Trava o card de slides para editar (H): outro formato → `invalid_format`; publicação agendada ou feita → `conflict`. */
export async function lockSlideCard(tx: Tx, ctx: RequestContext, cardId: string) {
  const card = await lockCard(tx, ctx, cardId)
  if (!isSlideCard(card)) throw new ActionError('invalid_format', 'só carrossel do Instagram ou documento do LinkedIn têm slides')
  assertNotCanvas(card)
  if (LOCKED.has(card.publishStatus)) throw new ActionError('conflict', 'cancele a publicação para editar os slides')
  return card
}

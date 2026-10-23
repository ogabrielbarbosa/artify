import { createHash } from 'node:crypto'
import type { IgComment } from '@repo/integrations'

/** Sem acento, minúsculo, só letras/números e espaço simples (o "comenta PAID" vira `paid`). */
export function normalizeKeyword(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export type DiscardReason = 'hidden' | 'owner' | 'too_short' | 'link' | 'cta_keyword'

const LINK = /(https?:\/\/|www\.)\S+/i
const MENTION = /@[\p{L}\p{N}._]+/gu

const handleOf = (h: string | null) => (h ?? '').replace(/^@/, '').toLowerCase()

/**
 * Por que o comentário não entra (nunca é gravado), ou `null` se entra. Só
 * pergunta, pedido, objeção ou elogio com conteúdo: fora oculto, o da própria
 * pessoa, link, menos de 2 palavras com letras e a palavra-gatilho do CTA.
 */
export function discardReason(
  c: IgComment,
  o: { ownerId: string; ownerHandle: string | null; ctaKeyword: string | null },
): DiscardReason | null {
  if (c.hidden) return 'hidden'
  const owner = handleOf(o.ownerHandle)
  if ((c.fromId && c.fromId === o.ownerId) || (owner && handleOf(c.username) === owner)) return 'owner'
  if (LINK.test(c.text)) return 'link'
  if (o.ctaKeyword && normalizeKeyword(c.text) === o.ctaKeyword) return 'cta_keyword'
  const words = c.text.replace(MENTION, ' ').split(/\s+/).filter((w) => /\p{L}/u.test(w))
  if (words.length < 2) return 'too_short'
  return null
}

/** Trecho do público sem as @ de quem foi marcado (o assistente cita "sem @ e sem nome"). */
export function stripMentions(text: string): string {
  return text.replace(MENTION, ' ').replace(/[ \t]+/g, ' ').replace(/\s+([,.!?;:])/g, '$1').trim()
}

/** sha256(`company_id` + autor) em hex, 16 caracteres: conta pessoas distintas sem guardar quem. */
export function authorHash(companyId: string, c: Pick<IgComment, 'fromId' | 'username'>): string {
  const who = c.fromId ? `id:${c.fromId}` : `u:${(c.username ?? '').toLowerCase()}`
  return createHash('sha256').update(`${companyId}:${who}`).digest('hex').slice(0, 16)
}

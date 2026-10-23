import { describe, expect, it } from 'vitest'
import type { IgComment } from '@repo/integrations'
import { authorHash, discardReason, normalizeKeyword } from '../src/comments/filter.js'

const c = (over: Partial<IgComment>): IgComment => ({
  id: '1',
  text: 'Como conecta no WhatsApp?',
  timestamp: new Date('2026-10-22T10:00:00Z'),
  likeCount: 0,
  hidden: false,
  fromId: '9001',
  username: 'ana',
  parentId: null,
  ...over,
})
const o = { ownerId: '1784', ownerHandle: 'ogabarbosa', ctaKeyword: null as string | null }

describe('discardReason', () => {
  it('oculto e dono', () => {
    expect(discardReason(c({ hidden: true }), o)).toBe('hidden')
    expect(discardReason(c({ fromId: '1784' }), o)).toBe('owner')
    expect(discardReason(c({ fromId: null, username: 'OgaBarbosa' }), { ...o, ownerHandle: '@ogabarbosa' })).toBe('owner')
  })

  it('curto demais (menções e emoji não contam)', () => {
    for (const text of ['@ana 🔥🔥', 'top', '👏👏👏', '@a @b muito']) expect(discardReason(c({ text }), o)).toBe('too_short')
  })

  it('link', () => {
    expect(discardReason(c({ text: 'veja https://x.com/a agora' }), o)).toBe('link')
    expect(discardReason(c({ text: 'www.site.com.br ótimo conteúdo' }), o)).toBe('link')
  })

  it('palavra-gatilho do CTA', () => {
    const k = { ...o, ctaKeyword: normalizeKeyword('PAID') }
    for (const text of ['paid', 'Paid!', 'PAÍD', ' paid ']) expect(discardReason(c({ text }), k)).toBe('cta_keyword')
    expect(discardReason(c({ text: 'paid funciona no plano grátis?' }), k)).toBeNull()
  })

  it('pergunta válida passa', () => {
    expect(discardReason(c({}), o)).toBeNull()
  })
})

describe('authorHash', () => {
  it('16 hex, estável, muda com a company, usa o username sem fromId', () => {
    const h = authorHash('co-1', { fromId: '9001', username: 'ana' })
    expect(h).toMatch(/^[0-9a-f]{16}$/)
    expect(authorHash('co-1', { fromId: '9001', username: 'outro' })).toBe(h)
    expect(authorHash('co-2', { fromId: '9001', username: 'ana' })).not.toBe(h)
    expect(authorHash('co-1', { fromId: null, username: 'ana' })).not.toBe(h)
  })
})

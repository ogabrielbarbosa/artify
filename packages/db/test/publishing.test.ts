import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  cardMediaExt,
  checkPublishable,
  composePublishText,
  mediaRuleProblem,
  textLength,
  type PublishMedia,
} from '../src/publishing.js'

const video = (o: Partial<PublishMedia> = {}): PublishMedia => ({
  kind: 'video',
  mime: 'video/mp4',
  bytes: 10_000_000,
  durationSeconds: 30,
  status: 'ready',
  ...o,
})
const jpg = (o: Partial<PublishMedia> = {}): PublishMedia => ({
  kind: 'image',
  mime: 'image/jpeg',
  bytes: 1_000_000,
  durationSeconds: null,
  status: 'ready',
  ...o,
})
const reel = (caption: string | null = 'Legenda') => ({ platform: 'instagram' as const, format: 'reel', content: { caption }, title: 'T' })

describe('checkPublishable', () => {
  it('reel com 1 vídeo pronto passa; com capa também', () => {
    expect(checkPublishable(reel(), [video()])).toEqual({ ok: true, problems: [], warnings: [] })
    expect(checkPublishable(reel(), [video(), jpg()]).ok).toBe(true)
  })

  it('reel sem vídeo ou com vídeo pending', () => {
    expect(checkPublishable(reel(), []).problems).toContain('o reel precisa de 1 vídeo')
    expect(checkPublishable(reel(), [video({ status: 'pending' })]).problems).toContain('o reel precisa de 1 vídeo')
  })

  it('carrossel com 1 imagem', () => {
    const c = { platform: 'instagram' as const, format: 'carousel', content: { caption: 'x' }, title: 'T' }
    expect(checkPublishable(c, [jpg()]).problems).toContain('o carrossel precisa de 2 a 20 imagens')
    expect(checkPublishable(c, [jpg(), jpg()]).ok).toBe(true)
  })

  it('LinkedIn: texto sem mídia ok, com imagem não; documento sem PDF', () => {
    const t = { platform: 'linkedin' as const, format: 'text', content: { hook: 'H' }, title: 'T' }
    expect(checkPublishable(t, []).ok).toBe(true)
    expect(checkPublishable(t, [jpg()]).problems).toContain('o post de texto não leva imagem')
    const d = { platform: 'linkedin' as const, format: 'document', content: { caption: 'c' }, title: 'T' }
    expect(checkPublishable(d, []).problems).toContain('o documento precisa de 1 PDF')
    expect(checkPublishable({ ...t, content: {} }, []).problems).toContain('o post de texto precisa de texto')
  })

  it('legenda vazia é aviso', () => {
    expect(checkPublishable(reel(null), [video()])).toMatchObject({ ok: true, warnings: ['legenda vazia'] })
  })

  it('Review Focus 3: conta emoji como 1 caractere', () => {
    expect(checkPublishable(reel('😀'.repeat(2200)), [video()]).ok).toBe(true)
    expect(checkPublishable(reel('😀'.repeat(2201)), [video()]).problems).toContain('legenda acima de 2 200 caracteres')
    expect(textLength('😀a')).toBe(2)
  })

  it('mais de 30 hashtags no Instagram; 3 000 no LinkedIn', () => {
    const tags = Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' ')
    expect(checkPublishable(reel(tags), [video()]).problems).toContain('mais de 30 hashtags')
    const li = { platform: 'linkedin' as const, format: 'text', content: { body: 'a'.repeat(3001) }, title: 'T' }
    expect(checkPublishable(li, []).problems).toContain('texto acima de 3 000 caracteres')
  })
})

describe('composePublishText', () => {
  it('LinkedIn texto em parágrafos com hashtags', () => {
    expect(composePublishText('linkedin', 'text', { hook: 'H', body: 'B', cta: 'C', hashtags: ['ia', '#dev'] })).toBe(
      'H\n\nB\n\nC\n\n#ia #dev',
    )
    expect(composePublishText('linkedin', 'image', { hook: 'H', body: null, cta: '', hashtags: [] })).toBe('H')
  })
  it('reel e documento usam a legenda', () => {
    expect(composePublishText('instagram', 'reel', { caption: ' Oi ' })).toBe('Oi')
    expect(composePublishText('linkedin', 'document', { caption: 'Doc' })).toBe('Doc')
  })
})

describe('mediaRuleProblem', () => {
  it('PNG no Instagram, vídeo acima de 50 MB, reel curto, 21ª imagem', () => {
    expect(mediaRuleProblem('instagram', 'carousel', [], { kind: 'image', mime: 'image/png', bytes: 10 })).toBe(
      'no Instagram a imagem tem de ser JPEG',
    )
    expect(mediaRuleProblem('linkedin', 'image', [], { kind: 'image', mime: 'image/png', bytes: 10 })).toBeNull()
    expect(
      mediaRuleProblem('instagram', 'reel', [], { kind: 'video', mime: 'video/mp4', bytes: 50 * 1024 * 1024 + 1 }),
    ).toBe('vídeo acima de 50 MB')
    expect(
      mediaRuleProblem('instagram', 'reel', [], { kind: 'video', mime: 'video/mp4', bytes: 10, durationSeconds: 2 }),
    ).toBe('o reel tem de ter de 3 s a 15 min')
    const twenty = Array.from({ length: 20 }, () => ({ kind: 'image' as const }))
    expect(mediaRuleProblem('instagram', 'carousel', twenty, { kind: 'image', mime: 'image/jpeg', bytes: 10 })).toBe(
      'o carrossel aceita no máximo 20 imagens',
    )
    expect(mediaRuleProblem('instagram', 'reel', [{ kind: 'video' }], { kind: 'video', mime: 'video/mp4', bytes: 10 })).toBe(
      'o reel aceita no máximo 1 vídeo',
    )
    expect(mediaRuleProblem('linkedin', 'video', [], { kind: 'video', mime: 'video/quicktime', bytes: 10 })).toBe(
      'no LinkedIn o vídeo tem de ser mp4',
    )
  })

  it('cardMediaExt', () => {
    expect(cardMediaExt('video/quicktime')).toBe('mov')
    expect(cardMediaExt('image/jpeg')).toBe('jpg')
    expect(() => cardMediaExt('image/webp')).toThrow()
  })
})

describe('subpath puro', () => {
  it('não importa postgres, drizzle nem node', () => {
    const src = readFileSync(new URL('../src/publishing.ts', import.meta.url), 'utf8')
    expect(src).not.toMatch(/from ['"](postgres|drizzle-orm|node:)/)
    expect(src).not.toMatch(/^import /m)
  })
})

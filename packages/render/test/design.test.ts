import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DESIGN,
  deckHash,
  deckStale,
  diffDesign,
  fitHints,
  mergeDesign,
  methodWarnings,
  parseDesign,
} from '../src/hash.js'

const w = (n: number) => Array.from({ length: n }, () => 'a').join(' ')
const slide = (title = 'x', body = 'y', photo_id?: string) => ({ title, body, photo_id })

describe('parseDesign', () => {
  it('normaliza hex e descarta chaves desconhecidas', () => {
    expect(parseDesign({ background: '#fff', title_size: 70, foo: 1 })).toEqual({ background: '#FFFFFF', title_size: 70 })
  })
  it('lança design.<chave>', () => {
    expect(() => parseDesign({ title_size: 30 })).toThrow('design.title_size')
    expect(() => parseDesign({ overlay: 81 })).toThrow('design.overlay')
    expect(() => parseDesign({ align: 'right' })).toThrow('design.align')
    expect(() => parseDesign({ title_font: 'comic' })).toThrow('design.title_font')
    expect(() => parseDesign({ cover_hint: 'x'.repeat(21) })).toThrow('design.cover_hint')
    expect(() => parseDesign({ accent: 'red' })).toThrow('design.accent')
  })
})

describe('mergeDesign / diffDesign', () => {
  it('mescla camadas', () => {
    expect(mergeDesign(null, { accent: '#FF0000' }, { title_size: 80 })).toEqual({ ...DEFAULT_DESIGN, accent: '#FF0000', title_size: 80 })
  })
  it('diff só das diferentes', () => {
    expect(diffDesign(DEFAULT_DESIGN, { ...DEFAULT_DESIGN, overlay: 10 })).toEqual({ overlay: 10 })
  })
})

describe('deckHash / deckStale', () => {
  const base = { design: DEFAULT_DESIGN, slides: [{ id: 'a', ...slide() }], cta: null }
  it('muda com accent, photo_id e cta; ignora id', () => {
    const h = deckHash(base)
    expect(deckHash({ ...base, design: { ...DEFAULT_DESIGN, accent: '#FF0000' } })).not.toBe(h)
    expect(deckHash({ ...base, slides: [{ ...slide('x', 'y', 'p1') }] })).not.toBe(h)
    expect(deckHash({ ...base, cta: 'oi' })).not.toBe(h)
    expect(deckHash({ ...base, slides: [{ id: 'b', ...slide() }] })).toBe(h)
  })
  it('cta vazio e nulo geram o mesmo hash', () => {
    expect(deckHash({ ...base, cta: '' })).toBe(deckHash({ ...base, cta: null }))
  })
  it('stale', () => {
    const contentHash = deckHash(base)
    expect(deckStale({ contentHash, renderDesign: null, current: base })).toBe(true)
    expect(deckStale({ contentHash, renderDesign: {}, current: base })).toBe(false)
    expect(deckStale({ contentHash, renderDesign: {}, current: { ...base, cta: 'x' } })).toBe(true)
  })
})

describe('methodWarnings', () => {
  const D = DEFAULT_DESIGN
  it('capa com mais de 10 palavras', () => {
    expect(methodWarnings(D, [slide(w(11)), slide()])).toEqual([{ slide: 1, code: 'cover_over_10_words' }])
    expect(methodWarnings(D, [slide(w(10)), slide()])).toEqual([])
  })
  it('corpo com mais de 15 palavras só no meio, sem contar **', () => {
    expect(methodWarnings(D, [slide(), slide('x', w(16)), slide()])).toEqual([{ slide: 2, code: 'body_over_15_words' }])
    expect(methodWarnings(D, [slide(), slide(), slide('x', w(16))])).toEqual([])
    expect(methodWarnings(D, [slide(), slide('x', `**${w(15)}**`), slide()])).toEqual([])
  })
  it('mais de 8 slides', () => {
    const r = methodWarnings(D, Array.from({ length: 10 }, () => slide()))
    expect(r).toEqual([{ slide: 9, code: 'over_8_slides' }])
  })
  it('contraste, e com foto usa photo_text', () => {
    const d = { ...D, text: '#777777', background: '#888888' }
    expect(methodWarnings(d, [slide()])).toEqual([{ slide: 1, code: 'low_contrast' }])
    expect(methodWarnings(d, [slide('x', 'y', 'p')])).toEqual([])
    expect(methodWarnings({ ...d, photo_text: '#222222' }, [slide('x', 'y', 'p')])).toEqual([{ slide: 1, code: 'low_contrast' }])
  })
})

describe('fitHints', () => {
  it('padrão', () => expect(fitHints(D())).toEqual({ title: 60, body: 400 }))
})
function D() {
  return DEFAULT_DESIGN
}

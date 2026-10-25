import { describe, expect, it } from 'vitest'
import { layoutDeck } from '../src/deck.js'
import { DEFAULT_DESIGN, type Brand, type CarouselDesign } from '../src/hash.js'
import { fitDeck } from '../src/fit.js'
import { layoutSlide } from '../src/format.js'
import type { El } from '../src/templates/common.js'

const BRAND: Brand = { displayName: 'Gabriel Barbosa', handle: 'ogabarbosa', avatarPng: null, isVerified: true }

function find(e: unknown, pred: (x: El) => boolean): El[] {
  if (!e || typeof e !== 'object') return []
  const x = e as El
  const kids = x.props?.children
  const below = Array.isArray(kids) ? kids.flatMap((k) => find(k, pred)) : find(kids, pred)
  return [...(pred(x) ? [x] : []), ...below]
}
const textOf = (e: unknown): string => {
  if (typeof e === 'string') return e
  if (!e || typeof e !== 'object') return ''
  const kids = (e as El).props?.children
  return Array.isArray(kids) ? kids.map(textOf).join('') : textOf(kids)
}
const field = (e: El, f: string) => find(e, (x) => x.props['data-field'] === f)
const withText = (e: El, t: string) => find(e, (x) => x.props.children === t)

const slide = (o: Partial<CarouselDesign> = {}, c: Partial<Parameters<typeof layoutSlide>[0]> = {}) =>
  layoutSlide({
    design: { ...DEFAULT_DESIGN, ...o },
    brand: BRAND,
    title: 'Um título curto',
    body: 'Um texto de exemplo com **destaque**.',
    cta: null,
    index: 1,
    total: 5,
    ...c,
  })

describe('layoutSlide: placeholders (só o editor)', () => {
  it('sem a opção, título e texto vazios não têm nó', () => {
    const { el } = slide({}, { title: '', body: '' })
    expect(field(el, 'title')).toHaveLength(0)
    expect(field(el, 'body')).toHaveLength(0)
  })

  it('com a opção, vazio vira nó data-field vazio no degrau 0, com data-empty', () => {
    const { el, warnings } = slide({ title_size: 80, body_size: 40 }, { title: '', body: '', placeholders: true })
    const [t] = field(el, 'title')
    const [b] = field(el, 'body')
    expect(t!.props['data-empty']).toBe(true)
    expect(t!.props['data-size']).toBe(80)
    expect(t!.props['data-width']).toBe(920)
    expect(b!.props['data-size']).toBe(40)
    expect(textOf(t)).toBe('')
    expect(t!.props.style?.height).toBe(80 * DEFAULT_DESIGN.line_height)
    expect(warnings).toEqual([])
    // CTA vazio nunca vira nó.
    expect(field(el, 'cta')).toHaveLength(0)
  })

  it('campo com texto não muda com a opção', () => {
    const a = field(slide().el, 'title')[0]!
    const b = field(slide({}, { placeholders: true }).el, 'title')[0]!
    expect(b).toEqual(a)
  })

  it('layoutDeck repassa placeholders do input', () => {
    const { els } = layoutDeck({ design: DEFAULT_DESIGN, slides: [{ title: '', body: 'x' }], cta: null, placeholders: true }, { emojiOk: () => true })
    expect(field(els[0]!, 'title')[0]!.props['data-empty']).toBe(true)
  })

  it('a foto do avatar leva as iniciais e as cores para o editor cair nelas se a URL falhar', () => {
    const [img] = find(slide({}, { brand: { ...BRAND, avatarUrl: 'https://x/a.jpg' } }).el, (x) => x.type === 'img')
    expect(img!.props['data-avatar']).toBe('GB')
    expect(img!.props['data-accent']).toBe(DEFAULT_DESIGN.accent)
    expect(img!.props['data-on-accent']).toMatch(/^#(000000|FFFFFF)$/)
  })
})

describe('layoutSlide', () => {
  it('padrão: fundo, campos marcados, contador e data-slide', () => {
    const { el, warnings } = slide()
    expect(el.props.style?.background).toBe('#FFFFFF')
    expect(el.props['data-slide']).toBe(1)
    expect(field(el, 'title')).toHaveLength(1)
    expect(field(el, 'body')).toHaveLength(1)
    expect(field(el, 'title')[0]!.props['data-width']).toBe(920)
    expect(withText(el, '2/5')).toHaveLength(1)
    expect(warnings).toEqual([])
  })

  it('sem cabeçalho não há avatar nem nome; sem contador não há "2/5"', () => {
    const on = slide().el
    expect(withText(on, 'Gabriel Barbosa')).toHaveLength(1)
    expect(withText(on, 'GB')).toHaveLength(1)
    const off = slide({ show_header: false, show_counter: false }).el
    expect(withText(off, 'Gabriel Barbosa')).toHaveLength(0)
    expect(withText(off, 'GB')).toHaveLength(0)
    expect(find(off, (x) => x.type === 'img')).toHaveLength(0)
    expect(withText(off, '2/5')).toHaveLength(0)
  })

  it('verificado só com show_verified e conta verificada', () => {
    expect(find(slide().el, (x) => x.type === 'img')).toHaveLength(1)
    expect(find(slide({ show_verified: false }).el, (x) => x.type === 'img')).toHaveLength(0)
    expect(find(slide({}, { brand: { ...BRAND, isVerified: false } }).el, (x) => x.type === 'img')).toHaveLength(0)
  })

  it('avatarUrl vira a foto do cabeçalho', () => {
    const imgs = find(slide({}, { brand: { ...BRAND, avatarUrl: 'https://x/a.jpg' } }).el, (x) => x.type === 'img')
    expect(imgs.some((i) => i.props.src === 'https://x/a.jpg')).toBe(true)
  })

  it('dica da capa só no slide 1; vazia some', () => {
    expect(withText(slide({ cover_hint: 'Desliza' }, { index: 0 }).el, 'Desliza')).toHaveLength(1)
    expect(withText(slide({ cover_hint: 'Desliza' }, { index: 1 }).el, 'Desliza')).toHaveLength(0)
    const empty = slide({ cover_hint: '' }, { index: 0 }).el
    expect(find(empty, (x) => x.props.children === '')).toHaveLength(0)
  })

  it('align center centraliza o título', () => {
    expect(field(slide({ align: 'center' }).el, 'title')[0]!.props.style?.textAlign).toBe('center')
    expect(field(slide().el, 'title')[0]!.props.style?.textAlign).toBe('left')
  })

  it('vertical top encosta a coluna a 120 do topo', () => {
    const top = slide({ vertical: 'top' }).el.props.style!
    expect(top.justifyContent).toBe('flex-start')
    expect(top.paddingTop).toBe(120)
    expect(slide().el.props.style?.justifyContent).toBe('center')
  })

  it('fonte do título e do texto separadas', () => {
    const { el } = slide({ title_font: 'poppins' })
    expect(field(el, 'title')[0]!.props.style?.fontFamily).toBe('Poppins')
    expect(field(el, 'body')[0]!.props.style?.fontFamily).toBe('Inter')
  })

  it('com foto: img em tela cheia, camada preta e texto em photo_text', () => {
    const { el } = slide({}, { photoSrc: 'data:image/png;base64,AAAA' })
    const kids = el.props.children as El[]
    expect(kids[0]!.type).toBe('img')
    expect(kids[0]!.props.src).toBe('data:image/png;base64,AAAA')
    expect(kids[0]!.props.style?.objectFit).toBe('cover')
    expect(find(el, (x) => x.props.style?.background === 'rgba(0,0,0,0.45)')).toHaveLength(1)
    const spans = find(field(el, 'title')[0]!, (x) => x.type === 'span')
    expect(spans.length).toBeGreaterThan(0)
    for (const s of spans) expect(s.props.style?.color).toBe('#FFFFFF')
    expect(withText(el, '2/5')[0]!.props.style?.color).toBe('rgba(255,255,255,0.75)')
  })

  it('CTA no último slide vira o campo cta depois do texto', () => {
    const { el } = slide({}, { index: 4, cta: 'Comenta **PAID**' })
    expect(textOf(field(el, 'cta')[0])).toBe('Comenta PAID')
  })

  it('texto demais corta com aviso e conta o que sobrou', () => {
    const body = 'Item curto aqui\n'.repeat(75).slice(0, 1200)
    const out = slide({}, { body })
    expect(out.warnings).toContain('body_truncated')
    expect(out.overflow).toBeGreaterThan(0)
  })

  it('title_size maior dá degrau maior', () => {
    const big = Number(field(slide({ title_size: 96 }).el, 'title')[0]!.props['data-size'])
    const small = Number(field(slide({ title_size: 40 }).el, 'title')[0]!.props['data-size'])
    expect(big).toBe(96)
    expect(small).toBe(40)
  })

  it('escada: degrau k = round(size·(1−k/16))', () => {
    const body = 'Item curto aqui\n'.repeat(75).slice(0, 1200)
    const { el } = slide({ body_size: 48 }, { body })
    expect(field(el, 'body')[0]!.props['data-size']).toBe(Math.round(48 * (1 - 7 / 16)))
  })
})

describe('layoutDeck e fitDeck', () => {
  const slides = [
    { title: 'Capa', body: '', photo_id: 'p1' },
    { title: 'Meio', body: 'Texto' },
    { title: 'Fim', body: 'Fecha' },
  ]

  it('foto ausente: sem foto e aviso photo_missing só quando photos veio', () => {
    const withPhotos = layoutDeck({ design: DEFAULT_DESIGN, slides, cta: null, photos: {} })
    expect(withPhotos.warnings).toContainEqual({ slide: 1, code: 'photo_missing' })
    expect(find(withPhotos.els[0], (x) => x.props.style?.objectFit === 'cover')).toHaveLength(0)
    const noPhotos = layoutDeck({ design: DEFAULT_DESIGN, slides, cta: null })
    expect(noPhotos.warnings.some((w) => w.code === 'photo_missing')).toBe(false)
    const ok = layoutDeck({ design: DEFAULT_DESIGN, slides, cta: null, photos: { p1: 'data:image/png;base64,AAAA' } })
    expect(find(ok.els[0], (x) => x.props.style?.objectFit === 'cover')).toHaveLength(1)
  })

  it('only monta só os pedidos, avisos de todos', () => {
    const long = { title: 'x', body: 'Item curto aqui\n'.repeat(75).slice(0, 1200) }
    const out = layoutDeck({ design: DEFAULT_DESIGN, slides: [long, ...slides.slice(1)], cta: null }, { only: [2] })
    expect(out.els[0]).toBeUndefined()
    expect(out.els[2]).toBeDefined()
    expect(out.warnings.some((w) => w.slide === 1 && w.code === 'body_truncated')).toBe(true)
  })

  it('CTA entra no último slide', () => {
    const { els } = layoutDeck({ design: DEFAULT_DESIGN, slides, cta: 'Comenta PAID' })
    expect(field(els[2]!, 'cta')).toHaveLength(1)
    expect(field(els[1]!, 'cta')).toHaveLength(0)
  })

  it('fitDeck: corte com overflow_chars, avisos do método, sem unsupported_chars', () => {
    const w = fitDeck({
      design: DEFAULT_DESIGN,
      slides: [
        { title: 'Uma capa com muito mais de dez palavras só para o aviso aparecer aqui 中文', body: '' },
        { title: 'Meio', body: 'Item curto aqui\n'.repeat(75).slice(0, 1200) },
        { title: 'Fim', body: 'Fecha' },
      ],
      cta: null,
    })
    const cut = w.find((x) => x.code === 'body_truncated')
    expect(cut).toMatchObject({ slide: 2 })
    expect(cut!.overflow_chars).toBeGreaterThan(0)
    expect(w).toContainEqual({ slide: 1, code: 'cover_over_10_words' })
    expect(w.some((x) => x.code === 'unsupported_chars')).toBe(false)
  })
})

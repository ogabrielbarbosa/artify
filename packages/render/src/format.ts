import { contrastRatio, FONTS, type Brand, type CarouselDesign, type SlideWarningCode } from './hash.js'
import { fitLadder } from './layout.js'
import { avatar, el, H, handleOf, initials, textLines, verifiedBadge, W, type El } from './templates/common.js'

/** O formato único: coluna de 920 no centro, cabeçalho opcional, título e texto na escada. */
const COL_W = 920
const BOX_H = 860
/** Foto 96 + margem 40: o que a caixa do texto ganha sem cabeçalho. */
const HEADER_H = 96 + 40
const TOP = 120
const GAP = 48
const STEPS = 8

export type SlideCtx = {
  design: CarouselDesign
  brand: Brand
  title: string
  body: string
  /** Só no último slide; vira o último parágrafo do texto. */
  cta: string | null
  index: number
  total: number
  photoSrc?: string
  /**
   * Só o editor: título/texto vazios saem como nó `data-field` vazio (`data-empty`) no
   * tamanho do degrau 0, para dar onde clicar. O worker e a exportação nunca ligam.
   */
  placeholders?: boolean
}

const rgba = (hex: string, a: number): string => {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}
const onAccent = (hex: string) => (contrastRatio('#000000', hex) >= contrastRatio('#FFFFFF', hex) ? '#000000' : '#FFFFFF')

/** Foto do avatar com o que o editor precisa para cair nas iniciais se a URL falhar (o satori ignora `data-*`). */
const withFallback = (a: El, brand: Brand, accent: string): El =>
  a.type === 'img'
    ? { ...a, props: { ...a.props, 'data-avatar': initials(brand.displayName || brand.handle), 'data-accent': accent, 'data-on-accent': onAccent(accent) } }
    : a

/** Degrau k: `round(size·(1−k/16))`. */
const ladder = (d: CarouselDesign): number[][] =>
  Array.from({ length: STEPS }, (_, k) => {
    const s = (size: number) => Math.round(size * (1 - k / 16))
    return [s(d.title_size), s(d.body_size), s(d.body_size)]
  })

/**
 * Um slide no visual pedido. `overflow` ≈ caracteres que não couberam no menor degrau
 * (soma dos blocos); `overflowBy` o mesmo por aviso de corte.
 */
export function layoutSlide(s: SlideCtx): {
  el: El
  warnings: SlideWarningCode[]
  overflow: number
  overflowBy: Partial<Record<SlideWarningCode, number>>
} {
  const d = s.design
  const photo = !!s.photoSrc
  const text = photo ? d.photo_text : d.text
  const muted = photo ? rgba(d.photo_text, 0.75) : d.muted
  const center = d.align === 'center'

  const fit = fitLadder(
    [
      { text: s.title, weight: 700, font: d.title_font },
      { text: s.body, weight: 400, font: d.body_font },
      { text: s.cta ?? '', weight: 400, font: d.body_font },
    ],
    {
      font: d.body_font,
      steps: ladder(d),
      lineHeights: [d.line_height, d.line_height, d.line_height],
      gap: GAP,
      width: COL_W,
      height: BOX_H + (d.show_header ? 0 : HEADER_H),
      maxLines: [4, Infinity, Infinity],
    },
  )
  const codes: SlideWarningCode[] = ['title_truncated', 'body_truncated', 'cta_truncated']
  const warnings: SlideWarningCode[] = []
  const overflowBy: Partial<Record<SlideWarningCode, number>> = {}
  fit.truncated.forEach((t, i) => {
    if (!t) return
    warnings.push(codes[i]!)
    overflowBy[codes[i]!] = fit.overflow[i]!
  })

  const step0 = ladder(d)[0]!
  const fields = (['title', 'body', 'cta'] as const).flatMap((name, i) => {
    const lines = fit.lines[i]!
    const font = i === 0 ? d.title_font : d.body_font
    const base = { name, family: FONTS[font].family, weight: (i === 0 ? 700 : 400) as 400 | 700 }
    if (lines.length) return [{ ...base, lines, size: fit.sizes[i]!, empty: false }]
    if (s.placeholders && name !== 'cta') return [{ ...base, lines, size: step0[i]!, empty: true }]
    return []
  })
  const texts = fields.map((f, i) =>
    el(
      'div',
      {
        display: 'flex',
        flexDirection: 'column',
        alignItems: center ? 'center' : 'flex-start',
        textAlign: d.align,
        fontFamily: f.family,
        marginBottom: i < fields.length - 1 ? GAP : 0,
        // Vazio: uma linha do degrau 0, com a letra do campo (o editor desenha a dica por CSS).
        ...(f.empty
          ? { width: COL_W, height: f.size * d.line_height, fontSize: f.size, lineHeight: `${f.size * d.line_height}px`, fontWeight: f.weight, color: text }
          : {}),
      },
      f.empty ? '' : textLines(f.lines, { size: f.size, lineHeight: d.line_height, color: text, accent: d.accent, weight: f.weight }),
      { 'data-field': f.name, 'data-size': f.size, 'data-width': COL_W, ...(f.empty ? { 'data-empty': true } : {}) },
    ),
  )

  const column: El[] = []
  if (d.show_header) {
    const nameRow: El[] = [el('div', { display: 'flex', fontSize: 40, fontWeight: 700, color: text }, s.brand.displayName)]
    if (d.show_verified && s.brand.isVerified) nameRow.push(el('div', { display: 'flex', marginLeft: 10 }, [verifiedBadge(36, d.accent)]))
    column.push(
      el('div', { display: 'flex', alignItems: 'center', marginBottom: 40, fontFamily: FONTS[d.body_font].family }, [
        withFallback(avatar(s.brand, 96, { accent: d.accent, onAccent: onAccent(d.accent) }), s.brand, d.accent),
        el('div', { display: 'flex', flexDirection: 'column', marginLeft: 24 }, [
          el('div', { display: 'flex', alignItems: 'center' }, nameRow),
          el('div', { display: 'flex', fontSize: 34, color: muted }, handleOf(s.brand.handle)),
        ]),
      ]),
    )
  }
  column.push(...texts)

  const corner = (side: 'left' | 'right', t: string) =>
    el('div', { display: 'flex', position: 'absolute', bottom: 64, [side]: 80, fontSize: 26, color: muted, fontFamily: FONTS[d.body_font].family }, t)

  const children: El[] = []
  if (s.photoSrc) {
    children.push(
      el('img', { position: 'absolute', top: 0, left: 0, width: W, height: H, objectFit: 'cover' }, undefined, { src: s.photoSrc, width: W, height: H }),
      el('div', { display: 'flex', position: 'absolute', top: 0, left: 0, width: W, height: H, background: `rgba(0,0,0,${d.overlay / 100})` }),
    )
  }
  children.push(el('div', { display: 'flex', flexDirection: 'column', width: COL_W }, column))
  if (s.index === 0 && d.cover_hint) children.push(corner('left', d.cover_hint))
  if (d.show_counter) children.push(corner('right', `${s.index + 1}/${s.total}`))

  return {
    el: el(
      'div',
      {
        display: 'flex',
        flexDirection: 'column',
        width: W,
        height: H,
        background: d.background,
        alignItems: 'center',
        justifyContent: d.vertical === 'top' ? 'flex-start' : 'center',
        ...(d.vertical === 'top' ? { paddingTop: TOP } : {}),
        position: 'relative',
      },
      children,
      { 'data-slide': s.index },
    ),
    warnings,
    overflow: fit.overflow.reduce((a, b) => a + b, 0),
    overflowBy,
  }
}

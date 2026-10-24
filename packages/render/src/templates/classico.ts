import type { Brand, CarouselStyle, SlideWarningCode, TemplateOptions } from '../hash.js'
import { fitLadder } from '../layout.js'
import { avatar, el, H, handleOf, paletteOf, textLines, W, type El } from './common.js'

/** Clássico: título + texto, capa grande, CTA em pílula no último slide. Medidas do spec (px, 1080×1350). */
const SIDE = 96
const TOP = 112
const CONTENT_W = W - SIDE * 2
const BOX_H = 900
const COVER_STEPS = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [120 - k * 8, Math.round(40 - (k * 12) / 7)])
const MID_STEPS = [
  [80, 44],
  [72, 40],
  [64, 36],
  [56, 32],
  [48, 30],
]
const CTA_STEPS = [[40], [36], [32], [28]]
const TITLE_MAX_LINES = 4
const CTA_MAX_LINES = 2

export type SlideCtx = {
  index: number
  total: number
  title: string
  body: string
  /** Só no último slide. */
  cta: string | null
  style: CarouselStyle
  /** Com os padrões preenchidos (`optionsOf`). */
  options: Required<TemplateOptions>
  brand: Brand
}

/** Altura que o cabeçalho ocupa (foto 72 + margem 64): sem ele, a caixa do texto cresce isso. */
const HEADER_H = 72 + 64

export function classicoSlide(s: SlideCtx): { el: El; warnings: SlideWarningCode[] } {
  const p = paletteOf(s.style)
  const warnings: SlideWarningCode[] = []
  const cover = s.index === 0
  const font = s.style.font
  const o = s.options
  const numbered = !cover && o.number_style === 'numero'

  let ctaEl: El | null = null
  let ctaH = 0
  if (s.cta) {
    const c = fitLadder([{ text: s.cta, weight: 700 }], {
      font,
      steps: CTA_STEPS,
      lineHeights: [1.2],
      gap: 0,
      width: CONTENT_W - 96,
      height: 2 * 40 * 1.2,
      maxLines: [CTA_MAX_LINES],
    })
    if (c.truncated[0]) warnings.push('cta_truncated')
    const size = c.sizes[0]!
    ctaH = c.lines[0]!.length * size * 1.2 + 48 + 40
    ctaEl = el(
      'div',
      {
        display: 'flex',
        flexDirection: 'column',
        alignSelf: 'flex-start',
        background: p.accent,
        borderRadius: 999,
        padding: '24px 48px',
        marginTop: 40,
      },
      textLines(c.lines[0]!, { size, lineHeight: 1.2, color: p.onAccent, accent: p.onAccent, weight: 700 }),
    )
  }

  const ladder = fitLadder(
    [
      { text: s.title, weight: 700 },
      { text: s.body, weight: 400 },
    ],
    {
      font,
      steps: cover ? COVER_STEPS : MID_STEPS,
      lineHeights: [cover ? 1.05 : 1.15, 1.3],
      gap: 32,
      width: CONTENT_W,
      height: BOX_H - ctaH - (numbered ? 72 : 0) + (o.show_brand ? 0 : HEADER_H),
      maxLines: [TITLE_MAX_LINES, Infinity],
    },
  )
  if (ladder.truncated[0]) warnings.push('title_truncated')
  if (ladder.truncated[1]) warnings.push('body_truncated')
  const [tSize, bSize] = ladder.sizes as [number, number]

  const header = el('div', { display: 'flex', alignItems: 'center' }, [
    avatar(s.brand, 72, p),
    el('div', { display: 'flex', flexDirection: 'column', marginLeft: 20 }, [
      el('div', { display: 'flex', fontSize: 28, fontWeight: 700, color: p.text }, s.brand.displayName),
      el('div', { display: 'flex', fontSize: 24, fontWeight: 400, color: p.muted }, handleOf(s.brand.handle)),
    ]),
  ])

  const blocks: El[] = []
  if (numbered) {
    blocks.push(
      el('div', { display: 'flex', fontSize: 40, fontWeight: 700, color: p.accent, marginBottom: 32 }, String(s.index + 1).padStart(2, '0')),
    )
  }
  if (ladder.lines[0]!.length) {
    blocks.push(
      el(
        'div',
        { display: 'flex', flexDirection: 'column', marginBottom: ladder.lines[1]!.length ? 32 : 0 },
        textLines(ladder.lines[0]!, { size: tSize, lineHeight: cover ? 1.05 : 1.15, color: p.text, accent: p.accent, weight: 700 }),
      ),
    )
  }
  if (ladder.lines[1]!.length) {
    blocks.push(
      el(
        'div',
        { display: 'flex', flexDirection: 'column' },
        textLines(ladder.lines[1]!, { size: bSize, lineHeight: 1.3, color: cover ? p.muted : p.text, accent: p.accent, weight: 400 }),
      ),
    )
  }
  if (ctaEl) blocks.push(ctaEl)

  const footer = el('div', { display: 'flex', justifyContent: 'flex-end', alignItems: 'center', height: 40 }, [
    cover
      ? el('div', { display: 'flex', fontSize: 32, fontWeight: 700, color: p.accent }, o.cover_hint)
      : el('div', { display: 'flex', fontSize: 28, fontWeight: 400, color: p.muted }, o.show_counter ? `${s.index + 1}/${s.total}` : ''),
  ])

  return {
    el: el(
      'div',
      {
        display: 'flex',
        flexDirection: 'column',
        width: W,
        height: H,
        background: p.bg,
        padding: `${TOP}px ${SIDE}px`,
        fontFamily: p.family,
      },
      [
        ...(o.show_brand ? [header] : []),
        el(
          'div',
          { display: 'flex', flexDirection: 'column', flexGrow: 1, justifyContent: cover ? 'center' : 'flex-start', marginTop: cover || !o.show_brand ? 0 : 64 },
          blocks,
        ),
        footer,
      ],
    ),
    warnings,
  }
}

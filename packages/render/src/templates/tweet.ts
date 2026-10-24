import type { SlideWarningCode } from '../hash.js'
import { fitLadder } from '../layout.js'
import { avatar, el, H, handleOf, paletteOf, textLines, verifiedBadge, W, type El } from './common.js'
import type { SlideCtx } from './classico.js'

/** Tweet: o carrossel estilo post do X. Sem curtidas, retweets nem data (nada de métrica inventada). */
const COL_W = 920
const BOX_H = 860
const STEPS = Array.from({ length: 8 }, (_, k) => 64 - k * 4).map((s) => [s, s])

export function tweetSlide(s: SlideCtx): { el: El; warnings: SlideWarningCode[] } {
  const p = paletteOf(s.style)
  const warnings: SlideWarningCode[] = []
  // O CTA entra como último parágrafo do último slide.
  const body = s.cta ? [s.body, s.cta].filter(Boolean).join('\n\n') : s.body
  const ladder = fitLadder(
    [
      { text: s.title, weight: 700 },
      { text: body, weight: 400 },
    ],
    {
      font: s.style.font,
      steps: STEPS,
      lineHeights: [1.3, 1.3],
      gap: 48,
      width: COL_W,
      // Sem cabeçalho (foto 96 + margem 40), a caixa do texto cresce isso.
      height: BOX_H + (s.options.show_brand ? 0 : 96 + 40),
      maxLines: [4, Infinity],
    },
  )
  if (ladder.truncated[0]) warnings.push('title_truncated')
  if (ladder.truncated[1]) warnings.push(s.cta ? 'cta_truncated' : 'body_truncated')
  const size = ladder.sizes[0]!

  const nameRow: El[] = [el('div', { display: 'flex', fontSize: 40, fontWeight: 700, color: p.text }, s.brand.displayName)]
  if (s.brand.isVerified) nameRow.push(el('div', { display: 'flex', marginLeft: 10 }, [verifiedBadge(36)]))

  const header = el('div', { display: 'flex', alignItems: 'center', marginBottom: 40 }, [
    avatar(s.brand, 96, p),
    el('div', { display: 'flex', flexDirection: 'column', marginLeft: 24 }, [
      el('div', { display: 'flex', alignItems: 'center' }, nameRow),
      el('div', { display: 'flex', fontSize: 34, color: p.muted }, handleOf(s.brand.handle)),
    ]),
  ])
  const texts: El[] = []
  if (ladder.lines[0]!.length) {
    texts.push(
      el(
        'div',
        { display: 'flex', flexDirection: 'column', marginBottom: ladder.lines[1]!.length ? 48 : 0 },
        textLines(ladder.lines[0]!, { size, lineHeight: 1.3, color: p.text, accent: p.accent, weight: 700 }),
      ),
    )
  }
  if (ladder.lines[1]!.length) {
    texts.push(
      el('div', { display: 'flex', flexDirection: 'column' }, textLines(ladder.lines[1]!, { size, lineHeight: 1.3, color: p.text, accent: p.accent, weight: 400 })),
    )
  }

  return {
    el: el(
      'div',
      { display: 'flex', width: W, height: H, background: p.bg, alignItems: 'center', justifyContent: 'center', fontFamily: p.family, position: 'relative' },
      [
        el('div', { display: 'flex', flexDirection: 'column', width: COL_W }, s.options.show_brand ? [header, ...texts] : texts),
        ...(s.options.show_counter
          ? [el('div', { display: 'flex', position: 'absolute', bottom: 64, right: 80, fontSize: 26, color: p.muted }, `${s.index + 1}/${s.total}`)]
          : []),
      ],
    ),
    warnings,
  }
}

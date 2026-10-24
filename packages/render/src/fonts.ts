import opentype from 'opentype.js'
import { FONTS, type FontKey } from './hash.js'
import { sources } from './sources.js'
import { graphemes, isEmoji, type Run } from './text.js'

const bufs = new Map<string, ArrayBuffer>()
const parsed = new Map<string, opentype.Font>()

export function fontBuffer(font: FontKey, weight: 400 | 700): ArrayBuffer {
  const file = weight === 700 ? FONTS[font].file700 : FONTS[font].file400
  let b = bufs.get(file)
  if (!b) {
    b = sources().font(file)
    bufs.set(file, b)
  }
  return b
}

function fontOf(font: FontKey, weight: 400 | 700): opentype.Font {
  const key = `${font}-${weight}`
  let f = parsed.get(key)
  if (!f) {
    f = opentype.parse(fontBuffer(font, weight))
    parsed.set(key, f)
  }
  return f
}

export const hasGlyph = (font: FontKey, ch: string): boolean => fontOf(font, 400).charToGlyphIndex(ch) > 0

/**
 * Largura do texto em px, com a mesma TTF que o satori usa. Emoji mede 1 em;
 * caractere sem glifo na fonte mede pela Inter (a reserva).
 */
export function measureText(text: string, font: FontKey, size: number, weight: 400 | 700): number {
  let width = 0
  let chunk = ''
  let chunkFont: FontKey = font
  const flush = () => {
    if (chunk) width += fontOf(chunkFont, weight).getAdvanceWidth(chunk, size, { kerning: true })
    chunk = ''
  }
  for (const g of graphemes(text)) {
    if (isEmoji(g)) {
      flush()
      width += size
      continue
    }
    const use: FontKey = [...g].every((ch) => /\p{M}/u.test(ch) || hasGlyph(font, ch)) ? font : 'inter'
    if (use !== chunkFont) {
      flush()
      chunkFont = use
    }
    chunk += g
  }
  flush()
  return width
}

export const measureRuns = (runs: Run[], font: FontKey, size: number, weight: 400 | 700): number =>
  runs.reduce((w, r) => w + measureText(r.text, font, size, r.bold ? 700 : weight), 0)

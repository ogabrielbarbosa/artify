import type { FontKey } from './hash.js'
import { hasGlyph } from './fonts.js'

export type Run = { text: string; bold: boolean; accent: boolean }

const segmenter = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' })
export const graphemes = (s: string): string[] => [...segmenter.segment(s)].map((x) => x.segment)

/** Emoji (pictográfico, bandeira de indicadores regionais ou keycap): desenhado pelo Twemoji. */
export const isEmoji = (g: string): boolean =>
  /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(g) || /^[0-9#*]️?⃣$/u.test(g)

/** NFC; espaços repetidos viram um; mais de uma linha em branco vira uma; pontas aparadas. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t ]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Uma linha do texto em runs: `**trecho**` sai em negrito no destaque; linha que começa com `- ` vira `• `. */
export function parseRuns(line: string): Run[] {
  const src = line.startsWith('- ') ? `• ${line.slice(2)}` : line
  const out: Run[] = []
  let last = 0
  for (const m of src.matchAll(/\*\*(.+?)\*\*/g)) {
    if (m.index! > last) out.push({ text: src.slice(last, m.index), bold: false, accent: false })
    out.push({ text: m[1]!, bold: true, accent: true })
    last = m.index! + m[0].length
  }
  if (last < src.length) out.push({ text: src.slice(last), bold: false, accent: false })
  return out
}

/**
 * Tira o que nenhuma fonte desenha (a escolhida, a Inter de reserva ou o
 * Twemoji): CJK, árabe… `removed` vira o aviso `unsupported_chars`.
 */
export function stripUnsupported(
  text: string,
  font: FontKey,
  emojiOk: (g: string) => boolean = () => true,
): { text: string; removed: boolean } {
  let removed = false
  const out = graphemes(text).filter((g) => {
    if (/^\s$/u.test(g)) return true
    if (isEmoji(g)) {
      const ok = emojiOk(g)
      if (!ok) removed = true
      return ok
    }
    const ok = [...g].every((ch) => /\p{M}/u.test(ch) || hasGlyph(font, ch) || hasGlyph('inter', ch))
    if (!ok) removed = true
    return ok
  })
  return { text: out.join(''), removed }
}

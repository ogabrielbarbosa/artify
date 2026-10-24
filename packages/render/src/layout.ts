import type { FontKey } from './hash.js'
import { measureText } from './fonts.js'
import { graphemes, parseRuns, type Run } from './text.js'

type Ch = { g: string; bold: boolean; accent: boolean }
type Line = Ch[]
type Opts = { font: FontKey; size: number; weight: 400 | 700; width: number }

const ELLIPSIS = '…'

function toRuns(line: Line): Run[] {
  const out: Run[] = []
  for (const c of line) {
    const last = out.at(-1)
    if (last && last.bold === c.bold && last.accent === c.accent) last.text += c.g
    else out.push({ text: c.g, bold: c.bold, accent: c.accent })
  }
  return out
}

function widthOf(chars: Ch[], o: Opts): number {
  let w = 0
  let i = 0
  while (i < chars.length) {
    let j = i
    let text = ''
    while (j < chars.length && chars[j]!.bold === chars[i]!.bold) text += chars[j++]!.g
    w += measureText(text, o.font, o.size, chars[i]!.bold ? 700 : o.weight)
    i = j
  }
  return w
}

function charsOf(paragraph: string, weight: 400 | 700): Ch[] {
  return parseRuns(paragraph).flatMap((r) =>
    graphemes(r.text).map((g) => ({ g, bold: r.bold || weight === 700, accent: r.accent })),
  )
}

/** Quebra um parágrafo (sem `\n`) palavra a palavra; palavra maior que a largura quebra por caractere. */
function wrap(chars: Ch[], o: Opts): Line[] {
  // Cada palavra leva o espaço que veio antes dela (com o estilo original).
  const words: { sep: Ch | null; chars: Ch[] }[] = []
  let sep: Ch | null = null
  let cur: Ch[] = []
  for (const c of chars) {
    if (c.g === ' ') {
      if (cur.length) words.push({ sep, chars: cur })
      cur = []
      sep = c
    } else cur.push(c)
  }
  if (cur.length) words.push({ sep, chars: cur })

  const lines: Line[] = []
  let line: Line = []
  for (const w of words) {
    let word = w.chars
    const candidate = line.length ? [...line, w.sep ?? { g: ' ', bold: false, accent: false }, ...word] : word
    if (widthOf(candidate, o) <= o.width) {
      line = candidate
      continue
    }
    if (line.length) lines.push(line)
    line = []
    // Palavra que sozinha não cabe: por caractere.
    while (widthOf(word, o) > o.width) {
      let k = 1
      while (k < word.length && widthOf(word.slice(0, k + 1), o) <= o.width) k++
      lines.push(word.slice(0, k))
      word = word.slice(k)
    }
    line = word
  }
  if (line.length) lines.push(line)
  return lines
}

function layoutLines(text: string, o: Opts): Line[] {
  if (!text) return []
  return text.split('\n').flatMap((p) => (p === '' ? [[]] : wrap(charsOf(p, o.weight), o)))
}

/** Linhas prontas (runs por linha) para o satori desenhar com `white-space: pre`. */
export function layoutText(text: string, o: Opts): Run[][] {
  return layoutLines(text, o).map(toRuns)
}

/** Corta em `n` linhas; a última termina em "…" no limite de palavra (ou de caractere, se a palavra não couber). */
function truncate(lines: Line[], n: number, o: Opts): Line[] {
  if (n <= 0) return []
  const kept = lines.slice(0, n)
  let last = [...kept[n - 1]!]
  const style = last.at(-1) ?? { g: '', bold: o.weight === 700, accent: false }
  const withDots = (l: Line): Line => [...l, { g: ELLIPSIS, bold: style.bold, accent: false }]
  while (last.length && widthOf(withDots(last), o) > o.width) {
    const sp = last.map((c) => c.g).lastIndexOf(' ')
    last = sp > 0 ? last.slice(0, sp) : last.slice(0, -1)
  }
  while (last.length && last.at(-1)!.g === ' ') last.pop()
  kept[n - 1] = withDots(last)
  return kept
}

/** `overflow` ≈ caracteres que não couberam, por bloco (0 sem corte). */
export type LadderResult = { sizes: number[]; lines: Run[][][]; truncated: boolean[]; overflow: number[] }

const charCount = (lines: Line[]): number => lines.reduce((n, l) => n + l.length, 0)

/**
 * Escada de tamanhos: usa o maior degrau em que todos os blocos cabem na
 * caixa. No menor degrau, se ainda não cabe, corta (bloco com `maxLines` em
 * N linhas; o último bloco no que sobra da altura) e marca `truncated`.
 * Cada bloco pode ter a própria fonte (`font`); sem ela, a de `o.font`.
 */
export function fitLadder(
  blocks: { text: string; weight: 400 | 700; font?: FontKey }[],
  o: {
    font: FontKey
    steps: number[][]
    lineHeights: number[]
    gap: number
    width: number
    height: number
    maxLines?: number[]
  },
): LadderResult {
  const heightOf = (lines: Line[][], sizes: number[]) => {
    let h = 0
    let n = 0
    lines.forEach((ls, i) => {
      if (!ls.length) return
      h += ls.length * sizes[i]! * o.lineHeights[i]!
      n++
    })
    return h + Math.max(0, n - 1) * o.gap
  }
  const optsOf = (i: number, sizes: number[]): Opts => ({
    font: blocks[i]!.font ?? o.font,
    size: sizes[i]!,
    weight: blocks[i]!.weight,
    width: o.width,
  })

  for (const [k, sizes] of o.steps.entries()) {
    const lines = blocks.map((b, i) => layoutLines(b.text, optsOf(i, sizes)))
    const withinMax = lines.every((ls, i) => ls.length <= (o.maxLines?.[i] ?? Infinity))
    if (withinMax && heightOf(lines, sizes) <= o.height) {
      return { sizes, lines: lines.map((ls) => ls.map(toRuns)), truncated: blocks.map(() => false), overflow: blocks.map(() => 0) }
    }
    if (k < o.steps.length - 1) continue

    // Menor degrau: corta.
    const truncated = blocks.map(() => false)
    const out = lines.map((ls, i) => {
      const max = o.maxLines?.[i] ?? Infinity
      if (ls.length > max) {
        truncated[i] = true
        return truncate(ls, max, optsOf(i, sizes))
      }
      return ls
    })
    for (let i = out.length - 1; i >= 0 && heightOf(out, sizes) > o.height; i--) {
      const ls = out[i]!
      if (!ls.length) continue
      const others = heightOf(out.map((x, j) => (j === i ? [] : x)), sizes)
      const hasOthers = out.some((x, j) => j !== i && x.length)
      const avail = o.height - others - (hasOthers ? o.gap : 0)
      const fit = Math.max(1, Math.floor(avail / (sizes[i]! * o.lineHeights[i]!)))
      if (fit < ls.length) {
        out[i] = truncate(ls, fit, optsOf(i, sizes))
        truncated[i] = true
      }
    }
    // O "…" não conta como texto que ficou.
    const overflow = out.map((ls, i) => (truncated[i] ? Math.max(1, charCount(lines[i]!) - (charCount(ls) - 1)) : 0))
    return { sizes, lines: out.map((ls) => ls.map(toRuns)), truncated, overflow }
  }
  throw new Error('fitLadder: escada vazia')
}

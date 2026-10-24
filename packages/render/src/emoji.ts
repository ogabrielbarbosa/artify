import { toBase64 } from './base64.js'
import { sources } from './sources.js'

/** SVGs do Twemoji (CC-BY 4.0), um arquivo por sequência de codepoints em hex. */
/** Só os achados: no navegador um emoji ainda não baixado não pode ficar marcado como ausente. */
const cache = new Map<string, string>()

const codepoints = (s: string) => [...s].map((c) => c.codePointAt(0)!.toString(16))

/** Nomes de arquivo a tentar para o grafema: com `fe0f` e, se não existir, sem ele. */
export function emojiNames(segment: string): string[] {
  const cps = codepoints(segment)
  return [...new Set([cps.join('-'), cps.filter((c) => c !== 'fe0f').join('-')])].filter(Boolean)
}

/** Data URI do SVG do emoji, ou `null` se o Twemoji não tem esse grafema. */
export function emojiSvg(segment: string): string | null {
  const hit = cache.get(segment)
  if (hit) return hit
  let uri: string | null = null
  for (const name of emojiNames(segment)) {
    const bytes = sources().emoji(name)
    if (bytes) {
      uri = `data:image/svg+xml;base64,${toBase64(bytes)}`
      break
    }
  }
  if (uri) cache.set(segment, uri)
  return uri
}

export const hasEmoji = (segment: string): boolean => emojiSvg(segment) !== null

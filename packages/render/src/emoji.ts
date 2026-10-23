import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
/** SVGs do Twemoji (CC-BY 4.0), um arquivo por sequência de codepoints em hex. */
const DIR = dirname(require.resolve('@twemoji/svg/package.json'))
const cache = new Map<string, string | null>()

const codepoints = (s: string) => [...s].map((c) => c.codePointAt(0)!.toString(16))

/** Arquivo do Twemoji do grafema: tenta com `fe0f` e, se não existir, sem ele. */
function fileOf(segment: string): string | null {
  const cps = codepoints(segment)
  for (const name of [cps.join('-'), cps.filter((c) => c !== 'fe0f').join('-')]) {
    const p = join(DIR, `${name}.svg`)
    if (name && existsSync(p)) return p
  }
  return null
}

/** Data URI do SVG do emoji, ou `null` se o Twemoji não tem esse grafema. */
export function emojiSvg(segment: string): string | null {
  if (cache.has(segment)) return cache.get(segment)!
  const file = fileOf(segment)
  const uri = file ? `data:image/svg+xml;base64,${readFileSync(file).toString('base64')}` : null
  cache.set(segment, uri)
  return uri
}

export const hasEmoji = (segment: string): boolean => emojiSvg(segment) !== null

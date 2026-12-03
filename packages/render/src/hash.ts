/**
 * Parte pura do `@repo/render` (subpath `@repo/render/hash`): tipos, fontes, limites
 * e o visual do carrossel (`design.ts`, reexportado aqui, com o `deckHash`). Sem import
 * nenhum, para o `core` e o web usarem sem puxar sharp/satori.
 */
export * from './design.js'

export type FontKey =
  | 'inter'
  | 'montserrat'
  | 'lora'
  | 'poppins'
  | 'dm-sans'
  | 'space-grotesk'
  | 'playfair-display'
  | 'merriweather'
  | 'archivo'
  | 'ibm-plex-sans'
  | 'archivo-expanded'
/** `avatarUrl`: a foto por URL (o web); o worker passa `avatarPng`, que vence. */
export type Brand = { displayName: string; handle: string; avatarPng: Uint8Array | null; avatarUrl?: string; isVerified: boolean }
/** `id` é do editor: não desenha nem entra no hash. */
export type SlideInput = { id?: string; title: string; body: string; photo_id?: string | null }

export type SlideWarningCode =
  | 'title_truncated'
  | 'body_truncated'
  | 'cta_truncated'
  | 'unsupported_chars'
  | 'low_contrast'
  | 'cover_over_10_words'
  | 'body_over_15_words'
  | 'over_8_slides'
  | 'photo_missing'
export type SlideWarning = { slide: number; code: SlideWarningCode; overflow_chars?: number }

function channel(c: number): number {
  const s = c / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
function luminance(hex: string): number {
  const n = Number.parseInt(hex.replace('#', ''), 16)
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
}
/** Razão de contraste WCAG entre duas cores `#RRGGBB`. */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number]
  return (x + 0.05) / (y + 0.05)
}
export const FONTS: Record<FontKey, { label: string; family: string; file400: string; file700: string }> = {
  inter: { label: 'Inter', family: 'Inter', file400: 'inter-400.ttf', file700: 'inter-700.ttf' },
  montserrat: { label: 'Montserrat', family: 'Montserrat', file400: 'montserrat-400.ttf', file700: 'montserrat-700.ttf' },
  lora: { label: 'Lora', family: 'Lora', file400: 'lora-400.ttf', file700: 'lora-700.ttf' },
  'poppins': { label: 'Poppins', family: 'Poppins', file400: 'poppins-400.woff', file700: 'poppins-700.woff' },
  'dm-sans': { label: 'DM Sans', family: 'DM Sans', file400: 'dm-sans-400.woff', file700: 'dm-sans-700.woff' },
  'space-grotesk': { label: 'Space Grotesk', family: 'Space Grotesk', file400: 'space-grotesk-400.woff', file700: 'space-grotesk-700.woff' },
  'playfair-display': { label: 'Playfair Display', family: 'Playfair Display', file400: 'playfair-display-400.woff', file700: 'playfair-display-700.woff' },
  'merriweather': { label: 'Merriweather', family: 'Merriweather', file400: 'merriweather-400.woff', file700: 'merriweather-700.woff' },
  'archivo': { label: 'Archivo', family: 'Archivo', file400: 'archivo-400.woff', file700: 'archivo-700.woff' },
  'ibm-plex-sans': { label: 'IBM Plex Sans', family: 'IBM Plex Sans', file400: 'ibm-plex-sans-400.woff', file700: 'ibm-plex-sans-700.woff' },
  'archivo-expanded': { label: 'Archivo Expanded', family: 'Archivo Expanded', file400: 'archivo-expanded-400.ttf', file700: 'archivo-expanded-700.ttf' },
}

/** JSON com chaves ordenadas e texto em NFC. */
export function canonical(v: unknown): string {
  if (typeof v === 'string') return JSON.stringify(v.normalize('NFC'))
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(v ?? null)
}

/** FNV-1a 64 em hexadecimal (16 dígitos). */
export function fnv64(data: string): string {
  let h = 0xcbf29ce484222325n
  const prime = 0x100000001b3n
  for (const b of new TextEncoder().encode(data)) {
    h ^= BigInt(b)
    h = (h * prime) & 0xffffffffffffffffn
  }
  return h.toString(16).padStart(16, '0')
}

/** Limites do conteúdo que vira slides: os mesmos no `core` (ao enfileirar) e no worker (ao desenhar). */
export const RENDER_LIMITS = { slides: { instagram: 20, linkedin: 50 }, titleMax: 200, bodyMax: 1200 } as const

/** O que impede desenhar os slides (caminho + motivo, em português), ou `null`. */
export function renderContentProblem(platform: 'instagram' | 'linkedin', slides: SlideInput[]): string | null {
  const max = RENDER_LIMITS.slides[platform]
  if (slides.length === 0) return 'slides: escreva ao menos 1 slide'
  if (slides.length > max) return `slides: no máximo ${max}`
  for (const [i, s] of slides.entries()) {
    if (!s.title.trim() && !s.body.trim()) return `slides.${i}: título e texto vazios`
    if ([...s.title].length > RENDER_LIMITS.titleMax) return `slides.${i}.title: até ${RENDER_LIMITS.titleMax} caracteres`
    if ([...s.body].length > RENDER_LIMITS.bodyMax) return `slides.${i}.body: até ${RENDER_LIMITS.bodyMax} caracteres`
  }
  return null
}

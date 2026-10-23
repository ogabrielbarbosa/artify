/**
 * Parte pura do `@repo/render` (subpath `@repo/render/hash`): tipos, listas
 * fechadas do visual e o `renderHash`. Sem import nenhum, para o `core` e o web
 * usarem sem puxar sharp/satori.
 */

export type CarouselTemplate = 'classico' | 'tweet'
export const TEMPLATES: readonly CarouselTemplate[] = ['classico', 'tweet']

export type Background = 'branco' | 'creme' | 'grafite' | 'preto'
export type Accent = 'azul' | 'verde' | 'laranja' | 'rosa' | 'roxo' | 'vermelho' | 'amarelo' | 'turquesa'
export type FontKey = 'inter' | 'montserrat' | 'lora'
export type CarouselStyle = { background: Background; accent: Accent; font: FontKey }
export const DEFAULT_STYLE: CarouselStyle = { background: 'branco', accent: 'azul', font: 'inter' }
export const DEFAULT_TEMPLATE: CarouselTemplate = 'classico'

export type Brand = { displayName: string; handle: string; avatarPng: Uint8Array | null; isVerified: boolean }
export type SlideInput = { title: string; body: string }
export type RenderInput = {
  template: CarouselTemplate
  style: CarouselStyle
  brand: Brand
  slides: SlideInput[]
  cta: string | null
}
export type SlideWarningCode = 'title_truncated' | 'body_truncated' | 'cta_truncated' | 'unsupported_chars'
export type SlideWarning = { slide: number; code: SlideWarningCode }

const LIGHT = { text: '#111111', muted: '#5B5B5B', dark: false }
const DARK = { text: '#F5F5F5', muted: '#A8A8A8', dark: true }
export const BACKGROUNDS: Record<Background, { label: string; hex: string; text: string; muted: string; dark: boolean }> = {
  branco: { label: 'Branco', hex: '#FFFFFF', ...LIGHT },
  creme: { label: 'Creme', hex: '#F6F1E7', ...LIGHT },
  grafite: { label: 'Grafite', hex: '#1F2328', ...DARK },
  preto: { label: 'Preto', hex: '#0B0B0C', ...DARK },
}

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
const onAccent = (hex: string): '#000000' | '#FFFFFF' =>
  contrastRatio('#000000', hex) >= contrastRatio('#FFFFFF', hex) ? '#000000' : '#FFFFFF'

const ACCENT_HEX: Record<Accent, [string, string]> = {
  azul: ['Azul', '#1D9BF0'],
  verde: ['Verde', '#16A34A'],
  laranja: ['Laranja', '#F97316'],
  rosa: ['Rosa', '#EC4899'],
  roxo: ['Roxo', '#7C3AED'],
  vermelho: ['Vermelho', '#DC2626'],
  amarelo: ['Amarelo', '#EAB308'],
  turquesa: ['Turquesa', '#0D9488'],
}
export const ACCENTS = Object.fromEntries(
  Object.entries(ACCENT_HEX).map(([k, [label, hex]]) => [k, { label, hex, onAccent: onAccent(hex) }]),
) as Record<Accent, { label: string; hex: string; onAccent: '#000000' | '#FFFFFF' }>

export const FONTS: Record<FontKey, { label: string; family: string; file400: string; file700: string }> = {
  inter: { label: 'Inter', family: 'Inter', file400: 'inter-400.ttf', file700: 'inter-700.ttf' },
  montserrat: { label: 'Montserrat', family: 'Montserrat', file400: 'montserrat-400.ttf', file700: 'montserrat-700.ttf' },
  lora: { label: 'Lora', family: 'Lora', file400: 'lora-400.ttf', file700: 'lora-700.ttf' },
}

/** JSON com chaves ordenadas e texto em NFC. */
function canonical(v: unknown): string {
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

/**
 * FNV-1a 64 do conteúdo e do visual (sem a marca): o web compara com o
 * `carousel_render.content_hash` para dizer se as imagens estão desatualizadas.
 */
export function renderHash(input: Omit<RenderInput, 'brand'>): string {
  const data = canonical({
    template: input.template,
    style: { background: input.style.background, accent: input.style.accent, font: input.style.font },
    slides: input.slides.map((s) => ({ title: s.title, body: s.body })),
    cta: input.cta ?? null,
  })
  let h = 0xcbf29ce484222325n
  const prime = 0x100000001b3n
  const bytes = new TextEncoder().encode(data)
  for (const b of bytes) {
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

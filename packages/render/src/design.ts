/**
 * Visual único do carrossel (`CarouselDesign`): padrão, validação, mescla, hash e avisos do método.
 * Puro. Usa de `hash.ts` só funções chamadas depois do carregamento (o ciclo é inofensivo).
 */
import { canonical, contrastRatio, FONTS, fnv64, type FontKey, type SlideInput, type SlideWarning } from './hash.js'
import type { Brand } from './hash.js'

export type CarouselDesign = {
  background: string
  text: string
  muted: string
  accent: string
  photo_text: string
  overlay: number
  title_font: FontKey
  body_font: FontKey
  title_size: number
  body_size: number
  line_height: number
  align: 'left' | 'center'
  vertical: 'top' | 'center'
  show_header: boolean
  show_verified: boolean
  show_counter: boolean
  cover_hint: string
}

export const DEFAULT_DESIGN: CarouselDesign = {
  background: '#FFFFFF',
  text: '#111111',
  muted: '#5B5B5B',
  accent: '#1D9BF0',
  photo_text: '#FFFFFF',
  overlay: 45,
  title_font: 'inter',
  body_font: 'inter',
  title_size: 64,
  body_size: 48,
  line_height: 1.3,
  align: 'left',
  vertical: 'center',
  show_header: true,
  show_verified: true,
  show_counter: true,
  cover_hint: 'Arrasta →',
}

export const DESIGN_PRESETS: Record<'branco' | 'creme' | 'grafite' | 'preto', { label: string; background: string; text: string; muted: string }> = {
  branco: { label: 'Branco', background: '#FFFFFF', text: '#111111', muted: '#5B5B5B' },
  creme: { label: 'Creme', background: '#F6F1E7', text: '#111111', muted: '#5B5B5B' },
  grafite: { label: 'Grafite', background: '#1F2328', text: '#F5F5F5', muted: '#A8A8A8' },
  preto: { label: 'Preto', background: '#0B0B0C', text: '#F5F5F5', muted: '#A8A8A8' },
}

const HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/
function hex(v: unknown, k: string): string {
  if (typeof v !== 'string' || !HEX.test(v)) throw new Error(`design.${k}`)
  let h = v.slice(1)
  if (h.length === 3) h = [...h].map((c) => c + c).join('')
  return `#${h.toUpperCase()}`
}
const num = (min: number, max: number) => (v: unknown, k: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new Error(`design.${k}`)
  return v
}
const bool = (v: unknown, k: string): boolean => {
  if (typeof v !== 'boolean') throw new Error(`design.${k}`)
  return v
}
const oneOf = <T extends string>(opts: readonly T[]) => (v: unknown, k: string): T => {
  if (typeof v !== 'string' || !opts.includes(v as T)) throw new Error(`design.${k}`)
  return v as T
}
const font = (v: unknown, k: string): FontKey => {
  if (typeof v !== 'string' || !Object.hasOwn(FONTS, v)) throw new Error(`design.${k}`)
  return v as FontKey
}
const PARSERS: { [K in keyof CarouselDesign]: (v: unknown, k: string) => CarouselDesign[K] } = {
  background: hex,
  text: hex,
  muted: hex,
  accent: hex,
  photo_text: hex,
  overlay: num(0, 80),
  title_font: font,
  body_font: font,
  title_size: num(40, 96),
  body_size: num(28, 80),
  line_height: num(1.1, 1.6),
  align: oneOf(['left', 'center'] as const),
  vertical: oneOf(['top', 'center'] as const),
  show_header: bool,
  show_verified: bool,
  show_counter: bool,
  cover_hint: (v, k) => {
    if (typeof v !== 'string' || [...v].length > 20) throw new Error(`design.${k}`)
    return v
  },
}
const KEYS = Object.keys(PARSERS) as (keyof CarouselDesign)[]

/** Valida o visual: chave desconhecida sai; valor inválido lança `Error('design.<chave>')`. */
export function parseDesign(v: unknown): Partial<CarouselDesign> {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  const out: Record<string, unknown> = {}
  for (const k of KEYS) {
    if (o[k] === undefined) continue
    out[k] = PARSERS[k](o[k], k)
  }
  return out as Partial<CarouselDesign>
}

/** Camadas sobre o padrão; a última vence. */
export function mergeDesign(...layers: (Partial<CarouselDesign> | null | undefined)[]): CarouselDesign {
  const out: Record<string, unknown> = { ...DEFAULT_DESIGN }
  for (const l of layers) {
    if (!l) continue
    for (const k of KEYS) if (l[k] !== undefined) out[k] = l[k]
  }
  return out as CarouselDesign
}

/** Só as chaves de `next` que diferem de `base`. */
export function diffDesign(base: CarouselDesign, next: CarouselDesign): Partial<CarouselDesign> {
  const out: Record<string, unknown> = {}
  for (const k of KEYS) if (base[k] !== next[k]) out[k] = next[k]
  return out as Partial<CarouselDesign>
}

export type DeckInput = {
  design: CarouselDesign
  brand?: Brand
  slides: SlideInput[]
  cta: string | null
  /** `photo_id` → src. */
  photos?: Record<string, string>
  /** Só o editor: campo vazio vira nó clicável (ver `layoutSlide`). Nunca no worker nem na exportação. */
  placeholders?: boolean
}

/** FNV-1a 64 do visual e do conteúdo (sem marca, fotos nem `id` dos slides). */
export function deckHash(input: Omit<DeckInput, 'brand' | 'photos'>): string {
  return fnv64(
    canonical({
      design: input.design,
      slides: input.slides.map((s) => ({ title: s.title, body: s.body, photo_id: s.photo_id ?? null })),
      cta: input.cta ?? null,
    }),
  )
}

/** As imagens do card estão desatualizadas? Sem visual gravado no render, sempre. */
export function deckStale(a: {
  contentHash: string
  renderDesign: unknown | null
  current: Omit<DeckInput, 'brand' | 'photos'>
}): boolean {
  return a.renderDesign == null || deckHash(a.current) !== a.contentHash
}

const words = (s: string): number => {
  const t = s.replaceAll('**', ' ').trim()
  return t ? t.split(/\s+/).length : 0
}

/** Avisos do método (não bloqueiam): capa curta, corpo enxuto, até 8 slides e contraste. */
export function methodWarnings(design: CarouselDesign, slides: SlideInput[]): SlideWarning[] {
  const out: SlideWarning[] = []
  const last = slides.length - 1
  slides.forEach((s, i) => {
    const n = i + 1
    if (i === 0 && words(s.title) > 10) out.push({ slide: n, code: 'cover_over_10_words' })
    if (i > 0 && i < last && words(s.body) > 15) out.push({ slide: n, code: 'body_over_15_words' })
    if (n === 9) out.push({ slide: n, code: 'over_8_slides' })
    const ratio = s.photo_id ? contrastRatio(design.photo_text, '#000000') : contrastRatio(design.text, design.background)
    if (ratio < 4.5) out.push({ slide: n, code: 'low_contrast' })
  })
  return out
}

/** O que cabe no degrau 0 da escada (caracteres), derivado dos tamanhos. */
export function fitHints(design: CarouselDesign): { title: number; body: number } {
  return { title: Math.round((60 * 64) / design.title_size), body: Math.round((400 * 48) / design.body_size) }
}

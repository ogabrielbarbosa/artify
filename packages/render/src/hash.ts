/**
 * Parte pura do `@repo/render` (subpath `@repo/render/hash`): tipos, listas
 * fechadas do visual e o `renderHash`. Sem import nenhum, para o `core` e o web
 * usarem sem puxar sharp/satori. Só importa `design.ts` (reexportado aqui).
 */
export * from './design.js'

export type CarouselTemplate = 'classico' | 'tweet'
export const TEMPLATES: readonly CarouselTemplate[] = ['classico', 'tweet']

export type Background = 'branco' | 'creme' | 'grafite' | 'preto'
export type Accent = 'azul' | 'verde' | 'laranja' | 'rosa' | 'roxo' | 'vermelho' | 'amarelo' | 'turquesa'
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
/** Fontes que o fluxo antigo de templates aceita (o banco ainda restringe a estas três). */
export const LEGACY_FONTS = ['inter', 'montserrat', 'lora'] as const
export type LegacyFontKey = (typeof LEGACY_FONTS)[number]
export type CarouselStyle = { background: Background; accent: Accent; font: LegacyFontKey }
export const DEFAULT_STYLE: CarouselStyle = { background: 'branco', accent: 'azul', font: 'inter' }
export const DEFAULT_TEMPLATE: CarouselTemplate = 'classico'

/** `avatarUrl`: a foto por URL (o web); o worker passa `avatarPng`, que vence. */
export type Brand = { displayName: string; handle: string; avatarPng: Uint8Array | null; avatarUrl?: string; isVerified: boolean }
/** `id` é do editor (H): não desenha nem entra no hash. */
export type SlideInput = { id?: string; title: string; body: string; photo_id?: string | null }

/** H — opções fechadas do template (chave ausente = padrão). */
export type TemplateOptions = {
  /** Cabeçalho com foto, nome e @ (padrão true). */
  show_brand?: boolean
  /** "3/8" na base (padrão true). */
  show_counter?: boolean
  /** Texto da capa, até 20 caracteres (padrão "Arrasta →"; "" esconde). */
  cover_hint?: string
  /** "02" no topo dos slides do meio, só no Clássico (padrão 'numero'). */
  number_style?: 'numero' | 'nenhum'
}
export const DEFAULT_OPTIONS: Required<TemplateOptions> = {
  show_brand: true,
  show_counter: true,
  cover_hint: 'Arrasta →',
  number_style: 'numero',
}
/** O template já resolvido (sistema ou da company): a família de layout, o visual e as opções. */
export type ResolvedTemplate = { base: CarouselTemplate; style: CarouselStyle; options: TemplateOptions }

export type RenderInput = {
  template: ResolvedTemplate
  brand: Brand
  slides: SlideInput[]
  cta: string | null
}

/** Templates do sistema (`carousel_template` com `company_id` nulo). */
export const SYSTEM_TEMPLATE_IDS: Record<CarouselTemplate, string> = {
  classico: '00000000-0000-4000-8000-000000000001',
  tweet: '00000000-0000-4000-8000-000000000002',
}

/** Quanto cabe sem corte (caracteres), por base: o que o Claude lê no `get_carousel_kit`. */
export const FIT_HINTS: Record<CarouselTemplate, { title: number; body: number }> = {
  classico: { title: 60, body: 280 },
  tweet: { title: 60, body: 400 },
}

/** Valida as opções do template; chave desconhecida sai; tipo errado lança `Error('options.<chave>')`. */
export function parseTemplateOptions(v: unknown): TemplateOptions {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  const out: TemplateOptions = {}
  for (const k of ['show_brand', 'show_counter'] as const) {
    if (o[k] === undefined) continue
    if (typeof o[k] !== 'boolean') throw new Error(`options.${k}`)
    out[k] = o[k] as boolean
  }
  if (o.cover_hint !== undefined) {
    if (typeof o.cover_hint !== 'string' || [...o.cover_hint].length > 20) throw new Error('options.cover_hint')
    out.cover_hint = o.cover_hint
  }
  if (o.number_style !== undefined) {
    if (o.number_style !== 'numero' && o.number_style !== 'nenhum') throw new Error('options.number_style')
    out.number_style = o.number_style
  }
  return out
}

/** Opções com os padrões preenchidos. */
export const optionsOf = (o: TemplateOptions): Required<TemplateOptions> => ({ ...DEFAULT_OPTIONS, ...o })

/** Só as opções fora do padrão (o que entra no hash). */
function changedOptions(o: TemplateOptions): TemplateOptions | undefined {
  const full = optionsOf(o)
  const diff = Object.fromEntries(
    (Object.keys(DEFAULT_OPTIONS) as (keyof TemplateOptions)[]).filter((k) => full[k] !== DEFAULT_OPTIONS[k]).map((k) => [k, full[k]]),
  )
  return Object.keys(diff).length ? diff : undefined
}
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
  'poppins': { label: 'Poppins', family: 'Poppins', file400: 'poppins-400.woff', file700: 'poppins-700.woff' },
  'dm-sans': { label: 'DM Sans', family: 'DM Sans', file400: 'dm-sans-400.woff', file700: 'dm-sans-700.woff' },
  'space-grotesk': { label: 'Space Grotesk', family: 'Space Grotesk', file400: 'space-grotesk-400.woff', file700: 'space-grotesk-700.woff' },
  'playfair-display': { label: 'Playfair Display', family: 'Playfair Display', file400: 'playfair-display-400.woff', file700: 'playfair-display-700.woff' },
  'merriweather': { label: 'Merriweather', family: 'Merriweather', file400: 'merriweather-400.woff', file700: 'merriweather-700.woff' },
  'archivo': { label: 'Archivo', family: 'Archivo', file400: 'archivo-400.woff', file700: 'archivo-700.woff' },
  'ibm-plex-sans': { label: 'IBM Plex Sans', family: 'IBM Plex Sans', file400: 'ibm-plex-sans-400.woff', file700: 'ibm-plex-sans-700.woff' },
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

/**
 * FNV-1a 64 do conteúdo e do visual (sem a marca): o web compara com o
 * `carousel_render.content_hash` para dizer se as imagens estão desatualizadas.
 */
export function renderHash(input: Omit<RenderInput, 'brand'>): string {
  const { base, style, options } = input.template
  // `options` só quando fora do padrão: render feito antes das opções mantém o hash.
  const data = canonical({
    template: base,
    style: { background: style.background, accent: style.accent, font: style.font },
    options: changedOptions(options),
    slides: input.slides.map((s) => ({ title: s.title, body: s.body })),
    cta: input.cta ?? null,
  })
  return fnv64(data)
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

/**
 * H — as imagens do card estão desatualizadas?
 * - Render com `template_id`: desatualizado se o card usa outro template; senão compara com aquele
 *   template como está agora (editar o template desatualiza).
 * - Render legado (sem `template_id`, do E2 ou de template apagado): compara com o visual gravado no
 *   render (`template` + `style`, com `style.options`), a não ser que o card tenha ganhado um template
 *   escolhido depois; aí compara com o do card. E fica desatualizado se o template que o card usa (o
 *   padrão) foi editado ou virou padrão depois do render (`updated_at` além do `created_at` dele e do
 *   render). O "Meu visual" criado pela migration e nunca editado não desatualiza nada.
 */
export function renderStale(a: {
  contentHash: string
  renderTemplateId: string | null
  /** `carousel_render.template` e `.style` (o `style` pode trazer `options`). */
  renderStored: { base: CarouselTemplate; style: Partial<CarouselStyle> & { options?: unknown } }
  /** Template do card já resolvido (o dele → padrão → Clássico). */
  cardTemplateId: string
  /** O card tem `carousel_template_id` (não está no padrão). */
  cardTemplateExplicit: boolean
  cardLook: ResolvedTemplate
  slides: SlideInput[]
  cta: string | null
  /** Quando o render foi feito e quando o template do card nasceu e mudou (ISO); sem eles, só o visual conta. */
  renderCreatedAt?: string
  cardTemplateCreatedAt?: string
  cardTemplateUpdatedAt?: string
}): boolean {
  const same = (t: ResolvedTemplate) => renderHash({ template: t, slides: a.slides, cta: a.cta }) === a.contentHash
  if (a.renderTemplateId) return a.renderTemplateId !== a.cardTemplateId || !same(a.cardLook)
  if (a.cardTemplateExplicit) return !same(a.cardLook)
  if (a.renderCreatedAt && a.cardTemplateCreatedAt && a.cardTemplateUpdatedAt) {
    const changed = Date.parse(a.cardTemplateUpdatedAt)
    if (changed > Date.parse(a.cardTemplateCreatedAt) && changed > Date.parse(a.renderCreatedAt)) return true
  }
  const s = a.renderStored.style
  let options: TemplateOptions = {}
  try {
    options = parseTemplateOptions(s.options)
  } catch {
    options = {}
  }
  const style: CarouselStyle = {
    background: s.background ?? DEFAULT_STYLE.background,
    accent: s.accent ?? DEFAULT_STYLE.accent,
    font: s.font ?? DEFAULT_STYLE.font,
  }
  return !same({ base: a.renderStored.base, style, options })
}

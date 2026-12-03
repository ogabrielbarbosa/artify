/**
 * Documento do Canva (carrossel com elementos soltos): tipos, validação, operações atômicas,
 * hash, proporções e estimativa de texto. Puro e sem dependências: o core importa pelo pacote e o
 * app de desktop importa este arquivo direto (alias do Vite).
 */
import { canonical, FONTS, fnv64, type FontKey } from './hash.js'

export type Ratio = '1:1' | '4:5' | '3:4' | '9:16'
export const RATIOS: readonly Ratio[] = ['1:1', '4:5', '3:4', '9:16']
export const PAGE_WIDTH = 1080
export const RATIO_HEIGHT: Record<Ratio, number> = { '1:1': 1080, '4:5': 1350, '3:4': 1440, '9:16': 1920 }
export type CanvasPlatform = 'instagram' | 'linkedin'
/** A API do Instagram só aceita carrossel entre 4:5 e 1,91:1. */
export const ratiosFor = (platform: CanvasPlatform): Ratio[] => (platform === 'instagram' ? ['1:1', '4:5'] : [...RATIOS])

export const LIMITS = { pages: 20, elements: 40, text: 2000, docBytes: 256 * 1024 } as const

export type ThemeColor = '$background' | '$text' | '$muted' | '$accent'
/** `#RRGGBB` ou uma cor do tema. */
export type Color = string
export type CanvasTheme = { background: string; text: string; muted: string; accent: string; title_font: FontKey; body_font: FontKey }
export type Role = 'title' | 'body' | 'kicker' | 'cta' | 'counter'
export const ROLES: readonly Role[] = ['title', 'body', 'kicker', 'cta', 'counter']
/** Fonte fixa ou a do tema (`$title`/`$body`). */
export type FontRef = FontKey | '$title' | '$body'

type Base = { id: string; x: number; y: number; w: number; h: number; rotate: number; opacity: number }
export type TextEl = Base & {
  kind: 'text'
  role: Role | null
  /** `**trecho**` destaca com a cor `accent`; `{n}` e `{total}` viram o número da página e o total. */
  text: string
  font: FontRef
  size: number
  weight: 400 | 700
  color: Color
  align: 'left' | 'center' | 'right'
  valign: 'top' | 'center' | 'bottom'
  line_height: number
  /** `shrink`: a letra diminui até caber (até metade do tamanho). */
  fit: 'fixed' | 'shrink'
  uppercase: boolean
}
export const IMAGE_BRIEF_MAX = 300
export type ImageEl = Base & {
  kind: 'image'
  photo_id: string | null
  fit: 'cover' | 'contain'
  radius: number
  /** Pedir a imagem já com o fundo recortado. */
  cutout: boolean
  /** O que a imagem deve mostrar (para quem gera). */
  brief: string | null
  /** Nome do espaço no layout; a imagem acompanha o espaço ao trocar de layout. */
  slot: string | null
  required: boolean
  /** Id do pedido de imagem em andamento. */
  pending: string | null
}
export type ShapeEl = Base & { kind: 'shape'; shape: 'rect' | 'ellipse' | 'line'; fill: Color; radius: number }
/** Foto, nome, @ e selo da conta própria da rede do card. */
export type ProfileEl = Base & { kind: 'profile'; color: Color; muted: Color; verified: boolean; variant: 'full' | 'handle' }
export type CanvasElement = TextEl | ImageEl | ShapeEl | ProfileEl
export type PageBackground = { color: Color; photo_id: string | null; dim: number; slot: string | null; pending: string | null }
export type CanvasPage = { id: string; layout: string; background: PageBackground; elements: CanvasElement[] }
export type CanvasDoc = {
  v: 1
  rev: number
  ratio: Ratio
  style: string
  theme: CanvasTheme
  pages: CanvasPage[]
  caption: string | null
  cta: string | null
}
export type LayoutTemplate = { background: PageBackground; elements: CanvasElement[] }
/** Estilo: tema e layouts de página, em coordenadas de 4:5 (1080×1350). */
export type CanvasStyle = { id: string; name: string; ratio: Ratio; theme: CanvasTheme; layouts: Record<string, LayoutTemplate> }
export type Fill = Partial<Record<Role, string>>

export type CanvasOp =
  | { op: 'page.add'; after?: string | null; layout: string; fill?: Fill; background?: Partial<PageBackground> }
  | { op: 'page.remove'; id: string }
  /** A página inteira: substitui a de mesmo id (no lugar, ou em `to`) ou entra em `to` (padrão: no fim). */
  | { op: 'page.put'; page: CanvasPage; to?: number }
  | { op: 'page.move'; id: string; to: number }
  | { op: 'page.set'; id: string; background?: Partial<PageBackground>; layout?: string; fill?: Fill }
  | { op: 'el.add'; page: string; el: Partial<CanvasElement> & { kind: CanvasElement['kind'] }; to?: number }
  | { op: 'el.set'; page: string; id: string; patch: Record<string, unknown> }
  | { op: 'el.remove'; page: string; id: string }
  | { op: 'el.order'; page: string; id: string; to: number }
  | { op: 'doc.set'; ratio?: Ratio; theme?: Partial<CanvasTheme>; caption?: string | null; cta?: string | null }
  | { op: 'style.apply'; style: string }

export class CanvasError extends Error {
  readonly code = 'invalid_canvas'
  constructor(readonly detail: string) {
    super(`invalid_canvas: ${detail}`)
  }
}
const fail = (detail: string): never => {
  throw new CanvasError(detail)
}

// --- validação ---

const HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/
const TOKENS = new Set(['$background', '$text', '$muted', '$accent'])
const PAGE_ID = /^p_[a-z0-9]{8}$/
const EL_ID = /^e_[a-z0-9]{8}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
function hexOf(v: unknown, k: string): string {
  if (typeof v !== 'string' || !HEX.test(v)) return fail(k)
  let h = v.slice(1)
  if (h.length === 3) h = [...h].map((c) => c + c).join('')
  return `#${h.toUpperCase()}`
}
const colorOf = (v: unknown, k: string): Color => (typeof v === 'string' && TOKENS.has(v) ? v : hexOf(v, k))
function numOf(v: unknown, k: string, min: number, max: number, def?: number): number {
  if (v === undefined && def !== undefined) return def
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) return fail(k)
  return Math.round(v * 100) / 100
}
function oneOf<T extends string | number>(v: unknown, k: string, opts: readonly T[], def?: T): T {
  if (v === undefined && def !== undefined) return def
  if (!opts.includes(v as T)) return fail(k)
  return v as T
}
const fontOf = (v: unknown, k: string): FontKey => (typeof v === 'string' && Object.hasOwn(FONTS, v) ? (v as FontKey) : fail(k))
const fontRefOf = (v: unknown, k: string): FontRef => (v === '$title' || v === '$body' ? v : fontOf(v, k))
const photoOf = (v: unknown, k: string): string | null => (v === null || v === undefined ? null : typeof v === 'string' && UUID.test(v) ? v : fail(k))
const SLOT = /^[a-z][a-z0-9_]{0,23}$/
const slotOf = (v: unknown, k: string): string | null => (v === null || v === undefined ? null : typeof v === 'string' && SLOT.test(v) ? v : fail(k))
const pendingOf = (v: unknown, k: string): string | null => (v === null || v === undefined ? null : typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : fail(k))
const boolOf = (v: unknown, k: string, def: boolean): boolean => (v === undefined ? def : typeof v === 'boolean' ? v : fail(k))

function parseTheme(v: unknown): CanvasTheme {
  if (!isObj(v)) return fail('theme')
  return {
    background: hexOf(v.background, 'theme.background'),
    text: hexOf(v.text, 'theme.text'),
    muted: hexOf(v.muted, 'theme.muted'),
    accent: hexOf(v.accent, 'theme.accent'),
    title_font: fontOf(v.title_font, 'theme.title_font'),
    body_font: fontOf(v.body_font, 'theme.body_font'),
  }
}

function parseBackground(v: unknown, k: string): PageBackground {
  if (!isObj(v)) return fail(k)
  return { color: colorOf(v.color, `${k}.color`), photo_id: photoOf(v.photo_id, `${k}.photo_id`), dim: numOf(v.dim, `${k}.dim`, 0, 90, 0), slot: slotOf(v.slot, `${k}.slot`), pending: pendingOf(v.pending, `${k}.pending`) }
}

export function parseElement(v: unknown, k: string, height: number, idRule: RegExp = EL_ID): CanvasElement {
  if (!isObj(v)) return fail(k)
  if (typeof v.id !== 'string' || !idRule.test(v.id)) return fail(`${k}.id`)
  const base: Base = {
    id: v.id,
    x: numOf(v.x, `${k}.x`, -PAGE_WIDTH, PAGE_WIDTH * 2),
    y: numOf(v.y, `${k}.y`, -height, height * 2),
    w: numOf(v.w, `${k}.w`, 1, 4000),
    h: numOf(v.h, `${k}.h`, 1, 4000),
    rotate: numOf(v.rotate, `${k}.rotate`, -360, 360, 0),
    opacity: numOf(v.opacity, `${k}.opacity`, 0, 1, 1),
  }
  switch (v.kind) {
    case 'text': {
      if (typeof v.text !== 'string' || [...v.text].length > LIMITS.text) return fail(`${k}.text`)
      return {
        ...base,
        kind: 'text',
        role: v.role === null || v.role === undefined ? null : oneOf(v.role, `${k}.role`, ROLES),
        text: v.text,
        font: fontRefOf(v.font, `${k}.font`),
        size: numOf(v.size, `${k}.size`, 8, 400),
        weight: oneOf(v.weight, `${k}.weight`, [400, 700] as const, 400),
        color: colorOf(v.color, `${k}.color`),
        align: oneOf(v.align, `${k}.align`, ['left', 'center', 'right'] as const, 'left'),
        valign: oneOf(v.valign, `${k}.valign`, ['top', 'center', 'bottom'] as const, 'top'),
        line_height: numOf(v.line_height, `${k}.line_height`, 0.8, 3, 1.2),
        fit: oneOf(v.fit, `${k}.fit`, ['fixed', 'shrink'] as const, 'fixed'),
        uppercase: boolOf(v.uppercase, `${k}.uppercase`, false),
      }
    }
    case 'image':
      if (v.brief !== null && v.brief !== undefined && (typeof v.brief !== 'string' || [...v.brief].length > IMAGE_BRIEF_MAX)) return fail(`${k}.brief`)
      return {
        ...base,
        kind: 'image',
        photo_id: photoOf(v.photo_id, `${k}.photo_id`),
        fit: oneOf(v.fit, `${k}.fit`, ['cover', 'contain'] as const, 'cover'),
        radius: numOf(v.radius, `${k}.radius`, 0, 2000, 0),
        cutout: boolOf(v.cutout, `${k}.cutout`, false),
        brief: typeof v.brief === 'string' ? v.brief : null,
        slot: slotOf(v.slot, `${k}.slot`),
        required: boolOf(v.required, `${k}.required`, false),
        pending: pendingOf(v.pending, `${k}.pending`),
      }
    case 'shape':
      return { ...base, kind: 'shape', shape: oneOf(v.shape, `${k}.shape`, ['rect', 'ellipse', 'line'] as const), fill: colorOf(v.fill, `${k}.fill`), radius: numOf(v.radius, `${k}.radius`, 0, 2000, 0) }
    case 'profile':
      return { ...base, kind: 'profile', color: colorOf(v.color, `${k}.color`), muted: colorOf(v.muted ?? '$muted', `${k}.muted`), verified: boolOf(v.verified, `${k}.verified`, true), variant: oneOf(v.variant, `${k}.variant`, ['full', 'handle'] as const, 'full') }
    default:
      return fail(`${k}.kind`)
  }
}

/** Valida e normaliza o documento inteiro; lança `CanvasError` (`invalid_canvas`). */
export function parseCanvas(v: unknown): CanvasDoc {
  if (!isObj(v) || v.v !== 1) return fail('v')
  const ratio = oneOf(v.ratio, 'ratio', RATIOS)
  const height = RATIO_HEIGHT[ratio]
  if (typeof v.style !== 'string' || !v.style || v.style.length > 64) return fail('style')
  if (!Array.isArray(v.pages) || v.pages.length > LIMITS.pages) return fail('pages')
  const seen = new Set<string>()
  const pages = v.pages.map((p, i): CanvasPage => {
    const k = `pages[${i}]`
    if (!isObj(p) || typeof p.id !== 'string' || !PAGE_ID.test(p.id) || seen.has(p.id)) return fail(`${k}.id`)
    seen.add(p.id)
    if (typeof p.layout !== 'string' || !p.layout || p.layout.length > 40) return fail(`${k}.layout`)
    if (!Array.isArray(p.elements) || p.elements.length > LIMITS.elements) return fail(`${k}.elements`)
    const ids = new Set<string>()
    const elements = p.elements.map((e, j) => {
      const el = parseElement(e, `${k}.elements[${j}]`, height)
      if (ids.has(el.id)) fail(`${k}.elements[${j}].id`)
      ids.add(el.id)
      return el
    })
    return { id: p.id, layout: p.layout, background: parseBackground(p.background, `${k}.background`), elements }
  })
  const str = (x: unknown, k: string) => (x === null || x === undefined ? null : typeof x === 'string' && x.length <= 5000 ? x : fail(k))
  const doc: CanvasDoc = {
    v: 1,
    rev: numOf(v.rev, 'rev', 0, Number.MAX_SAFE_INTEGER, 0),
    ratio,
    style: v.style,
    theme: parseTheme(v.theme),
    pages,
    caption: str(v.caption, 'caption'),
    cta: str(v.cta, 'cta'),
  }
  if (new TextEncoder().encode(JSON.stringify(doc)).length > LIMITS.docBytes) fail('size')
  return doc
}

// --- ids, cores e texto ---

function rand8(): string {
  const a = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const bytes = new Uint8Array(8)
  globalThis.crypto.getRandomValues(bytes)
  return [...bytes].map((b) => a[b % a.length]).join('')
}
export const newPageId = () => `p_${rand8()}`
export const newElementId = () => `e_${rand8()}`

export function resolveColor(c: Color, theme: CanvasTheme): string {
  switch (c) {
    case '$background':
      return theme.background
    case '$text':
      return theme.text
    case '$muted':
      return theme.muted
    case '$accent':
      return theme.accent
    default:
      return c
  }
}
export const resolveFont = (f: FontRef, theme: CanvasTheme): FontKey => (f === '$title' ? theme.title_font : f === '$body' ? theme.body_font : f)
/** Texto pronto para desenhar: número da página e total. */
export const resolveText = (text: string, n: number, total: number) => text.replaceAll('{n}', String(n)).replaceAll('{total}', String(total))

// --- proporção ---

/** Reposiciona os elementos de uma página para outra altura, sem deixar nada sair dela. */
export function adaptToRatio(page: CanvasPage, from: Ratio, to: Ratio): CanvasPage {
  const H = RATIO_HEIGHT[from]
  const H2 = RATIO_HEIGHT[to]
  if (H === H2) return page
  const f = H2 / H
  const elements = page.elements.map((e) => {
    if (e.y <= 0 && e.y + e.h >= H) return { ...e, y: 0, h: H2 } // ocupa a altura toda
    let h = e.h
    let next = { ...e }
    // Página mais baixa: imagem e texto que encolhe (`shrink`) encolhem junto, para os vizinhos não se sobreporem.
    if (f < 1 && h <= H2 * 0.9 && (e.kind === 'image' || (e.kind === 'text' && e.fit === 'shrink'))) h = Math.round(h * f)
    else if (h > H2 * 0.9) {
      h = Math.round(h * f)
      if (next.kind === 'text') next = { ...next, size: Math.max(8, Math.round(next.size * Math.min(1, f) * 100) / 100) }
    }
    let y: number
    if (e.y + e.h >= H - 1) y = H2 - h - (H - (e.y + e.h)) // grudado embaixo
    else if (e.y <= 0) y = e.y
    else y = Math.round((e.y + e.h / 2) * f - h / 2)
    y = Math.max(0, Math.min(H2 - h, y))
    return { ...next, y, h }
  })
  return { ...page, elements }
}

// --- estilos e páginas ---

export function buildPage(style: CanvasStyle, layout: string, ratio: Ratio, fill: Fill = {}): CanvasPage {
  const tpl = style.layouts[layout] ?? fail(`layout ${layout}`)
  const elements = tpl.elements.map((e) => {
    const el = { ...e, id: newElementId() } as CanvasElement
    if (el.kind === 'text' && el.role && fill[el.role] !== undefined) el.text = fill[el.role]!
    return el
  })
  const page: CanvasPage = { id: newPageId(), layout, background: { ...tpl.background }, elements }
  return adaptToRatio(page, '4:5', ratio)
}

export function newCanvas(style: CanvasStyle, ratio: Ratio = style.ratio, pages?: { layout: string; fill?: Fill }[]): CanvasDoc {
  const list = pages ?? [{ layout: 'cover' }]
  return {
    v: 1,
    rev: 0,
    ratio,
    style: style.id,
    theme: { ...style.theme },
    pages: list.map((p) => buildPage(style, p.layout, ratio, p.fill)),
    caption: null,
    cta: null,
  }
}

/** Os textos de uma página, por papel (o primeiro de cada papel). */
export function fillOf(page: CanvasPage): Fill {
  const out: Fill = {}
  for (const e of page.elements) if (e.kind === 'text' && e.role && out[e.role] === undefined) out[e.role] = e.text
  return out
}

/**
 * Refaz a página com outro layout/estilo, levando os textos por papel e as imagens por espaço (`slot`):
 * a foto, o pedido em andamento (`pending`) e o `brief` acompanham o espaço mesmo quando ele passa de
 * elemento a fundo (ou o contrário). O fundo não recorta: o `cutout` só vai de elemento a elemento.
 * Foto de fundo sem espaço fica onde está.
 */
function rebuild(page: CanvasPage, style: CanvasStyle, layout: string, ratio: Ratio): CanvasPage {
  const name = style.layouts[layout] ? layout : style.layouts.content ? 'content' : Object.keys(style.layouts)[0]!
  const next = buildPage(style, name, ratio, fillOf(page))
  type Held = { photo_id: string | null; cutout: boolean; brief: string | null; pending: string | null; dim: number | null; from: 'element' | 'background' }
  const old = new Map<string, Held>()
  for (const e of page.elements) {
    if (e.kind === 'image' && e.slot && !old.has(e.slot)) old.set(e.slot, { photo_id: e.photo_id, cutout: e.cutout, brief: e.brief, pending: e.pending, dim: null, from: 'element' })
  }
  const ob = page.background
  if (ob.slot && !old.has(ob.slot)) old.set(ob.slot, { photo_id: ob.photo_id, cutout: false, brief: null, pending: ob.pending, dim: ob.dim, from: 'background' })
  const used = new Set<string>()
  const elements = next.elements.map((e) => {
    const o = e.kind === 'image' && e.slot ? old.get(e.slot) : undefined
    if (!o || e.kind !== 'image') return e
    used.add(e.slot!)
    return o.from === 'element'
      ? { ...e, photo_id: o.photo_id, cutout: o.cutout, brief: o.brief, pending: o.pending }
      : { ...e, photo_id: o.photo_id, pending: o.pending }
  })
  const nb = next.background
  const held = nb.slot ? old.get(nb.slot) : undefined
  let background: PageBackground
  if (held) {
    used.add(nb.slot!)
    background = { ...nb, photo_id: held.photo_id ?? nb.photo_id, pending: held.pending, dim: held.photo_id && held.dim !== null ? held.dim : nb.dim }
  } else {
    // O fundo antigo era um espaço que foi para um elemento: a foto foi junto e não fica também no fundo.
    const moved = !!ob.slot && used.has(ob.slot)
    const photo = moved ? nb.photo_id : (ob.photo_id ?? nb.photo_id)
    background = { ...nb, photo_id: photo, dim: !moved && ob.photo_id ? ob.dim : nb.dim, pending: null }
  }
  return { ...next, id: page.id, elements, background }
}

/** O espaço de imagem com esse nome: o elemento do layout, ou o fundo da página se ele for o espaço. */
export function findSlot(page: CanvasPage, slot: string): { target: 'element'; el: ImageEl } | { target: 'background' } | null {
  const el = page.elements.find((e): e is ImageEl => e.kind === 'image' && e.slot === slot)
  if (el) return { target: 'element', el }
  return page.background.slot === slot ? { target: 'background' } : null
}

// --- operações ---

export type StyleLookup = { get(id: string): CanvasStyle | undefined }
export type Touched = { pages: string[]; elements: string[] }
const IMMUTABLE = new Set(['id', 'kind'])

/**
 * Aplica as operações em ordem e devolve o doc novo (`rev + 1`), validado. Operação sobre página ou
 * elemento que não existe é ignorada (o outro escritor pode ter apagado). `el.set` mescla só as
 * chaves dadas (última escrita por campo).
 */
export function applyOps(doc: CanvasDoc, ops: CanvasOp[], styles: StyleLookup, platform: CanvasPlatform): { doc: CanvasDoc; touched: Touched } {
  const d: CanvasDoc = structuredClone(doc)
  const pages = new Set<string>()
  const els = new Set<string>()
  const pageOf = (id: string) => d.pages.find((p) => p.id === id)
  const styleOf = (id: string) => styles.get(id) ?? fail(`style ${id}`)
  const clampIndex = (to: number, len: number) => Math.max(0, Math.min(len, Math.trunc(Number.isFinite(to) ? to : len)))
  if (!Array.isArray(ops)) fail('ops')

  for (const [i, o] of ops.entries()) {
    if (!isObj(o)) fail(`ops[${i}]`)
    switch (o.op) {
      case 'page.add': {
        const p = buildPage(styleOf(d.style), o.layout, d.ratio, o.fill)
        if (o.background) p.background = { ...p.background, ...o.background }
        const at = o.after ? d.pages.findIndex((x) => x.id === o.after) + 1 : d.pages.length
        d.pages.splice(at <= 0 && o.after ? d.pages.length : at, 0, p)
        pages.add(p.id)
        break
      }
      case 'page.put': {
        if (!isObj(o.page) || typeof o.page.id !== 'string' || !PAGE_ID.test(o.page.id)) fail(`ops[${i}].page.id`)
        const p = structuredClone(o.page) as CanvasPage
        const at = d.pages.findIndex((x) => x.id === p.id)
        if (at >= 0) d.pages.splice(at, 1)
        const to = o.to === undefined ? (at >= 0 ? at : d.pages.length) : clampIndex(o.to, d.pages.length)
        d.pages.splice(to, 0, p)
        pages.add(p.id)
        break
      }
      case 'page.remove': {
        const at = d.pages.findIndex((x) => x.id === o.id)
        if (at >= 0) {
          d.pages.splice(at, 1)
          pages.add(o.id)
        }
        break
      }
      case 'page.move': {
        const at = d.pages.findIndex((x) => x.id === o.id)
        if (at < 0) break
        const [p] = d.pages.splice(at, 1)
        d.pages.splice(clampIndex(o.to, d.pages.length), 0, p!)
        pages.add(o.id)
        break
      }
      case 'page.set': {
        const at = d.pages.findIndex((x) => x.id === o.id)
        if (at < 0) break
        let p = d.pages[at]!
        if (o.layout && o.layout !== p.layout) p = rebuild(p, styleOf(d.style), o.layout, d.ratio)
        if (o.fill) {
          const left = { ...o.fill }
          p = {
            ...p,
            elements: p.elements.map((e) => {
              if (e.kind === 'text' && e.role && left[e.role] !== undefined) {
                const text = left[e.role]!
                delete left[e.role]
                return { ...e, text }
              }
              return e
            }),
          }
        }
        if (o.background) p = { ...p, background: { ...p.background, ...o.background } }
        d.pages[at] = p
        pages.add(o.id)
        break
      }
      case 'el.add': {
        if (!isObj(o.el)) fail(`ops[${i}].el`)
        const p = pageOf(o.page)
        if (!p) break
        const el = { ...o.el, id: typeof o.el.id === 'string' && EL_ID.test(o.el.id) && !p.elements.some((e) => e.id === o.el.id) ? o.el.id : newElementId() } as CanvasElement
        p.elements.splice(o.to === undefined ? p.elements.length : clampIndex(o.to, p.elements.length), 0, el)
        pages.add(p.id)
        els.add(el.id)
        break
      }
      case 'el.set': {
        const p = pageOf(o.page)
        const at = p ? p.elements.findIndex((e) => e.id === o.id) : -1
        if (!p || at < 0) break
        if (!isObj(o.patch)) fail(`ops[${i}].patch`)
        const patch = Object.fromEntries(Object.entries(o.patch).filter(([k]) => !IMMUTABLE.has(k)))
        p.elements[at] = { ...p.elements[at]!, ...patch } as CanvasElement
        pages.add(p.id)
        els.add(o.id)
        break
      }
      case 'el.remove': {
        const p = pageOf(o.page)
        const at = p ? p.elements.findIndex((e) => e.id === o.id) : -1
        if (!p || at < 0) break
        p.elements.splice(at, 1)
        pages.add(p.id)
        els.add(o.id)
        break
      }
      case 'el.order': {
        const p = pageOf(o.page)
        const at = p ? p.elements.findIndex((e) => e.id === o.id) : -1
        if (!p || at < 0) break
        const [el] = p.elements.splice(at, 1)
        p.elements.splice(clampIndex(o.to, p.elements.length), 0, el!)
        pages.add(p.id)
        els.add(o.id)
        break
      }
      case 'doc.set': {
        if (o.ratio !== undefined && o.ratio !== d.ratio) {
          const to = oneOf(o.ratio, 'ratio', RATIOS)
          d.pages = d.pages.map((p) => adaptToRatio(p, d.ratio, to))
          d.ratio = to
        }
        if (o.theme) d.theme = { ...d.theme, ...o.theme }
        if (o.caption !== undefined) d.caption = o.caption
        if (o.cta !== undefined) d.cta = o.cta
        break
      }
      case 'style.apply': {
        const s = styleOf(o.style)
        d.pages = d.pages.map((p) => rebuild(p, s, p.layout, d.ratio))
        d.theme = { ...s.theme }
        d.style = s.id
        for (const p of d.pages) pages.add(p.id)
        break
      }
      default:
        fail(`ops[${i}].op`)
    }
  }
  if (!ratiosFor(platform).includes(d.ratio)) fail(`ratio ${d.ratio} em ${platform}`)
  d.rev = doc.rev + 1
  return { doc: parseCanvas(d), touched: { pages: [...pages], elements: [...els] } }
}

// --- hash e medida ---

/** O que define as imagens: tudo menos `rev`, legenda e CTA da legenda. */
export const canvasHash = (doc: CanvasDoc): string => fnv64(canonical({ ...hashable(doc), rev: 0, caption: null, cta: null }))

/**
 * O doc como era antes dos espaços de imagem: sem `pending` (transitório) e sem os campos novos
 * quando valem o padrão, para que o hash de um doc antigo não mude.
 */
function hashable(doc: CanvasDoc): Record<string, unknown> {
  const drop = (o: Record<string, unknown>, defaults: Record<string, unknown>) => {
    const out = { ...o }
    delete out.pending
    for (const [k, d] of Object.entries(defaults)) if (out[k] === d) delete out[k]
    return out
  }
  return {
    ...doc,
    pages: doc.pages.map((p) => ({
      ...p,
      background: drop(p.background, { slot: null }),
      elements: p.elements.map((e) =>
        e.kind === 'image' ? drop(e, { cutout: false, brief: null, slot: null, required: false }) : e.kind === 'profile' ? drop(e, { variant: 'full' }) : e,
      ),
    })),
  }
}

const GLYPH = 0.55 // largura média de um caractere, em fração do tamanho da letra
const plain = (t: string) => t.replaceAll('**', '')
function linesFor(text: string, w: number, size: number): number {
  const perLine = Math.max(1, Math.floor(w / (GLYPH * size)))
  return plain(text)
    .split('\n')
    .reduce((n, para) => n + Math.max(1, Math.ceil([...para].length / perLine)), 0)
}
/** Texto que provavelmente não cabe na caixa (o app mede de verdade; esta é a estimativa do servidor). */
export function estimateOverflow(doc: CanvasDoc): { page: number; element: string; code: 'text_overflow' }[] {
  const out: { page: number; element: string; code: 'text_overflow' }[] = []
  doc.pages.forEach((p, i) => {
    for (const e of p.elements) {
      if (e.kind !== 'text' || !e.text) continue
      const size = e.fit === 'shrink' ? Math.max(16, e.size / 2) : e.size
      if (linesFor(e.text, e.w, size) * size * e.line_height > e.h + 1) out.push({ page: i + 1, element: e.id, code: 'text_overflow' })
    }
  })
  return out
}

/** Caracteres que cabem em cada papel de um layout, no tamanho do estilo. */
export function roleCapacity(style: CanvasStyle, layout: string, ratio: Ratio): Partial<Record<Role, number>> {
  const page = buildPage(style, layout, ratio)
  const out: Partial<Record<Role, number>> = {}
  for (const e of page.elements) {
    if (e.kind !== 'text' || !e.role || out[e.role] !== undefined) continue
    out[e.role] = Math.floor(e.w / (GLYPH * e.size)) * Math.max(1, Math.floor(e.h / (e.size * e.line_height)))
  }
  return out
}

import { methodWarnings, type Brand, type DeckInput, type SlideWarning, type SlideWarningCode } from './hash.js'
import { hasEmoji } from './emoji.js'
import { layoutSlide } from './format.js'
import type { El } from './templates/common.js'
import { normalizeText, stripUnsupported } from './text.js'

/** Só a medida usa a marca para nada: o cabeçalho tem altura fixa. */
const NO_BRAND: Brand = { displayName: '', handle: '', avatarPng: null, isVerified: false }

/**
 * Monta a árvore de cada slide do formato único (sem satori) e os avisos por slide
 * (1 = primeiro): corte (com `overflow_chars`), caracteres removidos e foto que faltou
 * (`photo_missing`, só quando `photos` veio). `only` = índices a montar; avisos de todos.
 */
export function layoutDeck(
  input: DeckInput,
  o: { emojiOk?: (g: string) => boolean; only?: number[] } = {},
): { els: El[]; warnings: SlideWarning[] } {
  const { design } = input
  const total = input.slides.length
  const els: El[] = []
  const warnings: SlideWarning[] = []
  const only = o.only ? new Set(o.only) : null
  const emojiOk = o.emojiOk ?? hasEmoji
  const cleanTitle = (s: string) => stripUnsupported(normalizeText(s), design.title_font, emojiOk)
  const cleanBody = (s: string) => stripUnsupported(normalizeText(s), design.body_font, emojiOk)
  const cta = input.cta ? cleanBody(input.cta) : null

  for (const [index, slide] of input.slides.entries()) {
    const title = cleanTitle(slide.title)
    const body = cleanBody(slide.body)
    const last = index === total - 1
    const photoSrc = slide.photo_id ? input.photos?.[slide.photo_id] : undefined
    const out = layoutSlide({
      design,
      brand: input.brand ?? NO_BRAND,
      title: title.text,
      body: body.text,
      cta: last && cta?.text ? cta.text : null,
      index,
      total,
      ...(photoSrc ? { photoSrc } : {}),
      ...(input.placeholders ? { placeholders: true } : {}),
    })
    const n = index + 1
    for (const code of out.warnings) {
      const overflow = out.overflowBy[code]
      warnings.push(overflow ? { slide: n, code, overflow_chars: overflow } : { slide: n, code })
    }
    const extra: SlideWarningCode[] = []
    if (title.removed || body.removed || (last && cta?.removed)) extra.push('unsupported_chars')
    if (slide.photo_id && input.photos && !photoSrc) extra.push('photo_missing')
    for (const code of extra) warnings.push({ slide: n, code })
    if (!only || only.has(index)) els[index] = out.el
  }
  return { els, warnings }
}

/** Avisos de corte (sem `unsupported_chars`) e do método, sem desenhar: o que o `core` devolve na hora. */
export function fitDeck(input: Omit<DeckInput, 'brand' | 'photos'>): SlideWarning[] {
  // Emoji conta como 1 em mesmo sem o SVG do Twemoji (o pacote do MCP na Vercel não leva o @twemoji/svg).
  const cut = layoutDeck(input, { emojiOk: () => true }).warnings.filter((w) => w.code !== 'unsupported_chars')
  return [...cut, ...methodWarnings(input.design, input.slides)].sort((a, b) => a.slide - b.slide)
}

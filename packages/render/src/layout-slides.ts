import { optionsOf, type Brand, type RenderInput, type SlideWarning } from './hash.js'
import { hasEmoji } from './emoji.js'
import { classicoSlide } from './templates/classico.js'
import type { El } from './templates/common.js'
import { tweetSlide } from './templates/tweet.js'
import { normalizeText, stripUnsupported } from './text.js'

/** Só a medida usa a marca para nada: o cabeçalho tem altura fixa. */
const NO_BRAND: Brand = { displayName: '', handle: '', avatarPng: null, isVerified: false }

/**
 * Monta a árvore de cada slide (sem satori) e os avisos por slide (1 = primeiro):
 * corte e caracteres removidos. É o miolo do desenho e da medida.
 */
export function layoutSlides(
  input: Omit<RenderInput, 'brand'> & { brand?: Brand },
  o: { emojiOk?: (g: string) => boolean } = {},
): { els: El[]; warnings: SlideWarning[] } {
  const total = input.slides.length
  const els: El[] = []
  const warnings: SlideWarning[] = []
  const { base, style } = input.template
  const options = optionsOf(input.template.options)
  const clean = (s: string) => stripUnsupported(normalizeText(s), style.font, o.emojiOk ?? hasEmoji)
  const cta = input.cta ? clean(input.cta) : null

  for (const [index, slide] of input.slides.entries()) {
    const title = clean(slide.title)
    const body = clean(slide.body)
    const last = index === total - 1
    const ctx = {
      index,
      total,
      title: title.text,
      body: body.text,
      cta: last && cta?.text ? cta.text : null,
      style,
      options,
      brand: input.brand ?? NO_BRAND,
    }
    const out = base === 'tweet' ? tweetSlide(ctx) : classicoSlide(ctx)
    const codes = new Set(out.warnings)
    if (title.removed || body.removed || (last && cta?.removed)) codes.add('unsupported_chars')
    for (const code of codes) warnings.push({ slide: index + 1, code })
    els.push(out.el)
  }
  return { els, warnings }
}

/** Avisos de corte (sem `unsupported_chars`), sem desenhar: o que o `core` devolve na hora da tool. */
export function fitSlides(input: Omit<RenderInput, 'brand'>): SlideWarning[] {
  // Emoji conta como 1 em mesmo sem o SVG do Twemoji (o pacote do MCP na Vercel não leva o @twemoji/svg).
  return layoutSlides(input, { emojiOk: () => true }).warnings.filter((w) => w.code !== 'unsupported_chars')
}

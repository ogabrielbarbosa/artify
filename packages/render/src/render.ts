import satori from 'satori'
import { FONTS, type RenderInput, type SlideWarning } from './hash.js'
import { emojiSvg, hasEmoji } from './emoji.js'
import { fontBuffer } from './fonts.js'
import { classicoSlide } from './templates/classico.js'
import { H, W } from './templates/common.js'
import { tweetSlide } from './templates/tweet.js'
import { normalizeText, stripUnsupported } from './text.js'

function fontsFor(input: RenderInput) {
  const f = input.style.font
  const list = [
    { name: FONTS[f].family, data: fontBuffer(f, 400), weight: 400 as const, style: 'normal' as const },
    { name: FONTS[f].family, data: fontBuffer(f, 700), weight: 700 as const, style: 'normal' as const },
  ]
  if (f !== 'inter') {
    list.push(
      { name: 'Inter', data: fontBuffer('inter', 400), weight: 400, style: 'normal' },
      { name: 'Inter', data: fontBuffer('inter', 700), weight: 700, style: 'normal' },
    )
  }
  return list
}

/**
 * SVG de cada slide (texto em curvas), no template e visual pedidos. Uma
 * chamada do satori por vez. Avisos por slide (1 = primeiro): corte e
 * caracteres removidos.
 */
export async function renderSlideSvgs(input: RenderInput): Promise<{ svgs: string[]; warnings: SlideWarning[] }> {
  const fonts = fontsFor(input)
  const total = input.slides.length
  const svgs: string[] = []
  const warnings: SlideWarning[] = []
  const clean = (s: string) => stripUnsupported(normalizeText(s), input.style.font, hasEmoji)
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
      style: input.style,
      brand: input.brand,
    }
    const out = input.template === 'tweet' ? tweetSlide(ctx) : classicoSlide(ctx)
    const codes = new Set(out.warnings)
    if (title.removed || body.removed || (last && cta?.removed)) codes.add('unsupported_chars')
    for (const code of codes) warnings.push({ slide: index + 1, code })
    svgs.push(
      await satori(out.el as never, {
        width: W,
        height: H,
        fonts,
        loadAdditionalAsset: async (code, segment) => (code === 'emoji' ? (emojiSvg(segment) ?? '') : []),
      }),
    )
  }
  return { svgs, warnings }
}

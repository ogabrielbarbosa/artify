import satori from 'satori'
import { FONTS, type RenderInput, type SlideWarning } from './hash.js'
import { emojiSvg } from './emoji.js'
import { fontBuffer } from './fonts.js'
import { layoutSlides } from './layout-slides.js'
import { H, W } from './templates/common.js'

function fontsFor(input: RenderInput) {
  const f = input.template.style.font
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
 * caracteres removidos. Fontes e emoji vêm de `sources` (Node ou navegador).
 */
export async function renderSlideSvgs(input: RenderInput): Promise<{ svgs: string[]; warnings: SlideWarning[] }> {
  const { svgs, warnings } = await renderSlideSvgsAt(
    input,
    input.slides.map((_, i) => i),
  )
  return { svgs: input.slides.map((_, i) => svgs[i]!), warnings }
}

/**
 * Só os slides pedidos (índice a partir de 0), cada um na posição real (capa,
 * contador, CTA no último): a prévia do editor redesenha só o que mudou. Os
 * avisos são de todos os slides (a medida é barata; o satori não).
 */
export async function renderSlideSvgsAt(
  input: RenderInput,
  indices: number[],
): Promise<{ svgs: Record<number, string>; warnings: SlideWarning[] }> {
  const fonts = fontsFor(input)
  const { els, warnings } = layoutSlides(input)
  const svgs: Record<number, string> = {}
  for (const i of indices) {
    const el = els[i]
    if (!el) continue
    svgs[i] = await satori(el as never, {
      width: W,
      height: H,
      fonts,
      loadAdditionalAsset: async (code, segment) => (code === 'emoji' ? (emojiSvg(segment) ?? '') : []),
    })
  }
  return { svgs, warnings }
}

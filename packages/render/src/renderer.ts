import satori from 'satori'
import { layoutDeck } from './deck.js'
import { FONTS, type CarouselDesign, type DeckInput, type FontKey, type SlideWarning } from './hash.js'
import { emojiSvg } from './emoji.js'
import { fontBuffer } from './fonts.js'
import { H, W } from './el.js'

/** As fontes pedidas mais a Inter de reserva, sem repetir família. */
function fontsOf(keys: FontKey[]) {
  return [...new Set<FontKey>([...keys, 'inter'])].flatMap((f) =>
    ([400, 700] as const).map((weight) => ({ name: FONTS[f].family, data: fontBuffer(f, weight), weight, style: 'normal' as const })),
  )
}

/** Título, texto e a Inter. */
const fontsForDesign = (d: CarouselDesign) => fontsOf([d.title_font, d.body_font])

const toSvg = (el: unknown, fonts: ReturnType<typeof fontsOf>) =>
  satori(el as never, {
    width: W,
    height: H,
    fonts,
    loadAdditionalAsset: async (code, segment) => (code === 'emoji' ? (emojiSvg(segment) ?? '') : []),
  })

/**
 * SVG de cada slide do formato único (texto em curvas), no visual pedido e com as fotos
 * de `photos`. Uma chamada do satori por vez. Avisos por slide (1 = primeiro). Fontes e
 * emoji vêm de `sources` (Node ou navegador).
 */
export async function renderDeckSvgs(input: DeckInput): Promise<{ svgs: string[]; warnings: SlideWarning[] }> {
  const { svgs, warnings } = await renderDeckSvgsAt(
    input,
    input.slides.map((_, i) => i),
  )
  return { svgs: input.slides.map((_, i) => svgs[i]!), warnings }
}

/** Só os slides pedidos (índice a partir de 0), na posição real; avisos de todos. */
export async function renderDeckSvgsAt(
  input: DeckInput,
  indices: number[],
): Promise<{ svgs: Record<number, string>; warnings: SlideWarning[] }> {
  const fonts = fontsForDesign(input.design)
  const { els, warnings } = layoutDeck(input, { only: indices })
  const svgs: Record<number, string> = {}
  for (const i of indices) {
    const el = els[i]
    if (!el) continue
    svgs[i] = await toSvg(el, fonts)
  }
  return { svgs, warnings }
}

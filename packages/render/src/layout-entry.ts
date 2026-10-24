import { layoutDeck } from './deck.js'
import { FONTS, type CarouselDesign, type DeckInput, type SlideWarning } from './hash.js'
import { setSources } from './sources.js'
import type { El } from './templates/common.js'

/** Arquivos de fonte do visual: título, texto e a Inter de reserva (400 e 700), sem repetir. */
export const designFontFiles = (d: CarouselDesign): string[] => [
  ...new Set([d.title_font, d.body_font, 'inter' as const].flatMap((k) => [FONTS[k].file400, FONTS[k].file700])),
]

/**
 * Entrada do navegador só para a medida (`@repo/render/layout`): quebra de linha,
 * escada de tamanhos e avisos do formato único, sem satori nem sharp. Emoji conta
 * 1em (o DOM desenha nativo; a exportação confere no satori).
 */
export function createLayoutEngine(o: { loadFont(file: string): Promise<ArrayBuffer> }) {
  const fonts = new Map<string, ArrayBuffer>()
  const mine = {
    font: (file: string) => {
      const b = fonts.get(file)
      if (!b) throw new Error(`render: fonte não baixada: ${file}`)
      return b
    },
    emoji: () => null,
  }
  setSources(mine)

  return {
    async prepare(design: CarouselDesign): Promise<void> {
      await Promise.all(
        designFontFiles(design)
          .filter((f) => !fonts.has(f))
          .map(async (f) => fonts.set(f, await o.loadFont(f))),
      )
    },
    layout(input: DeckInput, only?: number[]): { els: El[]; warnings: SlideWarning[] } {
      setSources(mine)
      return layoutDeck(input, { emojiOk: () => true, only })
    },
  }
}

export type { El }
export * from './hash.js'

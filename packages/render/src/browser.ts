import { layoutDeck } from './deck.js'
import { emojiNames } from './emoji.js'
import { FONTS, type DeckInput, type RenderInput } from './hash.js'
import { designFontFiles } from './layout-entry.js'
import { fitSlides } from './layout-slides.js'
import { renderDeckSvgsAt, renderSlideSvgs, renderSlideSvgsAt } from './renderer.js'
import { setSources } from './sources.js'
import { graphemes, isEmoji } from './text.js'

export type BrowserLoaders = {
  loadFont(file: string): Promise<ArrayBuffer>
  /** SVG do Twemoji pelo nome (codepoints em hex com `-`); inexistente → `null`. */
  loadEmoji(name: string): Promise<Uint8Array | null>
}

/**
 * Entrada do navegador (`@repo/render/browser`): o mesmo desenho do worker. Antes
 * de desenhar, `prepare` baixa as TTF do visual (mais a Inter de reserva) e os
 * emoji do texto; depois o desenho é síncrono como no Node.
 */
export type BrowserRenderer = ReturnType<typeof createBrowserRenderer>

export function createBrowserRenderer(o: BrowserLoaders) {
  const fonts = new Map<string, ArrayBuffer>()
  const emoji = new Map<string, Uint8Array | null>()
  const mine = {
    font: (file: string) => {
      const b = fonts.get(file)
      if (!b) throw new Error(`render: fonte não baixada: ${file}`)
      return b
    },
    emoji: (name: string) => emoji.get(name) ?? null,
  }
  setSources(mine)

  async function prepare(input: Omit<RenderInput, 'brand'>): Promise<void> {
    const files = [...new Set([input.template.style.font, 'inter' as const].flatMap((k) => [FONTS[k].file400, FONTS[k].file700]))]
    const texts = [...input.slides.flatMap((s) => [s.title, s.body]), input.cta ?? '']
    const names = [...new Set(texts.flatMap((t) => graphemes(t.normalize('NFC')).filter(isEmoji).flatMap(emojiNames)))]
    await Promise.all([
      ...files.filter((f) => !fonts.has(f)).map(async (f) => fonts.set(f, await o.loadFont(f))),
      ...names.filter((n) => !emoji.has(n)).map(async (n) => emoji.set(n, await o.loadEmoji(n))),
    ])
  }

  /** Fontes do visual e emoji dos textos do formato único. */
  async function prepareDeck(input: DeckInput): Promise<void> {
    const texts = [...input.slides.flatMap((s) => [s.title, s.body]), input.cta ?? '']
    const names = [...new Set(texts.flatMap((t) => graphemes(t.normalize('NFC')).filter(isEmoji).flatMap(emojiNames)))]
    await Promise.all([
      ...designFontFiles(input.design).filter((f) => !fonts.has(f)).map(async (f) => fonts.set(f, await o.loadFont(f))),
      ...names.filter((n) => !emoji.has(n)).map(async (n) => emoji.set(n, await o.loadEmoji(n))),
    ])
  }

  return {
    prepare,
    prepareDeck,
    layoutDeck: (input: DeckInput, only?: number[]) => (setSources(mine), layoutDeck(input, { only })),
    renderDeckSvgsAt: (input: DeckInput, indices: number[]) => (setSources(mine), renderDeckSvgsAt(input, indices)),
    renderSlideSvgs: (input: RenderInput) => (setSources(mine), renderSlideSvgs(input)),
    renderSlideSvgsAt: (input: RenderInput, indices: number[]) => (setSources(mine), renderSlideSvgsAt(input, indices)),
    fitSlides: (input: Omit<RenderInput, 'brand'>) => (setSources(mine), fitSlides(input)),
  }
}

export * from './hash.js'

import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createBrowserRenderer, type BrowserLoaders } from '../src/browser.js'
import { fitDeck } from '../src/fit.js'
import { DEFAULT_DESIGN, type CarouselDesign, type DeckInput } from '../src/hash.js'
import { nodeSources } from '../src/node-sources.js'
import { renderDeckSvgs, renderDeckSvgsAt } from '../src/render.js'
import { setSources } from '../src/sources.js'

const FONT_DIR = new URL('../fonts/', import.meta.url)
const EMOJI_DIR = dirname(createRequire(import.meta.url).resolve('@twemoji/svg/package.json'))
const SRC = new URL('../src/', import.meta.url)

const fetched: string[] = []
const loaders: BrowserLoaders = {
  loadFont: async (file) => {
    fetched.push(file)
    const b = readFileSync(new URL(file, FONT_DIR))
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
  },
  loadEmoji: async (name) => {
    const p = join(EMOJI_DIR, `${name}.svg`)
    return existsSync(p) ? new Uint8Array(readFileSync(p)) : null
  },
}
const browser = createBrowserRenderer(loaders)

const input = (o: Partial<Omit<DeckInput, 'design'>> & { design?: Partial<CarouselDesign> } = {}): DeckInput => ({
  brand: { displayName: 'Gabriel Barbosa', handle: 'ogabarbosa', avatarPng: null, isVerified: true },
  slides: [
    { title: 'Ação, não é opção 🚀', body: 'ç ã õ é ü — **destaque** aqui' },
    { title: 'Passo 1', body: '- um\n- dois 👍🏽' },
    { title: 'Fim', body: 'Comenta PAID' },
  ],
  cta: 'Comenta PAID que eu te mando 🇧🇷',
  ...o,
  design: { ...DEFAULT_DESIGN, title_font: 'lora', body_font: 'lora', ...o.design },
})

describe('createBrowserRenderer', () => {
  it('desenha o mesmo SVG que a entrada Node', async () => {
    const i = input()
    await browser.prepareDeck(i)
    const viaBrowser = await browser.renderDeckSvgsAt(i, [0, 1, 2])
    setSources(nodeSources)
    const viaNode = await renderDeckSvgs(i)
    expect([0, 1, 2].map((k) => viaBrowser.svgs[k])).toEqual(viaNode.svgs)
    expect(viaBrowser.warnings).toEqual(viaNode.warnings)
  })

  it('prepareDeck baixa só as fontes do visual e a Inter de reserva', async () => {
    fetched.length = 0
    await createBrowserRenderer(loaders).prepareDeck(input({ design: { title_font: 'montserrat', body_font: 'montserrat' } }))
    expect(new Set(fetched)).toEqual(new Set(['montserrat-400.ttf', 'montserrat-700.ttf', 'inter-400.ttf', 'inter-700.ttf']))
  })
})

describe('renderDeckSvgsAt', () => {
  it('desenha só os índices pedidos, igual ao render inteiro naquela posição', async () => {
    const i = input()
    setSources(nodeSources)
    const all = await renderDeckSvgs(i)
    const some = await renderDeckSvgsAt(i, [2])
    expect(Object.keys(some.svgs)).toEqual(['2'])
    expect(some.svgs[2]).toBe(all.svgs[2])
    expect(some.warnings).toEqual(all.warnings)
  })

  it('determinístico', async () => {
    setSources(nodeSources)
    const a = await renderDeckSvgs(input())
    const b = await renderDeckSvgs(input())
    expect(a.svgs[0]).toBe(b.svgs[0])
  })

  it('caracteres sem glifo saem do desenho com aviso unsupported_chars', async () => {
    setSources(nodeSources)
    const { warnings } = await renderDeckSvgs(input({ slides: [{ title: '', body: 'Só o texto 中文' }], cta: null }))
    expect(warnings).toEqual([{ slide: 1, code: 'unsupported_chars' }])
  })
})

describe('fitDeck', () => {
  const long = (body: string) => input({ slides: [{ title: 'Capa', body: 'x' }, { title: 'Longo', body }, { title: 'Fim', body: 'x' }], cta: null })
  const cuts = (w: { code: string }[]) => w.filter((x) => x.code.endsWith('_truncated'))

  it('dá os mesmos avisos de corte do render, sem desenhar', async () => {
    setSources(nodeSources)
    const i = long('palavra '.repeat(400).trim())
    const { warnings } = await renderDeckSvgs(i)
    expect(cuts(warnings).map((w) => w.code)).toEqual(['body_truncated'])
    expect(cuts(fitDeck(i))).toEqual(cuts(warnings))
  })

  it('sem o Twemoji (pacote da Vercel), emoji ainda mede 1 em e conta para o corte', () => {
    setSources({ font: nodeSources.font, emoji: () => null })
    try {
      expect(cuts(fitDeck(long('🦄'.repeat(900)))).map((w) => w.code)).toEqual(['body_truncated'])
    } finally {
      setSources(nodeSources)
    }
  })

  it('não devolve unsupported_chars', () => {
    expect(fitDeck(input({ slides: [{ title: '漢字', body: 'x' }], cta: null })).map((w) => w.code)).not.toContain('unsupported_chars')
  })
})

describe('código do navegador', () => {
  it('não usa node: nem Buffer', () => {
    const files = ['browser.ts', 'renderer.ts', 'deck.ts', 'format.ts', 'el.ts', 'layout-entry.ts', 'fonts.ts', 'emoji.ts', 'layout.ts', 'text.ts', 'sources.ts', 'base64.ts', 'hash.ts', 'design.ts']
    for (const f of files) {
      const src = readFileSync(new URL(f, SRC), 'utf8')
      expect(src, f).not.toMatch(/from 'node:|\bBuffer\b/)
    }
  })
})

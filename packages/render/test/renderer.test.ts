import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createBrowserRenderer, type BrowserLoaders } from '../src/browser.js'
import { fitSlides } from '../src/fit.js'
import type { CarouselStyle, CarouselTemplate, RenderInput } from '../src/hash.js'
import { nodeSources } from '../src/node-sources.js'
import { renderSlideSvgs, renderSlideSvgsAt } from '../src/render.js'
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

type In = Partial<Omit<RenderInput, 'template'>> & { base?: CarouselTemplate; style?: CarouselStyle }
const input = ({ base = 'classico', style = { background: 'creme', accent: 'roxo', font: 'lora' }, ...o }: In = {}): RenderInput => ({
  template: { base, style, options: {} },
  brand: { displayName: 'Gabriel Barbosa', handle: 'ogabarbosa', avatarPng: null, isVerified: true },
  slides: [
    { title: 'Ação, não é opção 🚀', body: 'ç ã õ é ü — **destaque** aqui' },
    { title: 'Passo 1', body: '- um\n- dois 👍🏽' },
    { title: 'Fim', body: 'Comenta PAID' },
  ],
  cta: 'Comenta PAID que eu te mando 🇧🇷',
  ...o,
})

describe('createBrowserRenderer', () => {
  it.each(['classico', 'tweet'] as const)('desenha o mesmo SVG que a entrada Node (%s)', async (template) => {
    const i = input({ base: template })
    await browser.prepare(i)
    const viaBrowser = await browser.renderSlideSvgs(i)
    setSources(nodeSources)
    const viaNode = await renderSlideSvgs(i)
    expect(viaBrowser.svgs).toEqual(viaNode.svgs)
    expect(viaBrowser.warnings).toEqual(viaNode.warnings)
  })

  it('prepare baixa só as fontes do visual e a Inter de reserva', async () => {
    fetched.length = 0
    await createBrowserRenderer(loaders).prepare(input({ style: { background: 'preto', accent: 'azul', font: 'montserrat' } }))
    expect(new Set(fetched)).toEqual(new Set(['montserrat-400.ttf', 'montserrat-700.ttf', 'inter-400.ttf', 'inter-700.ttf']))
  })
})

describe('renderSlideSvgsAt', () => {
  it('desenha só os índices pedidos, igual ao render inteiro naquela posição', async () => {
    const i = input()
    setSources(nodeSources)
    const all = await renderSlideSvgs(i)
    const some = await renderSlideSvgsAt(i, [2])
    expect(Object.keys(some.svgs)).toEqual(['2'])
    expect(some.svgs[2]).toBe(all.svgs[2])
    expect(some.warnings).toEqual(all.warnings)
    await browser.prepare(i)
    expect((await browser.renderSlideSvgsAt(i, [0])).svgs[0]).toBe(all.svgs[0])
  })
})

describe('fitSlides', () => {
  it('dá os mesmos avisos de corte do render, sem desenhar', async () => {
    const i = input({ slides: [{ title: 'Capa', body: 'x' }, { title: 'Longo', body: 'palavra '.repeat(150).trim() }], cta: null })
    const { warnings } = await renderSlideSvgs(i)
    expect(warnings).toEqual([{ slide: 2, code: 'body_truncated' }])
    expect(fitSlides(i)).toEqual([{ slide: 2, code: 'body_truncated' }])
  })

  it('sem o Twemoji (pacote da Vercel), emoji ainda mede 1 em e conta para o corte', () => {
    setSources({ font: nodeSources.font, emoji: () => null })
    try {
      const i = input({ slides: [{ title: 'Capa', body: 'x' }, { title: 'Meio', body: '🦄'.repeat(900) }], cta: null })
      expect(fitSlides(i)).toEqual([{ slide: 2, code: 'body_truncated' }])
    } finally {
      setSources(nodeSources)
    }
  })

  it('não devolve unsupported_chars', () => {
    expect(fitSlides(input({ slides: [{ title: '漢字', body: 'x' }], cta: null }))).toEqual([])
  })
})

describe('código do navegador', () => {
  it('não usa node: nem Buffer', () => {
    const files = ['browser.ts', 'renderer.ts', 'layout-slides.ts', 'fonts.ts', 'emoji.ts', 'layout.ts', 'text.ts', 'sources.ts', 'base64.ts', 'hash.ts']
    const templates = readdirSync(new URL('templates/', SRC)).map((f) => `templates/${f}`)
    for (const f of [...files, ...templates]) {
      const src = readFileSync(new URL(f, SRC), 'utf8')
      expect(src, f).not.toMatch(/from 'node:|\bBuffer\b/)
    }
  })
})

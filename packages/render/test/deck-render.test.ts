import { describe, expect, it } from 'vitest'
import { DEFAULT_DESIGN, type DeckInput } from '../src/hash.js'
import { renderDeckSvgs, renderDeckSvgsAt } from '../src/render.js'

// PNG 1×1 transparente.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

const input = (o: Partial<DeckInput> = {}): DeckInput => ({
  design: { ...DEFAULT_DESIGN, body_font: 'merriweather', title_font: 'poppins' },
  brand: { displayName: 'Gabriel Barbosa', handle: 'ogabarbosa', avatarPng: null, isVerified: true },
  slides: [
    { title: 'Ação, não é opção 🚀', body: 'ç ã õ é ü — **destaque** aqui' },
    { title: 'Passo 1', body: '- um\n- dois' },
    { title: 'Fim', body: 'Comenta' },
  ],
  cta: 'Comenta **PAID** que eu te mando',
  ...o,
})

describe('renderDeckSvgs', () => {
  it('desenha um SVG por slide com as fontes do visual', async () => {
    const { svgs, warnings } = await renderDeckSvgs(input())
    expect(svgs).toHaveLength(3)
    for (const s of svgs) expect(s.startsWith('<svg')).toBe(true)
    expect(warnings).toEqual([])
  })

  it('foto do slide entra como <image>', async () => {
    const i = input({ slides: [{ title: 'Capa', body: 'x', photo_id: 'p1' }], photos: { p1: PNG } })
    const { svgs } = await renderDeckSvgs(i)
    expect(svgs[0]).toContain('<image')
  })

  it('renderDeckSvgsAt desenha só os pedidos', async () => {
    const { svgs } = await renderDeckSvgsAt(input(), [2])
    expect(Object.keys(svgs)).toEqual(['2'])
  })
})

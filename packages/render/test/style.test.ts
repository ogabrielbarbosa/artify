import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ACCENTS, BACKGROUNDS, FONTS, renderHash } from '../src/hash.js'
import { contrastRatio } from '../src/style.js'

describe('listas fechadas', () => {
  it('têm os valores do spec', () => {
    expect(Object.keys(BACKGROUNDS)).toEqual(['branco', 'creme', 'grafite', 'preto'])
    expect(BACKGROUNDS.creme.hex).toBe('#F6F1E7')
    expect(BACKGROUNDS.grafite).toMatchObject({ hex: '#1F2328', text: '#F5F5F5', muted: '#A8A8A8', dark: true })
    expect(BACKGROUNDS.branco).toMatchObject({ text: '#111111', muted: '#5B5B5B', dark: false })
    expect(Object.keys(ACCENTS)).toEqual(['azul', 'verde', 'laranja', 'rosa', 'roxo', 'vermelho', 'amarelo', 'turquesa'])
    expect(ACCENTS.turquesa.hex).toBe('#0D9488')
    expect(Object.keys(FONTS)).toEqual(['inter', 'montserrat', 'lora'])
  })

  it('contraste AA do texto e do secundário sobre cada fundo', () => {
    for (const [name, bg] of Object.entries(BACKGROUNDS)) {
      expect(contrastRatio(bg.text, bg.hex), name).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(bg.muted, bg.hex), name).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('texto sobre o destaque é o de maior contraste', () => {
    for (const [name, a] of Object.entries(ACCENTS)) {
      const black = contrastRatio('#000000', a.hex)
      const white = contrastRatio('#FFFFFF', a.hex)
      expect(a.onAccent, name).toBe(black >= white ? '#000000' : '#FFFFFF')
      expect(Math.max(black, white), name).toBeGreaterThanOrEqual(3)
    }
  })
})

describe('renderHash', () => {
  const base = {
    template: 'classico' as const,
    style: { background: 'branco' as const, accent: 'azul' as const, font: 'inter' as const },
    slides: [{ title: 'Ação', body: 'Texto' }],
    cta: 'Comenta PAID',
  }
  it('estável, 16 hex, insensível à ordem das chaves e a NFC/NFD', () => {
    const h = renderHash(base)
    expect(h).toMatch(/^[0-9a-f]{16}$/)
    expect(renderHash({ cta: base.cta, slides: base.slides, style: { font: 'inter', accent: 'azul', background: 'branco' }, template: 'classico' })).toBe(h)
    expect(renderHash({ ...base, slides: [{ title: 'Ação'.normalize('NFD'), body: 'Texto' }] })).toBe(h)
  })
  it('muda com slide, cta, template e cada campo do visual', () => {
    const h = renderHash(base)
    expect(renderHash({ ...base, slides: [{ title: 'Ação!', body: 'Texto' }] })).not.toBe(h)
    expect(renderHash({ ...base, cta: null })).not.toBe(h)
    expect(renderHash({ ...base, template: 'tweet' })).not.toBe(h)
    expect(renderHash({ ...base, style: { ...base.style, background: 'preto' } })).not.toBe(h)
    expect(renderHash({ ...base, style: { ...base.style, accent: 'verde' } })).not.toBe(h)
    expect(renderHash({ ...base, style: { ...base.style, font: 'lora' } })).not.toBe(h)
  })
  it('src/hash.ts não importa nada (o web e o core usam)', () => {
    const src = readFileSync(new URL('../src/hash.ts', import.meta.url), 'utf8')
    expect(src).not.toMatch(/^\s*import\s/m)
  })
})

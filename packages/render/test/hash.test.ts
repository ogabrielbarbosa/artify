import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrastRatio, DEFAULT_DESIGN, deckHash, DESIGN_PRESETS, FONTS, renderContentProblem } from '../src/hash.js'

describe('fontes e cores', () => {
  it('11 fontes, as três antigas primeiro', () => {
    expect(Object.keys(FONTS).slice(0, 3)).toEqual(['inter', 'montserrat', 'lora'])
    expect(Object.keys(FONTS)).toHaveLength(11)
  })

  it('contraste WCAG: preto × branco é 21, mesma cor é 1, ordem não importa', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5)
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 5)
    expect(contrastRatio('#1D9BF0', '#1D9BF0')).toBe(1)
  })

  it('presets de cor têm texto e secundário legíveis (AA)', () => {
    for (const [name, p] of Object.entries(DESIGN_PRESETS)) {
      expect(contrastRatio(p.text, p.background), name).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p.muted, p.background), name).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('deckHash', () => {
  const base = { design: DEFAULT_DESIGN, slides: [{ title: 'Ação', body: 'Texto' }], cta: 'Comenta PAID' }
  it('estável, 16 hex, insensível à ordem das chaves e a NFC/NFD', () => {
    const h = deckHash(base)
    expect(h).toMatch(/^[0-9a-f]{16}$/)
    expect(deckHash({ cta: base.cta, slides: base.slides, design: { ...DEFAULT_DESIGN } })).toBe(h)
    expect(deckHash({ ...base, slides: [{ title: 'Ação'.normalize('NFD'), body: 'Texto' }] })).toBe(h)
  })
})

describe('renderContentProblem', () => {
  it('vazio, acima do máximo da rede e campos longos', () => {
    expect(renderContentProblem('instagram', [])).toMatch(/ao menos 1/)
    const many = Array.from({ length: 21 }, () => ({ title: 'a', body: 'b' }))
    expect(renderContentProblem('instagram', many)).toBe('slides: no máximo 20')
    expect(renderContentProblem('linkedin', many)).toBeNull()
    expect(renderContentProblem('instagram', [{ title: '', body: ' ' }])).toMatch(/vazios/)
    expect(renderContentProblem('instagram', [{ title: 'x'.repeat(201), body: '' }])).toMatch(/title/)
  })
})

describe('arquivo hash', () => {
  it('src/hash.ts e src/design.ts não importam pacote nenhum (o web e o core usam)', () => {
    for (const f of ['hash.ts', 'design.ts']) {
      const src = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
      expect(src, f).not.toMatch(/^\s*import\s[^'"]*from\s+'(?!\.\/)/m)
    }
    expect(readFileSync(new URL('../src/hash.ts', import.meta.url), 'utf8')).not.toMatch(/^\s*import\s/m)
  })
})

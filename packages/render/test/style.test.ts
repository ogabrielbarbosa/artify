import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  ACCENTS,
  BACKGROUNDS,
  DEFAULT_STYLE,
  FIT_HINTS,
  FONTS,
  parseTemplateOptions,
  renderStale,
  renderHash,
  SYSTEM_TEMPLATE_IDS,
  type TemplateOptions,
} from '../src/hash.js'
import { contrastRatio } from '../src/style.js'

describe('listas fechadas', () => {
  it('têm os valores do spec', () => {
    expect(Object.keys(BACKGROUNDS)).toEqual(['branco', 'creme', 'grafite', 'preto'])
    expect(BACKGROUNDS.creme.hex).toBe('#F6F1E7')
    expect(BACKGROUNDS.grafite).toMatchObject({ hex: '#1F2328', text: '#F5F5F5', muted: '#A8A8A8', dark: true })
    expect(BACKGROUNDS.branco).toMatchObject({ text: '#111111', muted: '#5B5B5B', dark: false })
    expect(Object.keys(ACCENTS)).toEqual(['azul', 'verde', 'laranja', 'rosa', 'roxo', 'vermelho', 'amarelo', 'turquesa'])
    expect(ACCENTS.turquesa.hex).toBe('#0D9488')
    expect(Object.keys(FONTS).slice(0, 3)).toEqual(['inter', 'montserrat', 'lora'])
    expect(Object.keys(FONTS)).toHaveLength(10)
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
  const style = { background: 'branco' as const, accent: 'azul' as const, font: 'inter' as const }
  const base = {
    template: { base: 'classico' as const, style, options: {} },
    slides: [{ title: 'Ação', body: 'Texto' }],
    cta: 'Comenta PAID',
  }
  it('estável, 16 hex, insensível à ordem das chaves e a NFC/NFD', () => {
    const h = renderHash(base)
    expect(h).toMatch(/^[0-9a-f]{16}$/)
    expect(
      renderHash({ cta: base.cta, slides: base.slides, template: { options: {}, style: { font: 'inter', accent: 'azul', background: 'branco' }, base: 'classico' } }),
    ).toBe(h)
    expect(renderHash({ ...base, slides: [{ title: 'Ação'.normalize('NFD'), body: 'Texto' }] })).toBe(h)
  })
  it('muda com slide, cta, base e cada campo do visual', () => {
    const h = renderHash(base)
    const t = (o: object) => ({ ...base, template: { ...base.template, ...o } })
    expect(renderHash({ ...base, slides: [{ title: 'Ação!', body: 'Texto' }] })).not.toBe(h)
    expect(renderHash({ ...base, cta: null })).not.toBe(h)
    expect(renderHash(t({ base: 'tweet' }))).not.toBe(h)
    expect(renderHash(t({ style: { ...style, background: 'preto' } }))).not.toBe(h)
    expect(renderHash(t({ style: { ...style, accent: 'verde' } }))).not.toBe(h)
    expect(renderHash(t({ style: { ...style, font: 'lora' } }))).not.toBe(h)
  })
  it('igual ao hash de antes das opções (render antigo não fica desatualizado)', () => {
    // Valores calculados com a versão do E2 (template + style soltos).
    expect(renderHash({ template: { base: 'classico', style: DEFAULT_STYLE, options: {} }, slides: [{ title: 'Capa', body: 'x' }], cta: null })).toBe('7f1d0205b43031c3')
    expect(
      renderHash({ template: { base: 'tweet', style: { background: 'preto', accent: 'rosa', font: 'lora' }, options: {} }, slides: [{ title: 'A', body: 'b' }], cta: 'Comenta' }),
    ).toBe('d86ed146d55284cb')
  })
  it('opção no padrão não muda o hash; fora do padrão muda; id do slide não entra', () => {
    const h = renderHash(base)
    const o = (options: TemplateOptions) => renderHash({ ...base, template: { ...base.template, options } })
    expect(o({ show_brand: true, show_counter: true, cover_hint: 'Arrasta →', number_style: 'numero' })).toBe(h)
    expect(o({ show_counter: false })).not.toBe(h)
    expect(o({ cover_hint: '' })).not.toBe(h)
    expect(renderHash({ ...base, slides: [{ id: 's_abc12345', title: 'Ação', body: 'Texto' }] })).toBe(h)
  })
})

describe('parseTemplateOptions', () => {
  it('descarta chave desconhecida e valida tipos', () => {
    expect(parseTemplateOptions({ foo: 1 })).toEqual({})
    expect(parseTemplateOptions({ show_brand: false, cover_hint: '' })).toEqual({ show_brand: false, cover_hint: '' })
    expect(() => parseTemplateOptions({ cover_hint: 'x'.repeat(21) })).toThrow('options.cover_hint')
    expect(() => parseTemplateOptions({ show_counter: 'sim' })).toThrow('options.show_counter')
    expect(() => parseTemplateOptions({ number_style: 'romano' })).toThrow('options.number_style')
    expect(parseTemplateOptions(null)).toEqual({})
  })
})

describe('constantes de H', () => {
  it('ids dos templates do sistema e limites que cabem', () => {
    expect(SYSTEM_TEMPLATE_IDS).toEqual({ classico: '00000000-0000-4000-8000-000000000001', tweet: '00000000-0000-4000-8000-000000000002' })
    expect(FIT_HINTS).toEqual({ classico: { title: 60, body: 280 }, tweet: { title: 60, body: 400 } })
  })
})

describe('arquivo hash', () => {
  it('src/hash.ts não importa nada (o web e o core usam)', () => {
    const src = readFileSync(new URL('../src/hash.ts', import.meta.url), 'utf8')
    expect(src).not.toMatch(/^\s*import\s/m)
  })
})

describe('renderStale (H)', () => {
  const style = { background: 'creme', accent: 'roxo', font: 'lora' } as const
  const slides = [{ title: 'Capa', body: 'x' }]
  const look = (o: object = {}) => ({ base: 'classico' as const, style, options: {}, ...o })
  const hashOf = (t: ReturnType<typeof look>) => renderHash({ template: t, slides, cta: null })
  const base = { slides, cta: null, cardTemplateId: 't-default', cardTemplateExplicit: false, cardLook: look({ style: { ...style, accent: 'verde' } }) }

  it('render legado (sem template_id) compara com o visual gravado nele', () => {
    const stored = { base: 'classico' as const, style: { ...style, options: {} } }
    expect(renderStale({ ...base, contentHash: hashOf(look()), renderTemplateId: null, renderStored: stored })).toBe(false)
    expect(renderStale({ ...base, contentHash: hashOf(look()), renderTemplateId: null, renderStored: stored, slides: [{ title: 'Outra', body: 'x' }] })).toBe(true)
  })

  it('render legado: template do card (padrão) editado ou trocado depois do render desatualiza; sem edição, não', () => {
    const stored = { base: 'classico' as const, style: { ...style } }
    const r = { ...base, contentHash: hashOf(look()), renderTemplateId: null, renderStored: stored, renderCreatedAt: '2026-10-20T10:00:00Z' }
    // "Meu visual" criado pela migration depois do render e nunca editado: atualizadas.
    const migrated = { cardTemplateCreatedAt: '2026-10-25T00:00:00Z', cardTemplateUpdatedAt: '2026-10-25T00:00:00Z' }
    expect(renderStale({ ...r, ...migrated })).toBe(false)
    // Editado (ou virou padrão) depois do render: desatualizadas.
    expect(renderStale({ ...r, cardTemplateCreatedAt: '2026-10-25T00:00:00Z', cardTemplateUpdatedAt: '2026-10-26T00:00:00Z' })).toBe(true)
    // Editado antes do render: conta o gravado.
    expect(renderStale({ ...r, cardTemplateCreatedAt: '2026-10-01T00:00:00Z', cardTemplateUpdatedAt: '2026-10-19T00:00:00Z' })).toBe(false)
  })

  it('render legado e card com template escolhido depois: compara com o do card', () => {
    const stored = { base: 'classico' as const, style: { ...style } }
    expect(renderStale({ ...base, cardTemplateExplicit: true, contentHash: hashOf(look()), renderTemplateId: null, renderStored: stored })).toBe(true)
  })

  it('render com template_id: outro template no card é desatualizado; o mesmo compara com ele como está', () => {
    const r = { contentHash: hashOf(base.cardLook), renderTemplateId: 't-default', renderStored: { base: 'classico' as const, style } }
    expect(renderStale({ ...base, ...r })).toBe(false)
    expect(renderStale({ ...base, ...r, cardTemplateId: 't-outro' })).toBe(true)
    expect(renderStale({ ...base, ...r, cardLook: look({ options: { show_counter: false } }) })).toBe(true)
  })
})

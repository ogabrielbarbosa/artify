import { describe, expect, it } from 'vitest'
import { measureRuns } from '../src/fonts.js'
import { fitLadder, layoutText } from '../src/layout.js'
import { normalizeText, parseRuns, stripUnsupported } from '../src/text.js'

const lineText = (line: { text: string }[]) => line.map((r) => r.text).join('')

describe('texto', () => {
  it('normaliza NFC, espaços e linhas em branco', () => {
    expect(normalizeText('a   b\n\n\n\nc')).toBe('a b\n\nc')
    expect(normalizeText('ação')).toBe('ação')
    expect(normalizeText('  x  \n  y ')).toBe('x\ny')
  })

  it('**destaque** vira run em negrito e destaque; "- " vira "• "', () => {
    expect(parseRuns('um **dois** três')).toEqual([
      { text: 'um ', bold: false, accent: false },
      { text: 'dois', bold: true, accent: true },
      { text: ' três', bold: false, accent: false },
    ])
    expect(parseRuns('- item')).toEqual([{ text: '• item', bold: false, accent: false }])
    expect(parseRuns('sem **fechar')).toEqual([{ text: 'sem **fechar', bold: false, accent: false }])
  })

  it('acentos do português ficam nas 3 fontes; CJK sai', () => {
    for (const font of ['inter', 'montserrat', 'lora'] as const) {
      expect(stripUnsupported('Ação, não é opção: ç ã õ é ü', font)).toEqual({ text: 'Ação, não é opção: ç ã õ é ü', removed: false })
    }
    expect(stripUnsupported('中文 ok', 'inter')).toEqual({ text: ' ok', removed: true })
    expect(stripUnsupported('Bora 🚀 👍🏽', 'lora').removed).toBe(false)
  })
})

describe('layoutText', () => {
  const o = { font: 'inter' as const, size: 40, weight: 400 as const, width: 400 }

  it('quebra palavra a palavra sem passar da largura', () => {
    const lines = layoutText('Uma frase bem longa que não cabe numa linha só de quatrocentos pixels', o)
    expect(lines.length).toBeGreaterThanOrEqual(2)
    for (const l of lines) expect(measureRuns(l, 'inter', 40, 400)).toBeLessThanOrEqual(400)
    expect(lines.map(lineText).join(' ')).toBe('Uma frase bem longa que não cabe numa linha só de quatrocentos pixels')
  })

  it('\\n força quebra e linha em branco vira linha vazia', () => {
    const lines = layoutText('a\n\nb', o)
    expect(lines.map(lineText)).toEqual(['a', '', 'b'])
  })

  it('palavra maior que a largura quebra por caractere', () => {
    const url = 'https://exemplo.com/' + 'x'.repeat(100)
    const lines = layoutText(url, o)
    expect(lines.length).toBeGreaterThan(1)
    for (const l of lines) expect(measureRuns(l, 'inter', 40, 400)).toBeLessThanOrEqual(400)
    expect(lines.map(lineText).join('')).toBe(url)
  })

  it('destaque mede em negrito e preserva o estilo nas linhas', () => {
    const lines = layoutText('isso **muda tudo** hoje', { ...o, width: 2000 })
    expect(lines).toHaveLength(1)
    expect(lines[0]!.find((r) => r.bold)?.text).toBe('muda tudo')
  })
})

describe('fitLadder', () => {
  const steps = [
    [80, 44],
    [72, 40],
    [64, 36],
    [56, 32],
    [48, 30],
  ]
  const base = { font: 'inter' as const, steps, lineHeights: [1.05, 1.3], gap: 24, width: 888, height: 900, maxLines: [4, Infinity] }

  it('texto curto fica no maior degrau', () => {
    const r = fitLadder([{ text: 'Título curto', weight: 700 }, { text: 'Texto curto.', weight: 400 }], base)
    expect(r.sizes).toEqual([80, 44])
    expect(r.truncated).toEqual([false, false])
  })

  it('texto médio desce a escada', () => {
    const body = 'Uma explicação de tamanho médio que ocupa várias linhas. '.repeat(12)
    const r = fitLadder([{ text: 'Título do slide', weight: 700 }, { text: body, weight: 400 }], base)
    expect(r.sizes[0]).toBeLessThan(80)
    expect(r.truncated).toEqual([false, false])
  })

  it('no menor degrau corta o texto com … no limite de palavra', () => {
    const body = 'palavra '.repeat(400)
    const r = fitLadder([{ text: 'Título', weight: 700 }, { text: body, weight: 400 }], base)
    expect(r.sizes).toEqual([48, 30])
    expect(r.truncated[1]).toBe(true)
    const last = r.lines[1]!.at(-1)!.map((x) => x.text).join('')
    expect(last.endsWith('…')).toBe(true)
    expect(last).not.toMatch(/pala…$/)
    const total = r.lines[0]!.length * 48 * 1.05 + 24 + r.lines[1]!.length * 30 * 1.3
    expect(total).toBeLessThanOrEqual(900)
  })

  it('título com mais de 4 linhas no menor degrau corta em 4', () => {
    const title = 'Título muito comprido que vai ocupar muitas linhas mesmo no menor degrau da escada '.repeat(3)
    const r = fitLadder([{ text: title, weight: 700 }, { text: 'curto', weight: 400 }], base)
    expect(r.lines[0]).toHaveLength(4)
    expect(r.truncated[0]).toBe(true)
  })
})

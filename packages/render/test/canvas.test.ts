import { describe, expect, it } from 'vitest'
import {
  applyOps,
  canvasHash,
  estimateOverflow,
  newCanvas,
  parseCanvas,
  ratiosFor,
  RATIO_HEIGHT,
  roleCapacity,
  type CanvasDoc,
  type CanvasOp,
  type TextEl,
} from '../src/canvas.js'
import { SYSTEM_STYLES } from '../src/canvas-styles.js'

const twitter = SYSTEM_STYLES.find((s) => s.id === 'twitter')!
const styles = { get: (id: string) => SYSTEM_STYLES.find((s) => s.id === id) }
const base = (): CanvasDoc =>
  newCanvas(twitter, '4:5', [
    { layout: 'cover', fill: { title: 'Capa' } },
    { layout: 'content', fill: { title: 'Um', body: 'Texto' } },
  ])
const titleOf = (doc: CanvasDoc, page = 0) => doc.pages[page]!.elements.find((e) => e.kind === 'text' && e.role === 'title') as TextEl
const run = (doc: CanvasDoc, ops: CanvasOp[], platform: 'instagram' | 'linkedin' = 'instagram') => applyOps(doc, ops, styles, platform).doc

describe('parseCanvas', () => {
  it('aceita o doc novo', () => {
    expect(parseCanvas(base()).pages).toHaveLength(2)
  })
  it.each([
    ['proporção desconhecida', (d: any) => (d.ratio = '2:3')],
    ['21 páginas', (d: any) => (d.pages = Array.from({ length: 21 }, (_, i) => ({ ...d.pages[0], id: `p_${String(i).padStart(8, '0')}` })))],
    ['texto com 2 001 caracteres', (d: any) => (d.pages[0].elements.find((e: any) => e.kind === 'text').text = 'a'.repeat(2001))],
    ['fonte fora da lista', (d: any) => (d.pages[0].elements.find((e: any) => e.kind === 'text').font = 'comic')],
    ['cor por nome', (d: any) => (d.pages[0].background.color = 'red')],
    ['id de página inválido', (d: any) => (d.pages[0].id = 'x1')],
  ])('recusa %s', (_, mut) => {
    const d = structuredClone(base()) as any
    mut(d)
    expect(() => parseCanvas(d)).toThrow(/invalid_canvas/)
  })
})

describe('applyOps', () => {
  it('mescla por campo: posição de um, texto do outro', () => {
    const d0 = base()
    const t = titleOf(d0)
    const d1 = run(d0, [{ op: 'el.set', page: d0.pages[0]!.id, id: t.id, patch: { x: 10 } }])
    const d2 = run(d1, [{ op: 'el.set', page: d0.pages[0]!.id, id: t.id, patch: { text: 'B' } }])
    expect(titleOf(d2).x).toBe(10)
    expect(titleOf(d2).text).toBe('B')
    expect(d2.rev).toBe(d0.rev + 2)
  })

  it('mexer em página apagada não dá erro', () => {
    const d0 = base()
    const pid = d0.pages[1]!.id
    const t = titleOf(d0, 1)
    const d1 = run(d0, [{ op: 'page.remove', id: pid }])
    const d2 = run(d1, [{ op: 'el.set', page: pid, id: t.id, patch: { x: 5 } }])
    expect(d2.pages).toEqual(d1.pages)
    expect(d2.rev).toBe(d1.rev + 1)
  })

  it('trocar 4:5 → 1:1 mantém tudo dentro da página', () => {
    const d0 = base()
    const t = titleOf(d0)
    const d1 = run(d0, [{ op: 'el.set', page: d0.pages[0]!.id, id: t.id, patch: { y: 1200, h: 100 } }])
    const d2 = run(d1, [{ op: 'doc.set', ratio: '1:1' }])
    expect(d2.ratio).toBe('1:1')
    for (const p of d2.pages) for (const e of p.elements) expect(e.y + e.h).toBeLessThanOrEqual(RATIO_HEIGHT['1:1'])
  })

  it('9:16 no Instagram é recusado', () => {
    expect(() => run(base(), [{ op: 'doc.set', ratio: '9:16' }], 'instagram')).toThrow(/invalid_canvas/)
    expect(run(base(), [{ op: 'doc.set', ratio: '9:16' }], 'linkedin').ratio).toBe('9:16')
  })

  it('aplicar estilo mantém os textos por papel e troca o tema', () => {
    const bold = SYSTEM_STYLES.find((s) => s.id === 'bold')!
    const d1 = run(base(), [{ op: 'style.apply', style: 'bold' }])
    expect(titleOf(d1).text).toBe('Capa')
    expect(titleOf(d1, 1).text).toBe('Um')
    expect(d1.theme).toEqual(bold.theme)
    expect(d1.style).toBe('bold')
  })

  it('page.add cria página do layout com os textos', () => {
    const d1 = run(base(), [{ op: 'page.add', after: null, layout: 'end', fill: { cta: 'Comenta **IA**' } }])
    expect(d1.pages).toHaveLength(3)
    expect(d1.pages[2]!.layout).toBe('end')
    expect(d1.pages[2]!.elements.some((e) => e.kind === 'text' && e.role === 'cta' && e.text === 'Comenta **IA**')).toBe(true)
  })

  it('page.put insere a página inteira (desfazer apagar, duplicar) e substitui a de mesmo id', () => {
    const d0 = base()
    const removed = d0.pages[1]!
    const d1 = run(d0, [{ op: 'page.remove', id: removed.id }])
    const d2 = run(d1, [{ op: 'page.put', page: removed, to: 1 }])
    expect(d2.pages.map((p) => p.id)).toEqual(d0.pages.map((p) => p.id))
    expect(d2.pages[1]).toEqual(removed)
    const changed = { ...removed, background: { ...removed.background, color: '#FF0000' } }
    const d3 = run(d2, [{ op: 'page.put', page: changed }])
    expect(d3.pages).toHaveLength(2)
    expect(d3.pages[1]!.background.color).toBe('#FF0000')
    expect(() => run(d3, [{ op: 'page.put', page: { ...changed, id: 'ruim' } }])).toThrow(/invalid_canvas/)
  })

  it('touched lista páginas e elementos mexidos', () => {
    const d0 = base()
    const t = titleOf(d0)
    const r = applyOps(d0, [{ op: 'el.set', page: d0.pages[0]!.id, id: t.id, patch: { x: 1 } }], styles, 'instagram')
    expect(r.touched).toEqual({ pages: [d0.pages[0]!.id], elements: [t.id] })
  })
})

describe('hash, ajuste e estilos', () => {
  it('canvasHash ignora rev e legenda, muda com posição', () => {
    const d0 = base()
    expect(canvasHash({ ...d0, rev: 9, caption: 'x' })).toBe(canvasHash(d0))
    const t = titleOf(d0)
    expect(canvasHash(run(d0, [{ op: 'el.set', page: d0.pages[0]!.id, id: t.id, patch: { x: 3 } }]))).not.toBe(canvasHash(d0))
  })

  it('estimateOverflow acusa texto grande em caixa pequena', () => {
    const d0 = base()
    const t = titleOf(d0)
    const big = run(d0, [{ op: 'el.set', page: d0.pages[0]!.id, id: t.id, patch: { text: 'palavra '.repeat(75), w: 888, h: 200, size: 72, fit: 'fixed' } }])
    expect(estimateOverflow(big)).toContainEqual({ page: 1, element: t.id, code: 'text_overflow' })
    const small = run(d0, [{ op: 'el.set', page: d0.pages[0]!.id, id: t.id, patch: { text: 'Oi' } }])
    expect(estimateOverflow(small)).toEqual([])
  })

  it('proporções por rede', () => {
    expect(ratiosFor('instagram')).toEqual(['1:1', '4:5'])
    expect(ratiosFor('linkedin')).toEqual(['1:1', '4:5', '3:4', '9:16'])
  })

  it('roleCapacity dá caracteres para título e texto', () => {
    const cap = roleCapacity(twitter, 'content', '4:5')
    expect(cap.title).toBeGreaterThan(20)
    expect(cap.body).toBeGreaterThan(cap.title!)
  })

  it.each(SYSTEM_STYLES.flatMap((s) => (['1:1', '4:5', '3:4', '9:16'] as const).map((r) => [s.id, r] as const)))('estilo %s em %s gera doc válido', (id, r) => {
    const s = SYSTEM_STYLES.find((x) => x.id === id)!
    const d = parseCanvas(newCanvas(s, r, [{ layout: 'cover' }, { layout: 'content' }, { layout: 'end' }]))
    for (const p of d.pages) for (const e of p.elements) {
      expect(e.y + e.h).toBeLessThanOrEqual(RATIO_HEIGHT[r])
      expect(e.x + e.w).toBeLessThanOrEqual(1080)
    }
  })
})

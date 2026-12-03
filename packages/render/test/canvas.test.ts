import { describe, expect, it } from 'vitest'
import {
  applyOps,
  buildPage,
  canvasHash,
  CanvasError,
  findSlot,
  type CanvasStyle,
  type ImageEl,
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

describe('espaços de imagem', () => {
  const P = '11111111-1111-4111-8111-111111111111'
  const imgOf = (page: CanvasDoc['pages'][number], slot: string) => page.elements.find((e) => e.kind === 'image' && e.slot === slot) as ImageEl | undefined
  const withImg = (): { doc: CanvasDoc; styles: { get(id: string): CanvasStyle | undefined } } => {
    const mk = (x: number, y: number, w: number, h: number) =>
      ({ id: 'e_aaaaaaaa', kind: 'image', x, y, w, h, rotate: 0, opacity: 1, photo_id: null, fit: 'cover', radius: 0, cutout: false, brief: null, slot: 'hero', required: false, pending: null }) as ImageEl
    const bgd = { color: '$background', photo_id: null, dim: 0, slot: null, pending: null }
    const st = (id: string, layouts: CanvasStyle['layouts']): CanvasStyle => ({ ...twitter, id, layouts })
    const a = st('twitter', { l1: { background: bgd, elements: [mk(0, 0, 500, 500)] }, l2: { background: bgd, elements: [mk(100, 200, 300, 400)] }, l3: { background: bgd, elements: [] }, bgslot: { background: { ...bgd, slot: 'fundo' }, elements: [] } })
    const doc = newCanvas(a, '4:5', [{ layout: 'l1' }])
    return { doc, styles: { get: (id) => (id === 'twitter' ? a : undefined) } }
  }

  it('parseCanvas aceita doc antigo sem os campos novos', () => {
    const d = structuredClone(base()) as any
    d.pages[0].elements.push({ id: 'e_bbbbbbbb', kind: 'image', x: 0, y: 0, w: 10, h: 10, photo_id: null })
    d.pages[0].elements.push({ id: 'e_cccccccc', kind: 'profile', x: 0, y: 0, w: 10, h: 10, color: '$text' })
    delete d.pages[0].background.slot
    delete d.pages[0].background.pending
    const out = parseCanvas(d)
    const img = out.pages[0]!.elements.find((e) => e.id === 'e_bbbbbbbb') as any
    expect(img).toMatchObject({ cutout: false, brief: null, slot: null, required: false, pending: null })
    expect((out.pages[0]!.elements.find((e) => e.id === 'e_cccccccc') as any).variant).toBe('full')
    expect(out.pages[0]!.background).toMatchObject({ slot: null, pending: null })
  })
  it('parseCanvas recusa brief com mais de 300 caracteres', () => {
    const { doc } = withImg()
    const d = structuredClone(doc) as any
    d.pages[0].elements[0].brief = 'a'.repeat(301)
    try {
      parseCanvas(d)
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(CanvasError)
      expect((e as CanvasError).detail).toContain('brief')
    }
  })
  it('el.set muda cutout, brief e pending', () => {
    const { doc, styles: st } = withImg()
    const pg = doc.pages[0]!
    const out = applyOps(doc, [{ op: 'el.set', page: pg.id, id: pg.elements[0]!.id, patch: { cutout: true, brief: 'um gato', pending: 'req-1' } }], st, 'instagram').doc
    expect(out.pages[0]!.elements[0]).toMatchObject({ cutout: true, brief: 'um gato', pending: 'req-1' })
  })
  it('page.set background.pending', () => {
    const { doc, styles: st } = withImg()
    const out = applyOps(doc, [{ op: 'page.set', id: doc.pages[0]!.id, background: { pending: 'req-2' } }], st, 'instagram').doc
    expect(out.pages[0]!.background.pending).toBe('req-2')
  })
  it('page.set com layout novo leva a imagem pelo slot', () => {
    const { doc, styles: st } = withImg()
    const pg = doc.pages[0]!
    const set = applyOps(doc, [{ op: 'el.set', page: pg.id, id: pg.elements[0]!.id, patch: { photo_id: P, cutout: true, brief: 'x' } }], st, 'instagram').doc
    const out = applyOps(set, [{ op: 'page.set', id: pg.id, layout: 'l2' }], st, 'instagram').doc
    const hero = imgOf(out.pages[0]!, 'hero')!
    expect(hero).toMatchObject({ photo_id: P, cutout: true, brief: 'x', x: 100, y: 200, w: 300, h: 400 })
  })
  it('page.set com layout sem o slot descarta a imagem', () => {
    const { doc, styles: st } = withImg()
    const pg = doc.pages[0]!
    const set = applyOps(doc, [{ op: 'el.set', page: pg.id, id: pg.elements[0]!.id, patch: { photo_id: P } }], st, 'instagram').doc
    const out = applyOps(set, [{ op: 'page.set', id: pg.id, layout: 'l3' }], st, 'instagram').doc
    expect(imgOf(out.pages[0]!, 'hero')).toBeUndefined()
  })
  it('findSlot acha elemento, fundo e null', () => {
    const { doc } = withImg()
    const pg = doc.pages[0]!
    expect(findSlot(pg, 'hero')).toMatchObject({ target: 'element' })
    expect(findSlot(pg, 'nada')).toBeNull()
    expect(findSlot({ ...pg, background: { ...pg.background, slot: 'fundo' } }, 'fundo')).toEqual({ target: 'background' })
  })

  it('canvasHash de doc antigo é o mesmo de antes (literal do commit 4e47646)', () => {
    const old = {
      v: 1, rev: 3, ratio: '4:5', style: 'twitter',
      theme: { background: '#FFFFFF', text: '#111111', muted: '#5B5B5B', accent: '#1D9BF0', title_font: 'inter', body_font: 'inter' },
      pages: [{ id: 'p_aaaaaaaa', layout: 'cover', background: { color: '$background', photo_id: null, dim: 0 }, elements: [
        { id: 'e_aaaaaaaa', kind: 'image', x: 0, y: 0, w: 100, h: 100, rotate: 0, opacity: 1, photo_id: null, fit: 'cover', radius: 0 },
        { id: 'e_bbbbbbbb', kind: 'profile', x: 0, y: 0, w: 100, h: 100, rotate: 0, opacity: 1, color: '$text', muted: '$muted', verified: true },
      ] }],
      caption: null, cta: null,
    }
    expect(canvasHash(parseCanvas(old))).toBe('de112afca60b421e')
  })
  it('pending não muda o hash, cutout muda', () => {
    const { doc, styles: st } = withImg()
    const pg = doc.pages[0]!
    const id = pg.elements[0]!.id
    const h0 = canvasHash(doc)
    const pend = applyOps(doc, [{ op: 'el.set', page: pg.id, id, patch: { pending: 'r1' } }, { op: 'page.set', id: pg.id, background: { pending: 'r2' } }], st, 'instagram').doc
    expect(canvasHash(pend)).toBe(h0)
    const cut = applyOps(doc, [{ op: 'el.set', page: pg.id, id, patch: { cutout: true } }], st, 'instagram').doc
    expect(canvasHash(cut)).not.toBe(h0)
  })
  it('rebuild leva pending da imagem e do fundo pelo slot', () => {
    const { doc, styles: st } = withImg()
    const pg = doc.pages[0]!
    const a = applyOps(doc, [{ op: 'el.set', page: pg.id, id: pg.elements[0]!.id, patch: { pending: 'r1' } }], st, 'instagram').doc
    const b = applyOps(a, [{ op: 'page.set', id: pg.id, layout: 'l2' }], st, 'instagram').doc
    expect(imgOf(b.pages[0]!, 'hero')!.pending).toBe('r1')
    const c = applyOps(doc, [{ op: 'page.set', id: pg.id, layout: 'bgslot' }], st, 'instagram').doc
    const d = applyOps(c, [{ op: 'page.set', id: pg.id, background: { photo_id: P, pending: 'r3' } }], st, 'instagram').doc
    const e = applyOps(d, [{ op: 'style.apply', style: 'twitter' }], st, 'instagram').doc // refaz a página no mesmo layout
    expect(e.pages[0]!.background).toMatchObject({ photo_id: P, pending: 'r3', slot: 'fundo' })
    const f = applyOps(d, [{ op: 'page.set', id: pg.id, layout: 'l3' }], st, 'instagram').doc
    expect(f.pages[0]!.background.pending).toBeNull()
  })
})

describe('estilo Impacto', () => {
  const impacto = SYSTEM_STYLES.find((s) => s.id === 'impacto')!
  const els = (layout: string) => buildPage(impacto, layout, '4:5').elements
  const role = (layout: string, r: string) => els(layout).find((e) => e.kind === 'text' && e.role === r) as TextEl | undefined

  it('existe com nome Impacto', () => {
    expect(impacto).toMatchObject({ id: 'impacto', name: 'Impacto', ratio: '4:5' })
  })
  it.each((['cover', 'cover_lead', 'cover_photo', 'content', 'end'] as const).flatMap((l) => (['4:5', '1:1'] as const).map((r) => [l, r] as const)))(
    'Impacto: layout %s monta em %s',
    (layout, r) => {
      const p = buildPage(impacto, layout, r)
      for (const e of p.elements) {
        expect(e.x).toBeGreaterThanOrEqual(0)
        expect(e.y).toBeGreaterThanOrEqual(0)
        expect(e.x + e.w).toBeLessThanOrEqual(1080)
        expect(e.y + e.h).toBeLessThanOrEqual(RATIO_HEIGHT[r])
      }
    },
  )
  it('Impacto cover', () => {
    const e = els('cover')
    // O @ desenha o próprio fio até a borda direita: a caixa vai até a borda da página, sem linha solta.
    const h = e.find((x) => x.kind === 'profile')!
    expect(h).toMatchObject({ variant: 'handle' })
    expect(h.x + h.w).toBe(1080)
    expect(e.some((x) => x.kind === 'shape' && x.shape === 'line')).toBe(false)
    expect(role('cover', 'title')).toMatchObject({ size: 102, weight: 700 })
    expect(role('cover', 'kicker')).toMatchObject({ color: '$text', font: '$title' })
    expect(role('cover', 'kicker')!.size).toBeGreaterThanOrEqual(48)
    expect(role('cover', 'title')).toMatchObject({ align: 'center', uppercase: true, font: '$title' })
    expect(role('cover', 'kicker')).toMatchObject({ align: 'center' })
    expect(e.find((x) => x.kind === 'image' && x.slot === 'hero')).toMatchObject({ required: true, cutout: true })
  })
  it('Impacto cover_photo', () => {
    const p = buildPage(impacto, 'cover_photo', '4:5')
    expect(p.background.slot).toBe('hero')
    expect(p.background.color).toBe('$text') // fundo escuro: sem foto, o texto branco segue legível
    expect(p.background.dim).toBeGreaterThanOrEqual(35)
    expect(p.background.dim).toBeLessThanOrEqual(55)
    expect(role('cover_photo', 'title')?.color).toBe('#FFFFFF')
    expect(role('cover_photo', 'kicker')?.color).toBe('#FFFFFF')
    expect(p.elements.some((x) => x.kind === 'image' && x.required)).toBe(false)
    expect(findSlot(p, 'hero')).toEqual({ target: 'background' })
  })
  it('Impacto content', () => {
    expect(els('content').find((x) => x.kind === 'image' && x.slot === 'hero')).toMatchObject({ required: false })
  })
  it('Impacto end: kicker sem texto pronto (o assistente sempre preenche)', () => {
    expect(role('end', 'cta')).toBeDefined()
    expect(role('end', 'kicker')).toMatchObject({ text: '' })
  })
  it('Impacto cover_lead: a linha de apoio em cima do título, imagem recortada obrigatória', () => {
    const k = role('cover_lead', 'kicker')!
    const t = role('cover_lead', 'title')!
    expect(k.y + k.h).toBeLessThanOrEqual(t.y)
    expect(els('cover_lead').find((x) => x.kind === 'image' && x.slot === 'hero')).toMatchObject({ required: true, cutout: true })
  })
  it.each(['cover', 'cover_lead'])('Impacto %s em 1:1: título, linha de apoio e imagem não se sobrepõem', (layout) => {
    const p = buildPage(impacto, layout, '1:1')
    const box = (r: string) => p.elements.find((x) => x.kind === 'text' && x.role === r)!
    const t = box('title')
    const k = box('kicker')
    const img = p.elements.find((x) => x.kind === 'image')!
    const [a, b] = k.y < t.y ? [k, t] : [t, k]
    expect(a.y + a.h).toBeLessThanOrEqual(b.y)
    expect(img.y).toBeGreaterThanOrEqual(Math.max(t.y + t.h, k.y + k.h) - 1)
    expect(img.y + img.h).toBeLessThanOrEqual(1080)
  })
  it('cover ↔ cover_photo leva a foto e o pedido entre elemento e fundo; o fundo não recorta', () => {
    const st = { get: (id: string) => SYSTEM_STYLES.find((s) => s.id === id) }
    const doc = newCanvas(impacto, '4:5', [{ layout: 'cover' }])
    const pg = doc.pages[0]!
    const heroId = pg.elements.find((e) => e.kind === 'image' && e.slot === 'hero')!.id
    const P = '11111111-1111-4111-8111-111111111111'
    const a = applyOps(doc, [{ op: 'el.set', page: pg.id, id: heroId, patch: { photo_id: P, pending: 'r1', brief: 'o Coringa' } }], st, 'instagram').doc
    const b = applyOps(a, [{ op: 'page.set', id: pg.id, layout: 'cover_photo' }], st, 'instagram').doc
    expect(b.pages[0]!.background).toMatchObject({ slot: 'hero', photo_id: P, pending: 'r1', dim: 35 })
    expect(b.pages[0]!.elements.some((e) => e.kind === 'image')).toBe(false)
    const c = applyOps(b, [{ op: 'page.set', id: pg.id, layout: 'cover' }], st, 'instagram').doc
    const back = c.pages[0]!.elements.find((e): e is ImageEl => e.kind === 'image' && e.slot === 'hero')!
    expect(back).toMatchObject({ photo_id: P, pending: 'r1', cutout: true })
    expect(c.pages[0]!.background).toMatchObject({ photo_id: null, pending: null })
  })
  it('tema do Impacto', () => {
    expect(impacto.theme).toEqual({ background: '#FFFFFF', text: '#111111', muted: '#5B5B5B', accent: '#1D9BF0', title_font: 'archivo-expanded', body_font: 'inter' })
  })
})

// Canva em modo demonstração (ARTIFY_DEMO=1): tudo em memória, com o mesmo documento e as mesmas
// operações do servidor (o módulo `@repo/render/canvas` do monorepo, já compilado). Com
// ARTIFY_DEMO_LIVE=1, um "Claude" escreve um carrossel página a página para ver o ao vivo.
'use strict'

const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { nativeImage } = require('electron')

const MODULE = path.join(__dirname, '..', '..', '..', 'packages', 'render', 'dist', 'canvas-entry.js')
let mod = null
const canvas = async () => (mod ||= await import(pathToFileURL(MODULE).href))

function gradient(w, h, a, b) {
  const buf = Buffer.alloc(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = (x / w + y / h) / 2
      const i = (y * w + x) * 4
      buf[i] = Math.round(a[2] + (b[2] - a[2]) * t) // B
      buf[i + 1] = Math.round(a[1] + (b[1] - a[1]) * t) // G
      buf[i + 2] = Math.round(a[0] + (b[0] - a[0]) * t) // R
      buf[i + 3] = 255
    }
  }
  return `data:image/jpeg;base64,${nativeImage.createFromBitmap(buf, { width: w, height: h }).toJPEG(85).toString('base64')}`
}

const uuid = () => require('node:crypto').randomUUID()
const store = { cards: new Map(), styles: [], photos: [], activity: new Map() }
let seeded = false

async function seed() {
  if (seeded) return
  seeded = true
  const m = await canvas()
  const tw = m.SYSTEM_STYLES.find((s) => s.id === 'twitter')
  const ed = m.SYSTEM_STYLES.find((s) => s.id === 'editorial')
  store.photos = [
    { id: uuid(), width: 1080, height: 1350, mime: 'image/jpeg', cutout_of: null, url: gradient(270, 338, [255, 122, 69], [126, 34, 206]) },
    { id: uuid(), width: 1080, height: 1350, mime: 'image/jpeg', cutout_of: null, url: gradient(270, 338, [14, 165, 233], [16, 185, 129]) },
    { id: uuid(), width: 1080, height: 1350, mime: 'image/jpeg', cutout_of: null, url: gradient(270, 338, [24, 24, 27], [82, 82, 91]) },
  ]
  const add = (id, title, doc, extra = {}) =>
    store.cards.set(id, { id, title, platform: 'instagram', format: 'carousel', status: 'script', publish_status: 'none', updated_at: new Date().toISOString(), canvas: doc, canvas_export: null, ...extra })
  add(
    'c5',
    'Carrossel: 7 ferramentas de IA para criadores',
    m.newCanvas(tw, '4:5', [
      { layout: 'cover', fill: { title: '7 ferramentas de IA que eu uso **toda semana**' } },
      { layout: 'content', fill: { title: '1. Claude', body: 'Escreve meus roteiros e faz a **pesquisa** em minutos.' } },
      { layout: 'content', fill: { title: '2. HyperFrames', body: 'Edito vídeo **conversando**, sem abrir o Premiere.' } },
      { layout: 'content', fill: { title: '3. VoiceStudio', body: 'Narração com a **minha voz**, gerada no Mac.' } },
      { layout: 'end', fill: { cta: 'Qual delas você ainda não usa?\nComenta **IA** que eu te mando a lista.' } },
    ]),
  )
  const doc2 = m.newCanvas(ed, '4:5', [
    { layout: 'cover', fill: { kicker: 'Guia', title: 'O método de **3 passos** para nunca mais travar no roteiro', body: 'Salve para usar amanhã' } },
    { layout: 'content', fill: { title: 'Comece pelo final', body: 'Escreva o CTA primeiro: ele decide o que **entra** no vídeo.' } },
  ])
  doc2.pages[0].background.photo_id = store.photos[0].id
  doc2.pages[0].background.dim = 35
  add('c10', 'O método de 3 passos para roteiro', doc2, { canvas_export: { hash: m.canvasHash(doc2), at: new Date().toISOString(), count: 2 } })
  add('c11', 'Documento: playbook de conteúdo B2B', null, { platform: 'linkedin', format: 'document', status: 'idea' })
}

function card(id) {
  const c = store.cards.get(id)
  if (!c) throw new Error('Não achei esse conteúdo (pode ter sido apagado).')
  return c
}
const exportState = (m, c) => (!c.canvas ? 'none' : !c.canvas_export ? 'none' : c.canvas_export.hash === m.canvasHash(c.canvas) ? 'fresh' : 'stale')
const styleLookup = (m) => ({ get: (id) => m.SYSTEM_STYLES.find((s) => s.id === id) || store.styles.find((s) => s.id === id) })

const listeners = new Map()
function emit(cardId, activity) {
  for (const fn of listeners.get(cardId) || []) fn(activity)
}

/** O "Claude" da demonstração: cria e escreve um carrossel no card c11, uma página a cada 1,6 s. */
async function liveScript(cardId) {
  const m = await canvas()
  const c = card(cardId)
  const steps = [
    () => ({ op: 'create', style: 'bold' }),
    () => ({ op: 'page.set', layout: 'cover', fill: { title: 'Pare de postar **sem plano**' } }),
    () => ({ op: 'page.add', layout: 'content', fill: { title: 'Defina 3 pilares', body: 'Cada post responde a uma **dor** do seu cliente ideal.' } }),
    () => ({ op: 'page.add', layout: 'content', fill: { title: 'Um formato por dia', body: 'Segunda carrossel, quarta vídeo, sexta **bastidor**.' } }),
    () => ({ op: 'page.add', layout: 'end', fill: { cta: 'Quer o calendário pronto?\nComenta **PLANO**.' } }),
  ]
  let i = 0
  const tick = () => {
    if (i >= steps.length) return
    const s = steps[i++]()
    if (s.op === 'create') c.canvas = m.newCanvas(m.SYSTEM_STYLES.find((x) => x.id === s.style), '4:5', [{ layout: 'cover' }])
    else if (s.op === 'page.set') c.canvas = m.applyOps(c.canvas, [{ op: 'page.set', id: c.canvas.pages[0].id, layout: s.layout, fill: s.fill }], styleLookup(m), 'linkedin').doc
    else c.canvas = m.applyOps(c.canvas, [{ op: 'page.add', layout: s.layout, fill: s.fill }], styleLookup(m), 'linkedin').doc
    const page = s.op === 'page.add' ? c.canvas.pages[c.canvas.pages.length - 1].id : c.canvas.pages[0].id
    emit(cardId, { action: 'canvas_set', origin: 'mcp', origin_detail: 'Claude', slide_id: page, fields: [] })
    setTimeout(tick, 1600)
  }
  setTimeout(tick, 1200)
}

module.exports = {
  async list() {
    await seed()
    return [...store.cards.values()]
  },
  async get(cardId) {
    await seed()
    const m = await canvas()
    const c = card(cardId)
    return { card: { id: c.id, title: c.title, platform: c.platform, format: c.format, publish_status: c.publish_status }, doc: c.canvas, export: exportState(m, c), warnings: c.canvas ? m.estimateOverflow(c.canvas) : [] }
  },
  async create(cardId, opts = {}) {
    await seed()
    const m = await canvas()
    const c = card(cardId)
    const style = styleLookup(m).get(opts.style || 'twitter')
    c.canvas = m.newCanvas(style, opts.ratio || '4:5')
    c.canvas_export = null
    return { doc: c.canvas, warnings: [] }
  },
  async ops(cardId, ops, baseRev) {
    await seed()
    const m = await canvas()
    const c = card(cardId)
    const before = c.canvas.rev
    const r = m.applyOps(c.canvas, ops, styleLookup(m), c.platform)
    c.canvas = r.doc
    c.updated_at = new Date().toISOString()
    return { doc: r.doc, touched: r.touched, concurrent: Number.isInteger(baseRev) && baseRev !== before, warnings: m.estimateOverflow(r.doc) }
  },
  async styles() {
    const m = await canvas()
    return [...m.SYSTEM_STYLES, ...store.styles]
  },
  async saveStyle(name, fromCardId) {
    const m = await canvas()
    const c = card(fromCardId)
    const base = styleLookup(m).get(c.canvas.style) || m.SYSTEM_STYLES[0]
    const layouts = { ...base.layouts }
    for (const p of c.canvas.pages) {
      if (layouts[p.layout] && layouts[p.layout].__mine) continue
      const at = m.adaptToRatio(p, c.canvas.ratio, '4:5')
      layouts[p.layout] = { __mine: true, background: at.background, elements: at.elements.map((e) => (e.kind === 'text' && ['title', 'body', 'cta'].includes(e.role) ? { ...e, text: '' } : e)) }
    }
    for (const l of Object.values(layouts)) delete l.__mine
    const st = { id: uuid(), name, ratio: c.canvas.ratio, theme: c.canvas.theme, layouts }
    store.styles.unshift(st)
    return st
  },
  async deleteStyle(id) {
    store.styles = store.styles.filter((s) => s.id !== id)
    return null
  },
  async enable() {
    return null
  },
  async newCard({ title, platform = 'instagram', style, ratio }) {
    await seed()
    const id = `n${Date.now()}`
    store.cards.set(id, { id, title: title || 'Novo carrossel', platform, format: platform === 'linkedin' ? 'document' : 'carousel', status: 'idea', publish_status: 'none', updated_at: new Date().toISOString(), canvas: null, canvas_export: null })
    await module.exports.create(id, { style, ratio })
    return id
  },
  async photos() {
    await seed()
    return store.photos
  },
  async uploadPhoto({ bytes }) {
    const img = nativeImage.createFromBuffer(Buffer.from(bytes))
    if (img.isEmpty()) throw new Error('Não consegui abrir essa imagem. Use JPEG, PNG ou HEIC.')
    const { width, height } = img.getSize()
    const id = uuid()
    store.photos.unshift({ id, width, height, mime: 'image/jpeg', cutout_of: null, url: `data:image/jpeg;base64,${img.resize({ width: Math.min(width, 1080) }).toJPEG(85).toString('base64')}` })
    return id
  },
  async cutout(photoId) {
    const p = store.photos.find((x) => x.id === photoId)
    if (!p) throw new Error('Essa imagem não está mais na biblioteca.')
    const r = await require('./cutout').cutout(Buffer.from(p.url.split(',')[1], 'base64'))
    if (!r.ok) return { reason: r.reason }
    const { width, height } = nativeImage.createFromBuffer(r.png).getSize()
    const id = uuid()
    store.photos.unshift({ id, width, height, mime: 'image/png', cutout_of: photoId, url: `data:image/png;base64,${r.png.toString('base64')}` })
    return { photoId: id }
  },
  async brand(platform) {
    return { name: 'Gabriel Barbosa', handle: platform === 'linkedin' ? 'gabriel-barbosa' : 'ogabrielbarbosa', avatar: null, verified: true }
  },
  async replaceMedia(cardId, files, { hash }) {
    const c = card(cardId)
    c.canvas_export = { hash, at: new Date().toISOString(), count: files.length }
    return { export: 'fresh' }
  },
  watch(cardId, onActivity) {
    if (!listeners.has(cardId)) listeners.set(cardId, new Set())
    listeners.get(cardId).add(onActivity)
    if (process.env.ARTIFY_DEMO_LIVE && cardId === 'c11' && !store.activity.get(cardId)) {
      store.activity.set(cardId, true)
      liveScript(cardId)
    }
    return () => listeners.get(cardId).delete(onActivity)
  },
}

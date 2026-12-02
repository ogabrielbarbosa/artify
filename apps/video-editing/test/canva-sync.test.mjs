import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyOps, newCanvas, SYSTEM_STYLES } from '../../../packages/render/dist/canvas-entry.js'
import { createSync } from '../renderer/src/canva/sync.mjs'
import { createHistory, diffOps } from '../renderer/src/canva/history.mjs'

const styles = { get: (id) => SYSTEM_STYLES.find((s) => s.id === id) }
const apply = (doc, ops) => applyOps(doc, ops, styles, 'instagram').doc
const base = () => newCanvas(SYSTEM_STYLES[0], '4:5', [{ layout: 'cover', fill: { title: 'Capa' } }, { layout: 'content', fill: { title: 'Um' } }])
const title = (doc, i = 0) => doc.pages[i].elements.find((e) => e.kind === 'text' && e.role === 'title')

/** Servidor falso: aplica as operações de verdade e responde quando o teste mandar. */
function fakeServer(doc) {
  const s = { doc, calls: [], release: [] }
  s.send = (ops, baseRev) =>
    new Promise((resolve) => {
      s.calls.push({ ops, baseRev })
      s.release.push(() => {
        s.doc = apply(s.doc, ops)
        resolve({ doc: s.doc })
      })
    })
  return s
}
const tick = () => new Promise((r) => setTimeout(r, 0))

test('edição pendente + texto novo do Claude: ficam as duas', async () => {
  const d0 = base()
  const server = fakeServer(d0)
  let shown = d0
  const sync = createSync({ initial: d0, applyOps: apply, send: server.send, onChange: (d) => (shown = d), debounce: 0 })
  const t = title(d0)
  sync.apply([{ op: 'el.set', page: d0.pages[0].id, id: t.id, patch: { x: 10 } }])
  // o Claude escreve antes do envio sair
  server.doc = apply(server.doc, [{ op: 'el.set', page: d0.pages[0].id, id: t.id, patch: { text: 'Do Claude' } }])
  sync.remote(server.doc)
  assert.equal(title(shown).x, 10)
  assert.equal(title(shown).text, 'Do Claude')
  await tick()
  server.release.shift()()
  await tick()
  assert.equal(title(shown).x, 10)
  assert.equal(title(shown).text, 'Do Claude')
  assert.equal(title(server.doc).x, 10)
})

test('edição pendente numa página que o Claude apagou some sem erro', async () => {
  const d0 = base()
  const server = fakeServer(d0)
  let shown = d0
  const sync = createSync({ initial: d0, applyOps: apply, send: server.send, onChange: (d) => (shown = d), debounce: 10_000 })
  const p = d0.pages[1]
  sync.apply([{ op: 'el.set', page: p.id, id: title(d0, 1).id, patch: { x: 5 } }])
  sync.remote(apply(d0, [{ op: 'page.remove', id: p.id }]))
  assert.equal(shown.pages.length, 1)
  sync.dispose()
})

test('doc remoto que chega durante o envio não duplica a página criada', async () => {
  const d0 = base()
  const server = fakeServer(d0)
  let shown = d0
  const sync = createSync({ initial: d0, applyOps: apply, send: server.send, onChange: (d) => (shown = d), debounce: 0 })
  const page = { ...structuredClone(d0.pages[1]), id: 'p_novapag1' }
  page.elements = page.elements.map((e, i) => ({ ...e, id: `e_novoel0${i}` }))
  sync.apply([{ op: 'page.put', page }])
  await tick()
  assert.equal(server.calls.length, 1)
  server.release.shift()() // o servidor aplicou
  const after = server.doc
  sync.remote(apply(after, [{ op: 'doc.set', caption: 'oi' }])) // escrita do Claude depois da nossa
  await tick()
  assert.equal(shown.pages.length, 3)
  assert.equal(shown.caption, 'oi')
})

test('desfazer volta o x anterior; refazer reaplica', () => {
  const d0 = base()
  const t = title(d0)
  const d1 = apply(d0, [{ op: 'el.set', page: d0.pages[0].id, id: t.id, patch: { x: 10 } }])
  const h = createHistory()
  h.push(d0, d1)
  const undone = apply(d1, h.undo())
  assert.equal(title(undone).x, t.x)
  const redone = apply(undone, h.redo())
  assert.equal(title(redone).x, 10)
  assert.equal(h.undo() !== null, true)
})

test('desfazer apagar página devolve a página no mesmo lugar', () => {
  const d0 = base()
  const d1 = apply(d0, [{ op: 'page.remove', id: d0.pages[0].id }])
  const back = apply(d1, diffOps(d1, d0))
  assert.deepEqual(back.pages.map((p) => p.id), d0.pages.map((p) => p.id))
})

test('edição recusada pelo servidor (4xx) não trava as próximas: some e o doc volta ao do servidor', async () => {
  const d0 = base()
  let shown = d0
  const rejected = []
  let calls = 0
  const send = async (ops) => {
    calls++
    if (calls === 1) throw Object.assign(new Error('invalid_canvas: x'), { status: 400, code: 'invalid_canvas' })
    return { doc: apply(d0, ops) }
  }
  const sync = createSync({ initial: d0, applyOps: apply, send, onChange: (d) => (shown = d), onReject: (e) => rejected.push(e.code), debounce: 0, retryMs: 5 })
  const t = title(d0)
  sync.apply([{ op: 'el.set', page: d0.pages[0].id, id: t.id, patch: { x: 9999 } }])
  await tick()
  await tick()
  assert.deepEqual(rejected, ['invalid_canvas'])
  assert.equal(title(shown).x, t.x)
  sync.apply([{ op: 'el.set', page: d0.pages[0].id, id: t.id, patch: { x: 20 } }])
  await tick()
  await tick()
  assert.equal(calls, 2)
  assert.equal(title(shown).x, 20)
  sync.dispose()
})

test('desfazer só volta o que a pessoa mudou: o texto que o Claude escreveu depois fica', () => {
  const d0 = base()
  const t = title(d0)
  const p = d0.pages[0].id
  const ops = [{ op: 'el.set', page: p, id: t.id, patch: { x: 10 } }]
  const d1 = apply(d0, ops)
  const h = createHistory()
  h.push(d0, d1, ops)
  const d2 = apply(d1, [{ op: 'el.set', page: p, id: t.id, patch: { text: 'Do Claude' } }])
  const undone = apply(d2, h.undo())
  assert.equal(title(undone).x, t.x)
  assert.equal(title(undone).text, 'Do Claude')
})

test('desfazer apagar elemento devolve o elemento; desfazer página nova tira a página', () => {
  const d0 = base()
  const t = title(d0)
  const p = d0.pages[0].id
  const h = createHistory()
  const rm = [{ op: 'el.remove', page: p, id: t.id }]
  const d1 = apply(d0, rm)
  h.push(d0, d1, rm)
  assert.equal(title(apply(d1, h.undo())).id, t.id)
  const add = [{ op: 'page.add', layout: 'content' }]
  const d2 = apply(d0, add)
  const h2 = createHistory()
  h2.push(d0, d2, add)
  const back = apply(d2, h2.undo())
  assert.equal(back.pages.length, 2)
  const redone = apply(back, h2.redo())
  assert.deepEqual(redone.pages.map((x) => x.id), d2.pages.map((x) => x.id))
})

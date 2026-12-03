import assert from 'node:assert/strict'
import { test } from 'node:test'
import { autoExportDelay, cutoutsFrozen, exportBlockers, planCutouts } from '../renderer/src/canva/cutouts.mjs'

const img = (id, o = {}) => ({ id, kind: 'image', photo_id: null, cutout: false, brief: null, slot: null, required: false, pending: null, ...o })
const page = (id, elements, background = {}) => ({ id, layout: 'cover', background: { color: '$background', photo_id: null, dim: 0, slot: null, pending: null, ...background }, elements })
const doc = (...pages) => ({ v: 1, rev: 1, ratio: '4:5', style: 'impacto', theme: {}, pages, caption: null, cta: null })
const photo = (id, cutout_of = null, mime = cutout_of ? 'image/png' : 'image/jpeg') => ({ id, mime, cutout_of })

test('imagem com cutout ligado e foto original entra no plano', () => {
  const d = doc(page('p1', [img('e1', { photo_id: 'a', cutout: true })]))
  assert.deepEqual(planCutouts(d, [photo('a')]), [{ pageId: 'p1', elementId: 'e1', photoId: 'a' }])
})

test('imagem já com o recorte não entra', () => {
  const d = doc(page('p1', [img('e1', { photo_id: 'a-cut', cutout: true })]))
  assert.deepEqual(planCutouts(d, [photo('a'), photo('a-cut', 'a')]), [])
})

test('reaproveita o recorte que já existe da foto', () => {
  const d = doc(page('p1', [img('e1', { photo_id: 'a', cutout: true })]), page('p2', [img('e2', { photo_id: 'a', cutout: true })]))
  assert.deepEqual(planCutouts(d, [photo('a'), photo('a-cut', 'a')]), [
    { pageId: 'p1', elementId: 'e1', photoId: 'a', reuse: 'a-cut' },
    { pageId: 'p2', elementId: 'e2', photoId: 'a', reuse: 'a-cut' },
  ])
})

test('[RF 4] foto trocada depois do recorte entra de novo', () => {
  // a foto antiga (a) já tinha recorte; chegou uma nova (b) no mesmo espaço
  const d = doc(page('p1', [img('e1', { photo_id: 'b', cutout: true, slot: 'hero' })]))
  assert.deepEqual(planCutouts(d, [photo('a'), photo('a-cut', 'a'), photo('b')]), [{ pageId: 'p1', elementId: 'e1', photoId: 'b' }])
})

test('cutout desligado não entra', () => {
  const d = doc(page('p1', [img('e1', { photo_id: 'a', cutout: false })]))
  assert.deepEqual(planCutouts(d, [photo('a')]), [])
})

test('sem foto, com pedido em andamento ou foto ainda desconhecida: não entra', () => {
  const d = doc(
    page('p1', [
      img('e1', { cutout: true }),
      img('e2', { photo_id: 'a', cutout: true, pending: 'req1' }),
      img('e3', { photo_id: 'z', cutout: true }),
      { id: 't1', kind: 'text', text: 'oi' },
    ]),
  )
  assert.deepEqual(planCutouts(d, [photo('a')]), [])
})

test('exportBlockers: tudo certo não bloqueia', () => {
  const d = doc(page('p1', [img('e1', { photo_id: 'a-cut', cutout: true, required: true }), img('e2', { photo_id: 'b' }), img('e3')]))
  assert.deepEqual(exportBlockers(d, [photo('a'), photo('a-cut', 'a'), photo('b')]), [])
})

test('exportBlockers: obrigatória vazia, foto desconhecida, recorte por fazer e recorte que falhou', () => {
  const d = doc(
    page('p1', [img('e1', { required: true, pending: 'r1' })]),
    page('p2', [img('e2', { photo_id: 'novo', cutout: true }), img('e3', { photo_id: 'a', cutout: true }), img('e4', { photo_id: 'b', cutout: true })]),
  )
  assert.deepEqual(exportBlockers(d, [photo('a'), photo('b')], new Map([['e4:b', 'failed']])), [
    { kind: 'image_missing', pageIndex: 0, elementId: 'e1' },
    { kind: 'photo_unknown', pageIndex: 1, elementId: 'e2' },
    { kind: 'cutout_pending', pageIndex: 1, elementId: 'e3' },
    { kind: 'cutout_failed', pageIndex: 1, elementId: 'e4' },
  ])
})

test('exportBlockers: a falha de outra foto do mesmo elemento não conta', () => {
  const d = doc(page('p1', [img('e1', { photo_id: 'b', cutout: true })]))
  assert.deepEqual(exportBlockers(d, [photo('b')], new Map([['e1:a', 'failed']])), [{ kind: 'cutout_pending', pageIndex: 0, elementId: 'e1' }])
})

test('exportBlockers: no_subject e unsupported_os não bloqueiam (sai a foto original)', () => {
  const d = doc(page('p1', [img('e1', { photo_id: 'a', cutout: true }), img('e2', { photo_id: 'b', cutout: true })]))
  const failed = new Map([['e1:a', 'no_subject'], ['e2:b', 'unsupported_os']])
  assert.deepEqual(exportBlockers(d, [photo('a'), photo('b')], failed), [])
})

test('exportBlockers: fundo que é espaço e está vazio bloqueia (image_missing, elementId nulo)', () => {
  const d = doc(page('p1', [], { slot: 'hero' }), page('p2', [], { slot: 'hero', photo_id: 'a' }), page('p3', [], {}))
  assert.deepEqual(exportBlockers(d, [photo('a')]), [{ kind: 'image_missing', pageIndex: 0, elementId: null }])
})

test('cutoutsFrozen: agendado, publicando ou publicado não recorta (nem espera recorte)', () => {
  for (const s of ['scheduled', 'publishing', 'published']) assert.equal(cutoutsFrozen(s), true)
  for (const s of ['none', 'failed', undefined]) assert.equal(cutoutsFrozen(s), false)
})

test('autoExportDelay: 3 s e o dobro a cada falha ou bloqueio, até 5 min', () => {
  assert.equal(autoExportDelay(0), 3000)
  assert.equal(autoExportDelay(1), 6000)
  assert.equal(autoExportDelay(3), 24000)
  assert.equal(autoExportDelay(20), 300000)
})

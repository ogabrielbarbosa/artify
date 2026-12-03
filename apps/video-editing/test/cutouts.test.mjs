import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planCutouts } from '../renderer/src/canva/cutouts.js'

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

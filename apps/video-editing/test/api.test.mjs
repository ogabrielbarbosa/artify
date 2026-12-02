import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { createApi } = require('../src/api.js')

const res = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) })
const apiWith = (reply, seen = []) =>
  createApi({ baseUrl: 'https://api.test', getToken: async () => 'tok', fetch: async (url, init) => (seen.push({ url, init }), reply) })

test('manda o JWT e o x-client desktop', async () => {
  const seen = []
  const api = apiWith(res(200, { ok: true }), seen)
  assert.deepEqual(await api.request('PATCH', '/v1/pipeline/x/canvas', { ops: [] }), { ok: true })
  assert.equal(seen[0].url, 'https://api.test/v1/pipeline/x/canvas')
  assert.equal(seen[0].init.headers.authorization, 'Bearer tok')
  assert.equal(seen[0].init.headers['x-client'], 'desktop')
  assert.equal(seen[0].init.body, JSON.stringify({ ops: [] }))
})

test('401 vira "Sua sessão expirou. Entre de novo."', async () => {
  await assert.rejects(apiWith(res(401, { error: 'unauthorized' })).request('GET', '/v1/x'), { message: 'Sua sessão expirou. Entre de novo.', status: 401 })
})

test('409 canvas_not_exported traz a frase do servidor e o código', async () => {
  const body = { error: 'canvas_not_exported', detail: 'abra o carrossel no app artify para gerar as imagens' }
  await assert.rejects(apiWith(res(409, body)).request('POST', '/v1/x'), { message: 'abra o carrossel no app artify para gerar as imagens', code: 'canvas_not_exported' })
})

test('204 devolve null', async () => {
  assert.equal(await apiWith({ ok: true, status: 204, json: async () => { throw new Error('sem corpo') } }).request('DELETE', '/v1/x'), null)
})

test('rota que o servidor ainda não tem (404 sem código) diz que falta atualizar o servidor', async () => {
  const notJson = { ok: false, status: 404, json: async () => { throw new Error('texto') } }
  await assert.rejects(apiWith(notJson).request('POST', '/v1/pipeline/x/canvas'), { code: 'not_deployed', message: /servidor do artify ainda não tem/ })
})

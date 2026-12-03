import assert from 'node:assert/strict'
import { test } from 'node:test'
import http from 'node:http'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

// Motor ocupado carregando modelo: responde 503 (ou demora) no /health. O app não pode subir um segundo motor.
test('motor que já responde (mesmo 503) não ganha um segundo: espera ficar saudável', async () => {
  let ready = false
  const server = http.createServer((req, res) => { res.statusCode = ready ? 200 : 503; res.end('{}') })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  process.env.ARTIFY_VOICE_PORT = String(server.address().port)
  const voice = require('../src/voice.js')
  setTimeout(() => { ready = true }, 1500)
  const r = await voice.start()
  server.close()
  assert.deepEqual(r, { ok: true, owned: false })
})

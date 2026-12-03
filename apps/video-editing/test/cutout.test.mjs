import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { cutout } = require('../src/cutout.js')

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

function fakeBin(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cutout-test-'))
  const bin = path.join(dir, 'fake')
  fs.writeFileSync(bin, `#!/bin/sh\n${body}\n`, { mode: 0o755 })
  return { bin, dir }
}
const leftovers = () => fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('artify-cutout-'))

test('saída 0: devolve o PNG e apaga os temporários', async () => {
  const png = path.join(os.tmpdir(), 'cutout-fixture.png')
  fs.writeFileSync(png, PNG)
  const { bin } = fakeBin(`cp "${png}" "$2"`)
  const before = leftovers().length
  const r = await cutout(Buffer.from('jpg'), { bin })
  assert.equal(r.ok, true)
  assert.deepEqual(r.png, PNG)
  assert.equal(leftovers().length, before)
})

test('saída 2: no_subject', async () => {
  const { bin } = fakeBin('exit 2')
  assert.deepEqual(await cutout(Buffer.from('x'), { bin }), { ok: false, reason: 'no_subject' })
})

test('saída 3: unsupported_os', async () => {
  const { bin } = fakeBin('exit 3')
  assert.deepEqual(await cutout(Buffer.from('x'), { bin }), { ok: false, reason: 'unsupported_os' })
})

test('binário ausente (ENOENT) ou que o dyld não carrega (macOS antigo): unsupported_os', async () => {
  assert.deepEqual(await cutout(Buffer.from('x'), { bin: '/nao/existe/cutout' }), { ok: false, reason: 'unsupported_os' })
  const dyld = fakeBin('echo "dyld[123]: Symbol not found: _\$s6Vision; built for macOS 26.0 which is newer than running OS" >&2\nkill -ABRT $$')
  assert.deepEqual(await cutout(Buffer.from('x'), { bin: dyld.bin }), { ok: false, reason: 'unsupported_os' })
})

test('sem pasta temporária: failed em vez de rejeitar', async () => {
  const png = path.join(os.tmpdir(), 'cutout-fixture.png')
  fs.writeFileSync(png, PNG)
  const { bin } = fakeBin(`cp "${png}" "$2"`)
  assert.deepEqual(await cutout(Buffer.from('x'), { bin, tmpDir: '/nao/existe/tmp' }), { ok: false, reason: 'failed' })
})

test('saída 1, morto por sinal sem dyld ou saída sem arquivo: failed, sem sobras', async () => {
  const before = leftovers().length
  assert.deepEqual(await cutout(Buffer.from('x'), { bin: fakeBin('exit 1').bin }), { ok: false, reason: 'failed' })
  assert.deepEqual(await cutout(Buffer.from('x'), { bin: fakeBin('kill -TERM $$').bin }), { ok: false, reason: 'failed' })
  assert.deepEqual(await cutout(Buffer.from('x'), { bin: fakeBin('exit 0').bin }), { ok: false, reason: 'failed' })
  assert.equal(leftovers().length, before)
})

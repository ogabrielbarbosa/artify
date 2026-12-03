// Recorte de fundo (Vision, macOS 14+) pelo helper nativo `cutout <entrada> <saida.png>`.
const { execFile } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

function defaultBin() {
  try {
    const { app } = require('electron')
    if (app && app.isPackaged) return path.join(process.resourcesPath, 'bin', 'cutout')
  } catch { /* fora do Electron */ }
  return path.join(__dirname, '..', 'build', 'bin', 'cutout')
}

/**
 * Como o helper terminou. Não abriu (`ENOENT`) ou o dyld não carregou (macOS antigo para o binário,
 * framework que falta: morre por sinal com "dyld" no stderr) → `unsupported_os`, que não bloqueia a
 * exportação (sai a foto original). Saída 2/3 vêm do próprio helper.
 */
function outcome(err, stderr) {
  if (!err) return 0
  if (err.code === 'ENOENT') return 3
  if (typeof err.code === 'number') return err.code
  if (/dyld/i.test(String(stderr || ''))) return 3
  return 1
}

/** `o.bin`: o helper (padrão: o do app); `o.tmpDir`: onde criar a pasta temporária (padrão: a do sistema). */
async function cutout(bytes, o = {}) {
  const bin = o.bin || defaultBin()
  let dir = null
  try {
    dir = await fs.promises.mkdtemp(path.join(o.tmpDir || os.tmpdir(), 'artify-cutout-'))
    const input = path.join(dir, 'in')
    const output = path.join(dir, 'out.png')
    await fs.promises.writeFile(input, bytes)
    const code = await new Promise((resolve) => {
      execFile(bin, [input, output], { timeout: 60000 }, (err, _stdout, stderr) => resolve(outcome(err, stderr)))
    })
    if (code === 2) return { ok: false, reason: 'no_subject' }
    if (code === 3) return { ok: false, reason: 'unsupported_os' }
    if (code !== 0) return { ok: false, reason: 'failed' }
    const png = await fs.promises.readFile(output).catch(() => null)
    return png && png.length ? { ok: true, png } : { ok: false, reason: 'failed' }
  } catch {
    return { ok: false, reason: 'failed' }
  } finally {
    if (dir) await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

module.exports = { cutout }

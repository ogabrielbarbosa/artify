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

async function cutout(bytes, o = {}) {
  const bin = o.bin || defaultBin()
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'artify-cutout-'))
  const input = path.join(dir, 'in')
  const output = path.join(dir, 'out.png')
  try {
    await fs.promises.writeFile(input, bytes)
    const code = await new Promise((resolve) => {
      execFile(bin, [input, output], { timeout: 60000 }, (err) => {
        if (!err) return resolve(0)
        resolve(typeof err.code === 'number' ? err.code : 1)
      })
    })
    if (code === 2) return { ok: false, reason: 'no_subject' }
    if (code === 3) return { ok: false, reason: 'unsupported_os' }
    if (code !== 0) return { ok: false, reason: 'failed' }
    const png = await fs.promises.readFile(output).catch(() => null)
    return png && png.length ? { ok: true, png } : { ok: false, reason: 'failed' }
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true })
  }
}

module.exports = { cutout }

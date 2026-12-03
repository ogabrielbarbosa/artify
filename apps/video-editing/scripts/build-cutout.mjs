// Compila o helper de recorte (Swift) para build/bin/cutout. Só macOS; fora dele não faz nada.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const src = path.join(root, 'native/cutout/main.swift')
const out = path.join(root, 'build/bin/cutout')

if (process.platform !== 'darwin') { console.log('[cutout] só no macOS, pulando'); process.exit(0) }
// Recompila se o fonte ou este script (flags) mudou.
if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= Math.max(fs.statSync(src).mtimeMs, fs.statSync(import.meta.filename).mtimeMs)) {
  console.log('[cutout] já compilado'); process.exit(0)
}
fs.mkdirSync(path.dirname(out), { recursive: true })
// Mínimo macOS 14 (o Vision do recorte): sem `-target`, o swiftc marca o binário com a versão do Mac que
// compilou e o dyld recusa abrir nos mais antigos.
const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64'
execFileSync('swiftc', ['-O', '-target', `${arch}-apple-macos14.0`, src, '-o', out], { stdio: 'inherit' })
console.log(`[cutout] ${out}`)

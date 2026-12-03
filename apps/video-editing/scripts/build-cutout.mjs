// Compila o helper de recorte (Swift) para build/bin/cutout. Só macOS; fora dele não faz nada.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const src = path.join(root, 'native/cutout/main.swift')
const out = path.join(root, 'build/bin/cutout')

if (process.platform !== 'darwin') { console.log('[cutout] só no macOS, pulando'); process.exit(0) }
if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(src).mtimeMs) {
  console.log('[cutout] já compilado'); process.exit(0)
}
fs.mkdirSync(path.dirname(out), { recursive: true })
execFileSync('swiftc', ['-O', src, '-o', out], { stdio: 'inherit' })
console.log(`[cutout] ${out}`)

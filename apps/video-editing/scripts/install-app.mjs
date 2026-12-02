// Copia o app empacotado para /Applications (ou ~/Applications se não der) e abre.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..')
const dist = path.join(root, 'dist')
const dir = readdirSync(dist).map((d) => path.join(dist, d)).find((d) => existsSync(path.join(d, 'artify.app')))
if (!dir) throw new Error('rode antes: npm run build')
const src = path.join(dir, 'artify.app')
let dest = '/Applications/artify.app'
try {
  execFileSync('rm', ['-rf', dest])
  execFileSync('ditto', [src, dest])
} catch {
  dest = path.join(homedir(), 'Applications', 'artify.app')
  execFileSync('mkdir', ['-p', path.dirname(dest)])
  execFileSync('rm', ['-rf', dest])
  execFileSync('ditto', [src, dest])
}
console.log(`ok: instalado em ${dest}`)

// Modo dev: interface pelo Vite (mudou em renderer/ → aparece na hora, sem build) e o Electron
// carregando dela. Mudou o processo principal (src/*.js) → o Electron reinicia sozinho.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createServer } from 'vite'

const root = path.resolve(import.meta.dirname, '..')
try { execFileSync(process.execPath, [path.join(root, 'scripts/build-cutout.mjs')], { stdio: 'inherit' }) } catch { console.warn('[dev] helper de recorte não compilou; recorte indisponível') }
const electron = createRequire(import.meta.url)('electron')

const server = await createServer({ configFile: path.join(root, 'renderer/vite.config.mjs') })
await server.listen()
const url = server.resolvedUrls.local[0]
console.log(`[dev] interface em ${url}`)

let child = null
let quitting = false
function start() {
  child = spawn(electron, ['.'], { cwd: root, stdio: 'inherit', env: { ...process.env, ARTIFY_DEV_URL: url } })
  child.on('exit', () => { if (!restarting && !quitting) { quitting = true; server.close().then(() => process.exit(0)) } })
}
let restarting = false
let timer = null
fs.watch(path.join(root, 'src'), (_ev, file) => {
  if (!file || !file.endsWith('.js')) return
  clearTimeout(timer)
  timer = setTimeout(() => {
    console.log(`[dev] ${file} mudou, reiniciando o app`)
    restarting = true
    child.once('exit', () => { restarting = false; start() })
    child.kill()
  }, 300)
})
process.on('SIGINT', () => { quitting = true; child?.kill(); server.close().then(() => process.exit(0)) })
start()

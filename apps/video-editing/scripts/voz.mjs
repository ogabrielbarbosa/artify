#!/usr/bin/env node
// Narração com IA pela linha de comando (o mesmo motor do botão Voz do app artify).
//
//   node scripts/voz.mjs --texto "Olá" --voz pf_dora --projeto <pasta>   # grava e põe no index.html
//   node scripts/voz.mjs --texto "Olá" --saida /caminho/fala.wav          # só grava o arquivo
//   node scripts/voz.mjs --vozes                                            # lista as vozes
//
// Opções: --velocidade 1.0, --inicio 0 (segundo em que a narração começa no vídeo), --arquivo texto.txt.
// Imprime um JSON com o arquivo e a duração. Liga o motor se precisar e desliga no fim o que ligou.
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'

const require = createRequire(import.meta.url)
const voice = require('../src/voice.js')

const args = process.argv.slice(2)
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def
}
const has = (name) => args.includes(`--${name}`)

async function main() {
  if (has('vozes')) {
    const up = await voice.start()
    if (!up.ok) throw new Error(up.error)
    console.log(JSON.stringify(await voice.listVoices(), null, 2))
    return
  }
  const text = opt('arquivo') ? fs.readFileSync(opt('arquivo'), 'utf8') : opt('texto')
  if (!text) throw new Error('Passe --texto "..." ou --arquivo texto.txt')
  const res = await voice.generate({ text, voice: opt('voz', 'pf_dora'), speed: Number(opt('velocidade', '1')) })
  const out = opt('saida')
  if (out) {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true })
    fs.writeFileSync(out, res.wav)
    console.log(JSON.stringify({ ok: true, file: path.resolve(out), duration: +res.duration.toFixed(3) }))
    return
  }
  const dir = opt('projeto')
  if (!dir) throw new Error('Passe --projeto <pasta do vídeo> ou --saida arquivo.wav')
  const r = voice.insertIntoProject(path.resolve(dir), res, { start: Number(opt('inicio', '0')) })
  console.log(JSON.stringify({ ok: true, ...r }))
}

main()
  .catch((e) => { console.error(JSON.stringify({ ok: false, error: e.message })); process.exitCode = 1 })
  .finally(() => voice.stop())

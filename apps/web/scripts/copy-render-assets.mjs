// Editor de carrossel no navegador: copia as fontes do @repo/render (DOM e medida) e o hb.wasm do harfbuzzjs
// (o satori do "Ver como vai sair") para public/render/.
// Roda antes do dev e do build (o Twemoji vem do jsDelivr, na mesma versão do @repo/render).
import { cpSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, '..', 'public', 'render')
mkdirSync(join(out, 'fonts'), { recursive: true })
cpSync(join(here, '..', '..', '..', 'packages', 'render', 'fonts'), join(out, 'fonts'), {
  recursive: true,
  filter: (src) => !src.endsWith('.md') && !src.endsWith('.txt'),
})
const require = createRequire(import.meta.url)
cpSync(join(dirname(require.resolve('harfbuzzjs/package.json')), 'hb.wasm'), join(out, 'hb.wasm'))
console.log('render: fontes e hb.wasm em public/render/')

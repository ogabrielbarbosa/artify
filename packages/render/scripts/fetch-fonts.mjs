// Baixa uma vez os TTF estáticos (400 e 700) das 3 fontes da lista fechada pela
// CSS API do Google Fonts (User-Agent do wget → `.ttf` completo) e grava em `fonts/`.
// Os arquivos ficam commitados: o build e o Docker não baixam nada.
// Uso: node packages/render/scripts/fetch-fonts.mjs
import { writeFileSync } from 'node:fs'

const FAMILIES = { inter: 'Inter', montserrat: 'Montserrat', lora: 'Lora' }
const UA = 'Wget/1.12'
const dir = new URL('../fonts/', import.meta.url)

for (const [key, family] of Object.entries(FAMILIES)) {
  for (const weight of [400, 700]) {
    const css = await (
      await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${weight}`, {
        headers: { 'user-agent': UA },
      })
    ).text()
    const url = /url\((https:[^)]+\.ttf)\)/.exec(css)?.[1]
    if (!url) throw new Error(`sem TTF para ${family} ${weight}:\n${css}`)
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer())
    writeFileSync(new URL(`${key}-${weight}.ttf`, dir), bytes)
    console.log(`${key}-${weight}.ttf`, bytes.length)
  }
}

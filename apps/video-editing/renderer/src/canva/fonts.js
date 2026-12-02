// As 10 fontes do carrossel (as mesmas do servidor), embutidas no app: cada uma vira a família
// `canva-<chave>` com os pesos 400 e 700.
import { FONTS } from '@render-hash'

const FILES = import.meta.glob('../../../../../packages/render/fonts/*.{ttf,woff}', { eager: true, query: '?url', import: 'default' })
const urlOf = (file) => Object.entries(FILES).find(([k]) => k.endsWith(`/${file}`))?.[1]

let injected = false
export function injectFonts() {
  if (injected) return
  injected = true
  const css = Object.entries(FONTS)
    .flatMap(([key, f]) =>
      [
        [400, f.file400],
        [700, f.file700],
      ].map(([w, file]) => {
        const url = urlOf(file)
        return url ? `@font-face{font-family:"canva-${key}";src:url("${url}");font-weight:${w};font-style:normal;font-display:block;}` : ''
      }),
    )
    .join('\n')
  const el = document.createElement('style')
  el.dataset.canvaFonts = ''
  el.textContent = css
  document.head.appendChild(el)
}

export const FONT_KEYS = Object.keys(FONTS)
export const fontLabel = (key) => FONTS[key]?.label ?? key
export const fontFamily = (key) => `"canva-${key}", ui-sans-serif, system-ui, sans-serif`

/** Espera as fontes usadas no doc carregarem (antes de medir ou de fotografar). */
export async function fontsReady(doc) {
  injectFonts()
  const keys = new Set([doc.theme.title_font, doc.theme.body_font])
  for (const p of doc.pages) for (const e of p.elements) if (e.kind === 'text' && !String(e.font).startsWith('$')) keys.add(e.font)
  await Promise.all([...keys].flatMap((k) => [`400 40px "canva-${k}"`, `700 40px "canva-${k}"`].map((f) => document.fonts.load(f).catch(() => null))))
  await document.fonts.ready
}

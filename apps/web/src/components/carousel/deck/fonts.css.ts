import { FONTS } from '@repo/render/hash'

/**
 * `@font-face` das fontes do carrossel, dos mesmos arquivos que a medida usa
 * (`public/render/fonts/`, copiados pelo `scripts/copy-render-assets.mjs`).
 * `font-display: block`: o slide não pisca com a fonte de reserva (a medida já usou a certa).
 */
export function fontFaceCss(base = '/render/fonts/'): string {
  return Object.values(FONTS)
    .flatMap((f) =>
      ([400, 700] as const).map((w) => {
        const file = w === 400 ? f.file400 : f.file700
        const format = file.endsWith('.woff') ? 'woff' : 'truetype'
        return `@font-face { font-family: '${f.family}'; font-weight: ${w}; font-style: normal; font-display: block; src: url('${base}${file}') format('${format}'); }`
      }),
    )
    .join('\n')
}

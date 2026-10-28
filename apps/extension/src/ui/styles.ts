// Fontes do app web (Outfit e Roboto), embutidas em `public/fonts`; as cores ficam no CSS do popup.

const FONTS: [family: string, weight: number, file: string][] = [
  ['autor-outfit', 500, 'outfit-latin-500-normal.woff2'],
  ['autor-outfit', 600, 'outfit-latin-600-normal.woff2'],
  ['autor-roboto', 400, 'roboto-latin-400-normal.woff2'],
  ['autor-roboto', 500, 'roboto-latin-500-normal.woff2'],
]

/** `@font-face` das fontes embutidas; `url` monta o endereço do arquivo. */
export function fontFaces(url: (file: string) => string): string {
  return FONTS.map(
    ([family, weight, file]) =>
      `@font-face{font-family:'${family}';font-weight:${weight};font-style:normal;font-display:swap;src:url('${url(file)}') format('woff2');}`,
  ).join('\n')
}

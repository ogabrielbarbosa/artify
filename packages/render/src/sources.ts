/**
 * De onde vêm as TTF e os SVG do Twemoji. A entrada Node lê do disco
 * (`node-sources.ts`); a do navegador baixa antes de desenhar (`browser.ts`).
 * Síncrono de propósito: a medida do texto (opentype.js) e o satori pedem os
 * bytes no meio do desenho.
 */
export type FontSource = (file: string) => ArrayBuffer
/** `name` = codepoints em hex separados por `-` (o nome do arquivo do Twemoji sem `.svg`). */
export type EmojiSource = (name: string) => Uint8Array | null
export type Sources = { font: FontSource; emoji: EmojiSource }

let current: Sources | null = null

export function setSources(s: Sources): void {
  current = s
}

export function sources(): Sources {
  if (!current) throw new Error('render: fontes não carregadas (setSources)')
  return current
}

import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { Sources } from './sources.js'

/** `fonts/` do pacote: `src/../fonts` nos testes e `dist/../fonts` no build. */
const FONT_DIR = new URL('../fonts/', import.meta.url)
const EMOJI_DIR = dirname(createRequire(import.meta.url).resolve('@twemoji/svg/package.json'))

/** Fontes e Twemoji lidos do disco (worker, api e core). */
export const nodeSources: Sources = {
  font: (file) => {
    const b = readFileSync(new URL(file, FONT_DIR))
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
  },
  emoji: (name) => {
    const p = join(EMOJI_DIR, `${name}.svg`)
    return existsSync(p) ? new Uint8Array(readFileSync(p)) : null
  },
}

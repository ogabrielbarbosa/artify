import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { Sources } from './sources.js'

/** `fonts/` do pacote: `src/../fonts` nos testes e `dist/../fonts` no build. */
const FONT_DIR = new URL('../fonts/', import.meta.url)

/**
 * Pasta do Twemoji, resolvida no primeiro uso e não no load do módulo: o MCP na
 * Vercel importa `@repo/render/fit` (pelo core) e o pacote da função não leva o
 * `@twemoji/svg`. Sem ele, emoji nenhum tem SVG (`null`); a medida segue (emoji mede 1 em).
 */
let emojiDir: string | null | undefined
function twemojiDir(): string | null {
  if (emojiDir !== undefined) return emojiDir
  try {
    emojiDir = dirname(createRequire(import.meta.url).resolve('@twemoji/svg/package.json'))
  } catch {
    emojiDir = null
  }
  return emojiDir
}

/** Fontes e Twemoji lidos do disco (worker, api e core). */
export const nodeSources: Sources = {
  font: (file) => {
    const b = readFileSync(new URL(file, FONT_DIR))
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
  },
  emoji: (name) => {
    const dir = twemojiDir()
    if (!dir) return null
    const p = join(dir, `${name}.svg`)
    return existsSync(p) ? new Uint8Array(readFileSync(p)) : null
  },
}

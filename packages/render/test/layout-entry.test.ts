import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createLayoutEngine } from '../src/layout-entry.js'
import { DEFAULT_DESIGN } from '../src/design.js'

const fontsDir = resolve(import.meta.dirname, '../fonts')
const read = (f: string) => {
  const b = readFileSync(resolve(fontsDir, f))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}

describe('createLayoutEngine', () => {
  it('prepara as fontes do visual e mede sem satori', async () => {
    const loadFont = vi.fn(async (f: string) => read(f))
    const engine = createLayoutEngine({ loadFont })
    await engine.prepare(DEFAULT_DESIGN)
    expect(loadFont.mock.calls.map((c) => c[0]).sort()).toEqual(['inter-400.ttf', 'inter-700.ttf'])
    await engine.prepare(DEFAULT_DESIGN)
    expect(loadFont).toHaveBeenCalledTimes(2)
    const out = engine.layout({ design: DEFAULT_DESIGN, slides: [{ title: 'Oi', body: 'Tudo' }], cta: null })
    expect(out.els).toHaveLength(1)
  })

  it('sem preparar a fonte, lança', async () => {
    const engine = createLayoutEngine({ loadFont: async (f) => read(f) })
    await engine.prepare(DEFAULT_DESIGN)
    expect(() =>
      engine.layout({ design: { ...DEFAULT_DESIGN, title_font: 'lora' }, slides: [{ title: 'Oi', body: 'Tudo' }], cta: null }),
    ).toThrow('fonte não baixada')
  })

  it('o grafo de imports locais não toca satori, sharp nem node:*', () => {
    const seen = new Set<string>()
    const walk = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      const src = readFileSync(file, 'utf8')
      expect(src, file).not.toMatch(/from '(satori|sharp|node:[^']*|@twemoji[^']*)'/)
      for (const m of src.matchAll(/from '(\.[^']*)\.js'/g)) walk(resolve(dirname(file), `${m[1]}.ts`))
    }
    walk(resolve(import.meta.dirname, '../src/layout-entry.ts'))
    expect(seen.size).toBeGreaterThan(3)
  })
})

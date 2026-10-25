import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { verifiedBadge } from '../src/el.js'
import { INSTAGRAM_VERIFIED_SVG } from '../src/verified.js'

const decode = (src: string) => Buffer.from(src.replace('data:image/svg+xml;base64,', ''), 'base64').toString('utf8')

describe('selo de verificado', () => {
  it('é o SVG do Instagram de assets/, sem mudar um byte', () => {
    const file = readFileSync(new URL('../assets/instagram-verified.svg', import.meta.url), 'utf8')
    expect(INSTAGRAM_VERIFIED_SVG).toBe(file.trim())
  })

  it('desenha o SVG do Instagram, no azul do Instagram', () => {
    const svg = decode(verifiedBadge(36).props.src as string)
    expect(svg).toBe(INSTAGRAM_VERIFIED_SVG)
    expect(svg).toContain('fill="#0095F6"')
  })
})

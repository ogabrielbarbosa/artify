import { describe, expect, it } from 'vitest'
import { hasGlyph, measureText } from '../src/fonts.js'
import { FONTS, type FontKey } from '../src/hash.js'

const KEYS = Object.keys(FONTS) as FontKey[]

describe('fontes', () => {
  it('tem as dez fontes', () => {
    expect([...KEYS].sort()).toEqual(
      ['archivo', 'dm-sans', 'ibm-plex-sans', 'inter', 'lora', 'merriweather', 'montserrat', 'playfair-display', 'poppins', 'space-grotesk'].sort(),
    )
  })
  it.each(KEYS)('%s: mede 400 e 700 e tem os acentos do português', (key) => {
    const w400 = measureText('ação é ótima', key, 64, 400)
    const w700 = measureText('ação é ótima', key, 64, 700)
    expect(w400).toBeGreaterThan(0)
    expect(w700).toBeGreaterThan(0)
    expect(w700).not.toBe(w400)
    for (const ch of 'ãçéõêáóúíàâ') expect(hasGlyph(key, ch), ch).toBe(true)
  })
})

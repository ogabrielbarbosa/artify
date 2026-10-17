import { describe, expect, it } from 'vitest'
import { PLATFORM_LABEL, readPlatform, withPlatform } from '../../src/lib/platform'

describe('readPlatform', () => {
  it('lê ?rede= de um objeto ou de URLSearchParams', () => {
    expect(readPlatform({ rede: 'linkedin' })).toBe('linkedin')
    expect(readPlatform(new URLSearchParams('rede=instagram&periodo=30d'))).toBe('instagram')
    expect(readPlatform({ rede: ['linkedin', 'instagram'] })).toBe('linkedin')
  })

  it('valor desconhecido ou ausente é null (Todas)', () => {
    expect(readPlatform({ rede: 'tiktok' })).toBeNull()
    expect(readPlatform({})).toBeNull()
    expect(readPlatform(new URLSearchParams())).toBeNull()
  })
})

describe('withPlatform', () => {
  it('acrescenta, troca e remove rede mantendo o resto da URL', () => {
    expect(withPlatform('/biblioteca', 'linkedin')).toBe('/biblioteca?rede=linkedin')
    expect(withPlatform('/biblioteca?tab=meus', 'linkedin')).toBe('/biblioteca?rede=linkedin&tab=meus')
    expect(withPlatform('/biblioteca?rede=instagram&tab=meus#x', 'linkedin')).toBe('/biblioteca?rede=linkedin&tab=meus#x')
    expect(withPlatform('/biblioteca?rede=instagram', null)).toBe('/biblioteca')
    expect(withPlatform('/', null)).toBe('/')
  })

  it('rótulos', () => {
    expect(PLATFORM_LABEL).toEqual({ instagram: 'Instagram', linkedin: 'LinkedIn' })
  })
})

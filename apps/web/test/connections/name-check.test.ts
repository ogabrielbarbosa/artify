import { describe, expect, it } from 'vitest'
import { sameName } from '../../src/lib/name-check'

// F — conferência de identidade entre a rede oficial e o perfil coletado.
describe('sameName', () => {
  it('mesma pessoa: caixa, acento e abreviação', () => {
    expect(sameName('Gabriel Barbosa', 'gabriel barbosa')).toBe(true)
    expect(sameName('Gabriel Barbosa', 'Gabriél B.')).toBe(true)
    expect(sameName('Dra. Ana Souza', 'Ana S')).toBe(true)
  })

  it('pessoas diferentes', () => {
    expect(sameName('Ana Souza', 'Gabriel Barbosa')).toBe(false)
  })

  it('nomes curtos iguais batem; vazio ou nulo não acusa nada', () => {
    expect(sameName('Jo', 'jo')).toBe(true)
    expect(sameName(null, 'Gabriel')).toBe(true)
    expect(sameName('Gabriel', '  ')).toBe(true)
  })
})

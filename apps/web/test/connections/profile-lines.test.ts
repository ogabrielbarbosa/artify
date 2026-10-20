import { describe, expect, it } from 'vitest'
import { lineError, splitPasted, toInput } from '@/lib/profile-lines'

const ctx = { own: [], others: [] as string[] }

describe('splitPasted', () => {
  it('divide por espaço, vírgula e quebra de linha, sem vazios', () => {
    expect(splitPasted('@a, @b\n\n  linkedin.com/in/c ,')).toEqual(['@a', '@b', 'linkedin.com/in/c'])
  })
})

describe('toInput', () => {
  it('completa o identificador do LinkedIn e deixa o resto', () => {
    expect(toInput('juliana-smile', 'linkedin')).toBe('https://www.linkedin.com/in/juliana-smile')
    expect(toInput('@x', 'instagram')).toBe('@x')
  })
})

describe('lineError', () => {
  it('Instagram', () => {
    expect(lineError('@dra.juliana', 'instagram', ctx)).toBeNull()
    expect(lineError('instagram.com/dra.juliana/', 'instagram', ctx)).toBeNull()
    expect(lineError('', 'instagram', ctx)).toBeNull()
    expect(lineError('linkedin.com/in/x-y', 'instagram', ctx)).toBe('Esse link é do LinkedIn')
    for (const l of ['@', 'instagram.com/p/ABC', 'nome com espaço?'])
      expect(lineError(l, 'instagram', ctx)).toBe('Não reconhecemos esse perfil')
  })
  it('LinkedIn', () => {
    expect(lineError('https://www.linkedin.com/in/juliana-smile', 'linkedin', ctx)).toBeNull()
    expect(lineError('juliana-smile', 'linkedin', ctx)).toBeNull()
    expect(lineError('instagram.com/fulano', 'linkedin', ctx)).toBe('Esse link é do Instagram')
    for (const l of ['@fulano', 'linkedin.com/company/x'])
      expect(lineError(l, 'linkedin', ctx)).toBe('Não reconhecemos esse perfil')
  })
  it('repetido e sua conta', () => {
    expect(lineError('@A', 'instagram', { own: [], others: ['a'] })).toBe('Repetido')
    expect(lineError('juliana-smile', 'linkedin', { own: [], others: ['linkedin.com/in/Juliana-Smile'] })).toBe('Repetido')
    const own = [{ platform: 'instagram' as const, handle: 'clinicasorriso' }]
    expect(lineError('@ClinicaSorriso', 'instagram', { own, others: [] })).toBe('Essa é a sua conta')
  })
})

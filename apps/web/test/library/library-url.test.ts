import { describe, expect, it } from 'vitest'
import { KIND_TAB, TAB_KINDS, libraryQueryString, parseLibraryState } from '@/lib/library-url'

describe('aba de perfis de inspiração', () => {
  it.each(['inspiracao', 'rivais', 'referencias'])('aba=%s vira inspiracao', (aba) => {
    expect(parseLibraryState(new URLSearchParams(`aba=${aba}&conta=c1`))).toMatchObject({ tab: 'inspiracao', accountId: 'c1' })
  })

  it('grava sempre aba=inspiracao', () => {
    const s = parseLibraryState(new URLSearchParams('aba=referencias'))
    expect(libraryQueryString(s)).toBe('aba=inspiracao')
  })

  it('a aba junta rival e reference', () => {
    expect(TAB_KINDS.meus).toEqual(['own'])
    expect(TAB_KINDS.inspiracao).toEqual(['rival', 'reference'])
    expect(KIND_TAB.rival).toBe('inspiracao')
    expect(KIND_TAB.reference).toBe('inspiracao')
  })
})

describe('aba desconhecida', () => {
  it.each(['constructor', 'toString', 'xyz'])('aba=%s cai na pesquisa do dia', (aba) => {
    expect(parseLibraryState(new URLSearchParams(`aba=${aba}`)).tab).toBe('pesquisa')
  })
})

describe('aba Pesquisa do dia', () => {
  it('é a padrão: sem aba → pesquisa', () => {
    expect(parseLibraryState(new URLSearchParams('')).tab).toBe('pesquisa')
  })

  it('aba=reddit (links antigos) vira pesquisa', () => {
    const s = parseLibraryState(new URLSearchParams('aba=reddit'))
    expect(s.tab).toBe('pesquisa')
    expect(libraryQueryString(s)).toBe('aba=pesquisa')
  })

  it('dia válido passa e volta para a URL', () => {
    const s = parseLibraryState(new URLSearchParams('aba=pesquisa&dia=2026-10-18'))
    expect(s.day).toBe('2026-10-18')
    expect(libraryQueryString(s)).toBe('aba=pesquisa&dia=2026-10-18')
  })

  it.each(['ontem', '2026-13-01', '2026-02-30', '18-10-2026', ''])('dia inválido (%s) some', (dia) => {
    const s = parseLibraryState(new URLSearchParams(`aba=pesquisa&dia=${dia}`))
    expect(s.day).toBeUndefined()
    expect(libraryQueryString(s)).toBe('aba=pesquisa')
  })
})

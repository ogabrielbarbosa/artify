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
  it.each(['constructor', 'toString', 'xyz'])('aba=%s cai em meus', (aba) => {
    expect(parseLibraryState(new URLSearchParams(`aba=${aba}`)).tab).toBe('meus')
  })
})

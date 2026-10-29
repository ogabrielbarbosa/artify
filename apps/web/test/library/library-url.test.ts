import { describe, expect, it } from 'vitest'
import { KIND_TAB, TAB_KINDS, libraryHref, libraryQueryString, parseLibraryState, tabPath } from '@/lib/library-url'

const base = (q: string) => parseLibraryState(new URLSearchParams(q), 'base')

describe('Meus posts (/biblioteca)', () => {
  it('é sempre a aba meus, qualquer que seja o ?aba=', () => {
    expect(parseLibraryState(new URLSearchParams('aba=pesquisa&formato=reel'), 'meus')).toMatchObject({ tab: 'meus', format: ['reel'] })
  })

  it('não grava aba na URL', () => {
    const s = parseLibraryState(new URLSearchParams('ordem=views'), 'meus')
    expect(libraryHref(s)).toBe('/biblioteca?ordem=views')
    expect(libraryHref({ ...s, sort: 'recent' })).toBe('/biblioteca')
  })
})

describe('Base de conhecimento (/base)', () => {
  it.each(['pesquisa', 'conteudos', 'perfis', 'artigos'])('aba=%s passa', (aba) => {
    expect(base(`aba=${aba}`).tab).toBe(aba)
  })

  it.each(['inspiracao', 'rivais', 'referencias'])('aba=%s (links antigos) vira conteudos', (aba) => {
    expect(base(`aba=${aba}&conta=c1`)).toMatchObject({ tab: 'conteudos', accountId: 'c1' })
  })

  it('aba=reddit e aba=meus (links antigos) viram pesquisa; sem aba → pesquisa', () => {
    expect(base('aba=reddit').tab).toBe('pesquisa')
    expect(base('aba=meus').tab).toBe('pesquisa')
    expect(base('').tab).toBe('pesquisa')
  })

  it.each(['constructor', 'toString', 'xyz'])('aba=%s cai na pesquisa do dia', (aba) => {
    expect(base(`aba=${aba}`).tab).toBe('pesquisa')
  })

  it('grava a aba e o caminho /base', () => {
    expect(libraryHref(base('aba=referencias'))).toBe('/base?aba=conteudos')
    expect(tabPath('meus')).toBe('/biblioteca')
    expect(tabPath('artigos')).toBe('/base')
  })

  it('conteúdos junta rival e reference', () => {
    expect(TAB_KINDS.meus).toEqual(['own'])
    expect(TAB_KINDS.conteudos).toEqual(['rival', 'reference'])
    expect(KIND_TAB).toEqual({ own: 'meus', rival: 'conteudos', reference: 'conteudos' })
  })
})

describe('dia da Pesquisa do dia', () => {
  it('dia válido passa e volta para a URL', () => {
    const s = base('aba=pesquisa&dia=2026-10-18')
    expect(s.day).toBe('2026-10-18')
    expect(libraryQueryString(s)).toBe('aba=pesquisa&dia=2026-10-18')
  })

  it.each(['ontem', '2026-13-01', '2026-02-30', '18-10-2026', ''])('dia inválido (%s) some', (dia) => {
    const s = base(`aba=pesquisa&dia=${dia}`)
    expect(s.day).toBeUndefined()
    expect(libraryQueryString(s)).toBe('aba=pesquisa')
  })
})

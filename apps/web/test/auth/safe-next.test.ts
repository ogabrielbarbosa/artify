import { describe, expect, it } from 'vitest'
import { safeNext } from '../../src/lib/safe-next'

describe('safeNext', () => {
  it('aceita caminho relativo do próprio site, com query', () => {
    expect(safeNext('/pipeline?card=1')).toBe('/pipeline?card=1')
    expect(safeNext('/biblioteca/post/9#x')).toBe('/biblioteca/post/9#x')
  })

  it('vazio, ausente ou lixo → /', () => {
    expect(safeNext(null)).toBe('/dashboard')
    expect(safeNext(undefined)).toBe('/dashboard')
    expect(safeNext('')).toBe('/dashboard')
    expect(safeNext('pipeline')).toBe('/dashboard')
  })

  it('recusa outra origem (absoluta, protocolo-relativa, barra invertida, javascript:)', () => {
    expect(safeNext('https://evil.example/x')).toBe('/dashboard')
    expect(safeNext('//evil.example/x')).toBe('/dashboard')
    expect(safeNext('/\\evil.example')).toBe('/dashboard')
    expect(safeNext('javascript:alert(1)')).toBe('/dashboard')
  })

  it('nunca volta para as telas de auth (evita laço /login?next=/login)', () => {
    expect(safeNext('/login')).toBe('/dashboard')
    expect(safeNext('/login?next=%2F')).toBe('/dashboard')
    expect(safeNext('/cadastro')).toBe('/dashboard')
  })
})

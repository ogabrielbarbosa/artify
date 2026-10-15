import { describe, expect, it } from 'vitest'
import { actingCookie, readActingCookie, writeActingCookie } from '../../src/lib/acting-cookie'

describe('cookie da company atuante', () => {
  it('vale 12h, e em https sai com secure', () => {
    expect(actingCookie('c-1', false)).toBe('acting_company_id=c-1; path=/; max-age=43200; samesite=lax')
    expect(actingCookie('c-1', true)).toBe('acting_company_id=c-1; path=/; max-age=43200; samesite=lax; secure')
    expect(actingCookie(null, true)).toBe('acting_company_id=; path=/; max-age=0; samesite=lax; secure')
  })

  it('escreve e apaga no document (http no jsdom: sem secure)', () => {
    writeActingCookie('c-2')
    expect(readActingCookie()).toBe('c-2')
    writeActingCookie(null)
    expect(readActingCookie()).toBeNull()
  })
})

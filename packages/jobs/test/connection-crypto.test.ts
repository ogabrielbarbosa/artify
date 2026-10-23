import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  configureConnectionKeys,
  ConnectionKeyError,
  currentKeyId,
  decryptToken,
  encryptToken,
  resetConnectionKeys,
} from '../src/connections/crypto.js'
import {
  OAuthStateError,
  signConnectionState,
  signConnectionTicket,
  verifyConnectionState,
  verifyConnectionTicket,
} from '../src/connections/oauth-state.js'

const KEY = randomBytes(32).toString('base64')
const OLD = randomBytes(32).toString('base64')
const aad = { companyId: 'c1', platform: 'instagram' as const, slot: 'access' as const }
const NOW = new Date('2026-10-23T12:00:00Z')
const at = (s: number) => new Date(NOW.getTime() + s * 1000)

const codeOf = (fn: () => unknown) => {
  try {
    fn()
  } catch (e) {
    return (e as ConnectionKeyError).code
  }
  return 'ok'
}

beforeEach(() => configureConnectionKeys({ current: KEY }))
afterEach(() => resetConnectionKeys())

describe('cifra', () => {
  it('ida e volta', () => {
    const { ciphertext, keyId } = encryptToken('IGQ-segredo', aad)
    expect(ciphertext.startsWith(`v1.${keyId}.`)).toBe(true)
    expect(ciphertext).not.toContain('IGQ-segredo')
    expect(decryptToken(ciphertext, aad)).toBe('IGQ-segredo')
  })

  it('duas cifras do mesmo texto diferem', () => {
    expect(encryptToken('x', aad).ciphertext).not.toBe(encryptToken('x', aad).ciphertext)
  })

  it('AAD diferente não decifra', () => {
    const { ciphertext } = encryptToken('x', aad)
    expect(codeOf(() => decryptToken(ciphertext, { ...aad, companyId: 'c2' }))).toBe('decrypt_failed')
    expect(codeOf(() => decryptToken(ciphertext, { ...aad, slot: 'refresh' }))).toBe('decrypt_failed')
    expect(codeOf(() => decryptToken(ciphertext, { ...aad, platform: 'linkedin' }))).toBe('decrypt_failed')
  })

  it.each([2, 3, 4])('parte %i adulterada falha', (i) => {
    const parts = encryptToken('segredo-longo', aad).ciphertext.split('.')
    const p = parts[i]!
    parts[i] = (p[0] === 'A' ? 'B' : 'A') + p.slice(1)
    expect(codeOf(() => decryptToken(parts.join('.'), aad))).toBe('decrypt_failed')
  })

  it('chave anterior decifra e a nova cifra usa a atual', () => {
    configureConnectionKeys({ current: OLD })
    const old = encryptToken('t', aad)
    configureConnectionKeys({ current: KEY, previous: OLD })
    expect(decryptToken(old.ciphertext, aad)).toBe('t')
    const now = encryptToken('t', aad)
    expect(now.keyId).toBe(currentKeyId())
    expect(now.keyId).not.toBe(old.keyId)
  })

  it('keyId desconhecido falha', () => {
    configureConnectionKeys({ current: OLD })
    const old = encryptToken('t', aad)
    configureConnectionKeys({ current: KEY })
    expect(codeOf(() => decryptToken(old.ciphertext, aad))).toBe('decrypt_failed')
  })

  it('chave com tamanho errado é recusada', () => {
    expect(() => configureConnectionKeys({ current: randomBytes(16).toString('base64') })).toThrow(/32 bytes/)
  })

  it('sem chave configurada', () => {
    resetConnectionKeys()
    expect(codeOf(() => encryptToken('x', aad))).toBe('not_configured')
  })
})

describe('ticket e state', () => {
  const base = { p: 'instagram' as const, c: 'c1', u: 'u1', r: 'http://localhost:3000', t: '/conectar/redes' }

  it('ticket válido e vencido', () => {
    const t = signConnectionTicket(base, NOW)
    const p = verifyConnectionTicket(t, 'instagram', at(60))
    expect(p).toMatchObject({ ...base, kind: 'ticket', v: 1 })
    expect(p.n).toHaveLength(22)
    expect(() => verifyConnectionTicket(t, 'instagram', at(121))).toThrow(OAuthStateError)
  })

  it('assinatura trocada e plataforma trocada', () => {
    const t = signConnectionTicket(base, NOW)
    const [body] = t.split('.')
    expect(() => verifyConnectionTicket(`${body}.AAAA`, 'instagram', NOW)).toThrow(OAuthStateError)
    expect(() => verifyConnectionTicket(t, 'linkedin', NOW)).toThrow(OAuthStateError)
    configureConnectionKeys({ current: OLD })
    expect(() => verifyConnectionTicket(t, 'instagram', NOW)).toThrow(OAuthStateError)
  })

  it('payload alterado não passa', () => {
    const [body, mac] = signConnectionTicket(base, NOW).split('.')
    const p = JSON.parse(Buffer.from(body!, 'base64url').toString())
    p.c = 'outra'
    const forged = `${Buffer.from(JSON.stringify(p)).toString('base64url')}.${mac}`
    expect(() => verifyConnectionTicket(forged, 'instagram', NOW)).toThrow(OAuthStateError)
  })

  it('state: kind, cookie e validade', () => {
    const ticket = verifyConnectionTicket(signConnectionTicket(base, NOW), 'instagram', NOW)
    const s = signConnectionState(ticket, NOW)
    expect(verifyConnectionState(s, 'instagram', ticket.n, at(500)).kind).toBe('state')
    expect(() => verifyConnectionState(s, 'instagram', ticket.n, at(601))).toThrow(OAuthStateError)
    expect(() => verifyConnectionState(s, 'instagram', undefined, NOW)).toThrow(OAuthStateError)
    expect(() => verifyConnectionState(s, 'instagram', 'x'.repeat(22), NOW)).toThrow(OAuthStateError)
    // ticket usado como state e vice-versa
    expect(() => verifyConnectionState(signConnectionTicket(base, NOW), 'instagram', ticket.n, NOW)).toThrow(
      OAuthStateError,
    )
    expect(() => verifyConnectionTicket(s, 'instagram', NOW)).toThrow(OAuthStateError)
  })
})

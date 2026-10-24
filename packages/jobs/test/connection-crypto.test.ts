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
  peekConnectionState,
  signConnectionState,
  verifyConnectionState,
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

describe('state do OAuth', () => {
  const base = { p: 'instagram' as const, c: 'c1', u: 'u1', r: 'http://localhost:3000', t: '/conectar/redes' }

  it('válido com o nonce que ficou no navegador; vencido falha', () => {
    const { state, nonce } = signConnectionState(base, NOW)
    expect(nonce).toHaveLength(22)
    const p = verifyConnectionState(state, 'instagram', nonce, at(500))
    expect(p).toMatchObject({ ...base, kind: 'state', v: 1, n: nonce })
    expect(() => verifyConnectionState(state, 'instagram', nonce, at(601))).toThrow(OAuthStateError)
  })

  it('F: leva o handle do LinkedIn (h) assinado; sem ele continua válido', () => {
    const li = { ...base, p: 'linkedin' as const, t: '/conexoes', h: 'gabriel-b' }
    const { state, nonce } = signConnectionState(li, NOW)
    expect(verifyConnectionState(state, 'linkedin', nonce, NOW).h).toBe('gabriel-b')
    const plain = signConnectionState(base, NOW)
    expect(verifyConnectionState(plain.state, 'instagram', plain.nonce, NOW).h).toBeUndefined()
  })

  it('sem nonce, nonce de outro navegador, assinatura ou plataforma trocada', () => {
    const { state, nonce } = signConnectionState(base, NOW)
    expect(() => verifyConnectionState(state, 'instagram', undefined, NOW)).toThrow(OAuthStateError)
    expect(() => verifyConnectionState(state, 'instagram', signConnectionState(base, NOW).nonce, NOW)).toThrow(OAuthStateError)
    const [body] = state.split('.')
    expect(() => verifyConnectionState(`${body}.AAAA`, 'instagram', nonce, NOW)).toThrow(OAuthStateError)
    expect(() => verifyConnectionState(state, 'linkedin', nonce, NOW)).toThrow(OAuthStateError)
  })

  it('payload alterado não passa', () => {
    const { state, nonce } = signConnectionState(base, NOW)
    const [body, mac] = state.split('.')
    const p = JSON.parse(Buffer.from(body!, 'base64url').toString())
    p.u = 'atacante'
    const forged = `${Buffer.from(JSON.stringify(p)).toString('base64url')}.${mac}`
    expect(() => verifyConnectionState(forged, 'instagram', nonce, NOW)).toThrow(OAuthStateError)
  })

  it('state assinado com a chave anterior ainda vale durante a rotação; chave desconhecida não', () => {
    configureConnectionKeys({ current: OLD })
    const { state, nonce } = signConnectionState(base, NOW)
    configureConnectionKeys({ current: KEY, previous: OLD })
    expect(verifyConnectionState(state, 'instagram', nonce, NOW).u).toBe('u1')
    configureConnectionKeys({ current: KEY })
    expect(() => verifyConnectionState(state, 'instagram', nonce, NOW)).toThrow(OAuthStateError)
  })

  it('peekConnectionState lê sem nonce só com assinatura e validade', () => {
    const { state } = signConnectionState(base, NOW)
    expect(peekConnectionState(state, 'instagram', NOW)).toMatchObject({ r: base.r, t: base.t })
    expect(peekConnectionState('lixo', 'instagram', NOW)).toBeNull()
    expect(peekConnectionState(state, 'instagram', at(601))).toBeNull()
  })
})

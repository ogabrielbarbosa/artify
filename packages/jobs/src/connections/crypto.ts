import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import type { Platform } from '@repo/db'

/**
 * Cifra dos tokens das conexões oficiais: AES-256-GCM, IV aleatório de 12
 * bytes, tag de 16. Formato `v1.<keyId>.<iv>.<ciphertext>.<tag>` em base64url;
 * `keyId` = 8 primeiros hex do SHA-256 da chave. A AAD amarra o ciphertext à
 * linha (company, rede) e ao slot (access/refresh): copiado para outra linha,
 * não decifra. Só `packages/jobs` chama.
 */
export class ConnectionKeyError extends Error {
  readonly code: 'not_configured' | 'decrypt_failed'
  constructor(code: 'not_configured' | 'decrypt_failed') {
    super(`connection key: ${code}`)
    this.name = 'ConnectionKeyError'
    this.code = code
  }
}

export type TokenAad = { companyId: string; platform: Platform; slot: 'access' | 'refresh' }

type Key = { id: string; bytes: Buffer }
let keys: { current: Key; previous: Key | null } | null = null

function parseKey(b64: string): Key {
  const bytes = Buffer.from(b64.trim(), 'base64')
  if (bytes.length !== 32) throw new Error('CONNECTION_ENCRYPTION_KEY precisa de 32 bytes em base64')
  return { id: createHash('sha256').update(bytes).digest('hex').slice(0, 8), bytes }
}

/** Chamado uma vez na subida da api; chave com tamanho errado derruba a subida. */
export function configureConnectionKeys(k: { current: string; previous?: string }): void {
  keys = { current: parseKey(k.current), previous: k.previous ? parseKey(k.previous) : null }
}

/** Só para testes. */
export function resetConnectionKeys(): void {
  keys = null
}

function configured() {
  if (!keys) throw new ConnectionKeyError('not_configured')
  return keys
}

export const connectionKeysConfigured = (): boolean => keys !== null

export function currentKeyId(): string {
  return configured().current.id
}

/** Chave atual em bytes (para derivar a chave do HMAC do OAuth). */
export function currentKeyBytes(): Buffer {
  return configured().current.bytes
}

/** Chave anterior (rotação) em bytes, se houver: o state assinado antes do deploy ainda vale. */
export function previousKeyBytes(): Buffer | null {
  return configured().previous?.bytes ?? null
}

const aadOf = (a: TokenAad) => Buffer.from(`platform_connection:${a.companyId}:${a.platform}:${a.slot}`)

export function encryptToken(plain: string, aad: TokenAad): { ciphertext: string; keyId: string } {
  const key = configured().current
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key.bytes, iv)
  cipher.setAAD(aadOf(aad))
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  const b = (x: Buffer) => x.toString('base64url')
  return { ciphertext: `v1.${key.id}.${b(iv)}.${b(ct)}.${b(tag)}`, keyId: key.id }
}

export function decryptToken(ciphertext: string, aad: TokenAad): string {
  const k = configured()
  const parts = ciphertext.split('.')
  if (parts.length !== 5 || parts[0] !== 'v1') throw new ConnectionKeyError('decrypt_failed')
  const [, keyId, iv, ct, tag] = parts as [string, string, string, string, string]
  const key = keyId === k.current.id ? k.current : keyId === k.previous?.id ? k.previous : null
  if (!key) throw new ConnectionKeyError('decrypt_failed')
  try {
    const ivBuf = Buffer.from(iv, 'base64url')
    const tagBuf = Buffer.from(tag, 'base64url')
    if (ivBuf.length !== 12 || tagBuf.length !== 16) throw new Error('bad')
    const d = createDecipheriv('aes-256-gcm', key.bytes, ivBuf)
    d.setAAD(aadOf(aad))
    d.setAuthTag(tagBuf)
    return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8')
  } catch {
    throw new ConnectionKeyError('decrypt_failed')
  }
}

/** keyId de um ciphertext (para a recifra na rotação); null se o formato não bate. */
export function keyIdOf(ciphertext: string): string | null {
  const parts = ciphertext.split('.')
  return parts.length === 5 && parts[0] === 'v1' ? parts[1]! : null
}

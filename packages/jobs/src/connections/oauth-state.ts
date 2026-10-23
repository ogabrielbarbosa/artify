import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Platform } from '@repo/db'
import { currentKeyBytes } from './crypto.js'

/**
 * Ticket (resposta do `POST /start`, vale 120 s) e state (vai à rede, vale
 * 600 s) do OAuth: mesmo payload, `kind` diferente, assinados com HMAC-SHA256
 * (chave HKDF da chave de cifra). O callback exige ainda o cookie com o nonce
 * `n`: o link de autorização mandado para outra pessoa não conecta nada.
 */
export type OAuthPayload = {
  v: 1
  kind: 'ticket' | 'state'
  /** rede */
  p: Platform
  /** company */
  c: string
  /** usuário */
  u: string
  /** nonce (16 bytes base64url), igual ao do cookie */
  n: string
  /** origem do web para a volta */
  r: string
  /** caminho de volta (`/conectar/redes` ou `/onboarding[?passo=N]`), validado pela api */
  t: string
  /** expira em (epoch s) */
  exp: number
}

export const TICKET_TTL_SECONDS = 120
export const STATE_TTL_SECONDS = 600

export class OAuthStateError extends Error {
  readonly code = 'state_invalid' as const
  constructor() {
    super('state_invalid')
    this.name = 'OAuthStateError'
  }
}

function hmacKey(): Buffer {
  return Buffer.from(hkdfSync('sha256', currentKeyBytes(), Buffer.alloc(0), 'autor.ai oauth v1', 32))
}

function sign(p: OAuthPayload): string {
  const body = Buffer.from(JSON.stringify(p)).toString('base64url')
  const mac = createHmac('sha256', hmacKey()).update(body).digest('base64url')
  return `${body}.${mac}`
}

function verify(token: string, kind: OAuthPayload['kind'], platform: Platform, now: Date): OAuthPayload {
  const [body, mac, extra] = token.split('.')
  if (!body || !mac || extra !== undefined) throw new OAuthStateError()
  const expected = createHmac('sha256', hmacKey()).update(body).digest()
  const got = Buffer.from(mac, 'base64url')
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) throw new OAuthStateError()
  let p: OAuthPayload
  try {
    p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
  } catch {
    throw new OAuthStateError()
  }
  if (p.v !== 1 || p.kind !== kind || p.p !== platform) throw new OAuthStateError()
  if (typeof p.exp !== 'number' || p.exp * 1000 <= now.getTime()) throw new OAuthStateError()
  return p
}

const epoch = (d: Date) => Math.floor(d.getTime() / 1000)

export function signConnectionTicket(a: Pick<OAuthPayload, 'p' | 'c' | 'u' | 'r' | 't'>, now: Date): string {
  return sign({
    v: 1,
    kind: 'ticket',
    ...a,
    n: randomBytes(16).toString('base64url'),
    exp: epoch(now) + TICKET_TTL_SECONDS,
  })
}

export function verifyConnectionTicket(token: string, platform: Platform, now: Date): OAuthPayload {
  return verify(token, 'ticket', platform, now)
}

export function signConnectionState(ticket: OAuthPayload, now: Date): string {
  return sign({ ...ticket, kind: 'state', exp: epoch(now) + STATE_TTL_SECONDS })
}

export function verifyConnectionState(
  token: string,
  platform: Platform,
  cookieNonce: string | undefined,
  now: Date,
): OAuthPayload {
  const p = verify(token, 'state', platform, now)
  if (!cookieNonce) throw new OAuthStateError()
  const a = Buffer.from(cookieNonce)
  const b = Buffer.from(p.n)
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new OAuthStateError()
  return p
}

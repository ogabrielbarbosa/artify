import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Platform } from '@repo/db'
import { currentKeyBytes, previousKeyBytes } from './crypto.js'

/**
 * `state` do OAuth: assinado com HMAC-SHA256 (chave HKDF da chave de cifra;
 * durante a rotação, a anterior ainda verifica), vale 600 s e carrega usuário,
 * company, origem e caminho de volta.
 *
 * Amarração ao navegador e à pessoa (contra login-CSRF, em que alguém manda o
 * próprio link de autorização para a vítima): o `nonce` `n` volta só para o app
 * web que começou o fluxo (ele guarda em `sessionStorage`), e o callback da rede
 * **não** conclui nada: quem conclui é `POST /v1/connections/:p/complete`, que
 * exige o JWT da pessoa (`sub === u`), acesso à company `c` e o mesmo `nonce`.
 */
export type OAuthPayload = {
  v: 1
  kind: 'state'
  /** rede */
  p: Platform
  /** company */
  c: string
  /** usuário que começou o fluxo (tem de ser o dono do JWT no `complete`) */
  u: string
  /** nonce (16 bytes base64url), o mesmo guardado pelo web */
  n: string
  /** origem do web para a volta */
  r: string
  /** caminho de volta (`/conexoes` ou `/onboarding[?passo=N]`), validado pela api */
  t: string
  /** F — handle do LinkedIn informado no `start` (a conta própria nasce no `complete`); opcional */
  h?: string
  /** expira em (epoch s) */
  exp: number
}

export const STATE_TTL_SECONDS = 600

export class OAuthStateError extends Error {
  readonly code = 'state_invalid' as const
  constructor() {
    super('state_invalid')
    this.name = 'OAuthStateError'
  }
}

const hmacKeyOf = (key: Buffer) => Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), 'autor.ai oauth v1', 32))
const mac = (key: Buffer, body: string) => createHmac('sha256', hmacKeyOf(key)).update(body).digest()

function sign(p: OAuthPayload): string {
  const body = Buffer.from(JSON.stringify(p)).toString('base64url')
  return `${body}.${mac(currentKeyBytes(), body).toString('base64url')}`
}

function verifySignature(token: string): OAuthPayload | null {
  const [body, sig, extra] = token.split('.')
  if (!body || !sig || extra !== undefined) return null
  const got = Buffer.from(sig, 'base64url')
  const keys = [currentKeyBytes(), previousKeyBytes()].filter((k): k is Buffer => k !== null)
  const ok = keys.some((k) => {
    const expected = mac(k, body)
    return got.length === expected.length && timingSafeEqual(got, expected)
  })
  if (!ok) return null
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as OAuthPayload
  } catch {
    return null
  }
}

function valid(token: string, platform: Platform, now: Date): OAuthPayload | null {
  const p = verifySignature(token)
  if (!p || p.v !== 1 || p.kind !== 'state' || p.p !== platform) return null
  if (typeof p.exp !== 'number' || p.exp * 1000 <= now.getTime()) return null
  return p
}

/** Novo `state` para a URL de autorização e o `nonce` que só o web que pediu recebe. */
export function signConnectionState(
  a: Pick<OAuthPayload, 'p' | 'c' | 'u' | 'r' | 't' | 'h'>,
  now: Date,
): { state: string; nonce: string } {
  const nonce = randomBytes(16).toString('base64url')
  const state = sign({ v: 1, kind: 'state', ...a, n: nonce, exp: Math.floor(now.getTime() / 1000) + STATE_TTL_SECONDS })
  return { state, nonce }
}

/** Assinatura, validade, rede e o `nonce` guardado pelo web (comparação em tempo constante). */
export function verifyConnectionState(token: string, platform: Platform, nonce: string | undefined, now: Date): OAuthPayload {
  const p = valid(token, platform, now)
  if (!p || !nonce) throw new OAuthStateError()
  const a = Buffer.from(nonce)
  const b = Buffer.from(p.n)
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new OAuthStateError()
  return p
}

/**
 * Só para o callback da rede saber para onde mandar a pessoa (origem e
 * caminho do web): confere assinatura e validade, não conclui nada.
 */
export function peekConnectionState(token: string, platform: Platform, now: Date): Pick<OAuthPayload, 'r' | 't'> | null {
  const p = valid(token, platform, now)
  return p ? { r: p.r, t: p.t } : null
}

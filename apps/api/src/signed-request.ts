import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * `signed_request` da Meta (deauthorize e exclusão de dados):
 * `<assinatura base64url>.<payload base64url>`, HMAC-SHA256 do payload com o
 * app secret. Inválido → `null`.
 */
export function parseSignedRequest(signed: string, appSecret: string): { user_id: string } | null {
  const [sig, payload, extra] = signed.split('.')
  if (!sig || !payload || extra !== undefined) return null
  const expected = createHmac('sha256', appSecret).update(payload).digest()
  const got = Buffer.from(sig.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>
    if (typeof data.algorithm === 'string' && data.algorithm.toUpperCase() !== 'HMAC-SHA256') return null
    if (data.user_id === undefined || data.user_id === null) return null
    return { user_id: String(data.user_id) }
  } catch {
    return null
  }
}

/** Para os testes: assina um payload como a Meta. */
export function signRequestForTest(payload: Record<string, unknown>, appSecret: string): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${createHmac('sha256', appSecret).update(body).digest('base64url')}.${body}`
}

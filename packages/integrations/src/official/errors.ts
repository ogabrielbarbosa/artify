/**
 * Erro comum das APIs oficiais (Instagram API with Instagram Login e LinkedIn).
 * Nunca guarda URL nem corpo da requisição: o token vai em query (Instagram) ou
 * header (LinkedIn) e não pode vazar para log, `job.error` ou `last_error`.
 */
export type OfficialPlatform = 'instagram' | 'linkedin'
export type OfficialErrorKind = 'auth' | 'permission' | 'rate_limited' | 'invalid' | 'not_found' | 'transient'

export class OfficialApiError extends Error {
  readonly platform: OfficialPlatform
  /** HTTP; 0 em falha de rede. */
  readonly status: number
  readonly kind: OfficialErrorKind
  /** Instagram `error.code` / LinkedIn `serviceErrorCode` ou `code`. */
  readonly code: string | null
  /** Instagram `error_subcode`. */
  readonly subcode: string | null
  /** `error_user_msg` do Instagram / `message` do LinkedIn, já redigido. */
  readonly userMessage: string | null

  constructor(a: {
    platform: OfficialPlatform
    status: number
    kind: OfficialErrorKind
    code?: string | null
    subcode?: string | null
    userMessage?: string | null
  }) {
    const code = a.code ?? null
    super(`${a.platform} ${a.status} ${a.kind}${code ? ` ${code}` : ''}`)
    this.name = 'OfficialApiError'
    this.platform = a.platform
    this.status = a.status
    this.kind = a.kind
    this.code = code
    this.subcode = a.subcode ?? null
    this.userMessage = a.userMessage == null ? null : redactSecrets(a.userMessage)
  }
}

/** Tira segredos de qualquer texto que vá para log, banco ou mensagem de erro. */
export function redactSecrets(text: string): string {
  return text
    .replace(/((?:access_token|refresh_token|client_secret|code|fb_exchange_token)=)[^&\s"']+/gi, '$1[redacted]')
    .replace(/("(?:access_token|refresh_token|client_secret|id_token)"\s*:\s*")[^"]*"/gi, '$1[redacted]"')
    .replace(/(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/g, '$1[redacted]')
}

const str = (v: unknown): string | null => (v === undefined || v === null || v === '' ? null : String(v))

// 80002: limite de chamadas da conta do Instagram (C2, insights).
const IG_RATE = new Set([4, 9, 17, 32, 613, 80002])

function igKind(status: number, code: number | null, subcode: number | null): OfficialErrorKind {
  if (subcode === 2207042) return 'rate_limited'
  if (code === 190) return 'auth'
  if (code !== null && IG_RATE.has(code)) return 'rate_limited'
  if (code === 10 || (code !== null && code >= 200 && code <= 299)) return 'permission'
  if (code === 1 || code === 2) return 'transient'
  if (code === 100) return 'invalid'
  if (subcode !== null && subcode >= 2207000 && subcode <= 2207999) return 'invalid'
  if (status >= 500 || status === 0) return 'transient'
  if (status === 401) return 'auth'
  if (status === 403) return 'permission'
  if (status === 404) return 'not_found'
  if (status === 429) return 'rate_limited'
  return 'invalid'
}

/** Corpo de erro do Graph (`{ error: { code, error_subcode, error_user_msg } }`) → `OfficialApiError`. */
export function instagramError(status: number, body: unknown): OfficialApiError {
  const e = (body as { error?: Record<string, unknown> } | null)?.error ?? {}
  const code = typeof e.code === 'number' ? e.code : e.code ? Number(e.code) : null
  const subcode = typeof e.error_subcode === 'number' ? e.error_subcode : e.error_subcode ? Number(e.error_subcode) : null
  return new OfficialApiError({
    platform: 'instagram',
    status,
    kind: igKind(status, code, subcode),
    code: str(code),
    subcode: str(subcode),
    userMessage: str(e.error_user_msg) ?? str(e.message),
  })
}

function liKind(status: number): OfficialErrorKind {
  if (status === 401) return 'auth'
  if (status === 403) return 'permission'
  if (status === 404) return 'not_found'
  if (status === 429) return 'rate_limited'
  if (status === 400 || status === 422) return 'invalid'
  return 'transient'
}

/** Corpo de erro do LinkedIn (`{ serviceErrorCode, code, message }`) → `OfficialApiError`. */
export function linkedinError(status: number, body: unknown): OfficialApiError {
  const b = (body ?? {}) as Record<string, unknown>
  return new OfficialApiError({
    platform: 'linkedin',
    status,
    kind: liKind(status),
    code: str(b.serviceErrorCode) ?? str(b.code) ?? str(b.error),
    userMessage: str(b.message) ?? str(b.error_description),
  })
}

/** Falha de rede (DNS, reset, timeout): transitória; a mensagem original não entra (pode ter a URL). */
export function networkError(platform: OfficialPlatform, _err: unknown): OfficialApiError {
  return new OfficialApiError({ platform, status: 0, kind: 'transient', code: 'network' })
}

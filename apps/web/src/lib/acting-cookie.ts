/** Company em que o superadmin "entrou"; sem o cookie, vale a company do próprio cadastro. */
export const ACTING_COOKIE = 'acting_company_id'

/** Depois de 12h sem renovar, o superadmin entra de novo pelo painel. */
const MAX_AGE_SECONDS = 12 * 60 * 60

export function readActingCookie(): string | null {
  if (typeof document === 'undefined') return null
  const hit = document.cookie.split('; ').find((c) => c.startsWith(`${ACTING_COOKIE}=`))
  const value = hit ? decodeURIComponent(hit.slice(ACTING_COOKIE.length + 1)) : ''
  return value || null
}

/** Texto do `document.cookie`: `null` apaga; `secure` em https. */
export function actingCookie(companyId: string | null, secure: boolean): string {
  const base =
    companyId === null
      ? `${ACTING_COOKIE}=; path=/; max-age=0; samesite=lax`
      : `${ACTING_COOKIE}=${encodeURIComponent(companyId)}; path=/; max-age=${MAX_AGE_SECONDS}; samesite=lax`
  return secure ? `${base}; secure` : base
}

export function writeActingCookie(companyId: string | null): void {
  document.cookie = actingCookie(companyId, location.protocol === 'https:')
}

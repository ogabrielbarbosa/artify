/** Company em que o superadmin "entrou"; sem o cookie, vale a company do próprio cadastro. */
export const ACTING_COOKIE = 'acting_company_id'

export function readActingCookie(): string | null {
  if (typeof document === 'undefined') return null
  const hit = document.cookie.split('; ').find((c) => c.startsWith(`${ACTING_COOKIE}=`))
  const value = hit ? decodeURIComponent(hit.slice(ACTING_COOKIE.length + 1)) : ''
  return value || null
}

export function writeActingCookie(companyId: string | null): void {
  document.cookie =
    companyId === null
      ? `${ACTING_COOKIE}=; path=/; max-age=0; samesite=lax`
      : `${ACTING_COOKIE}=${encodeURIComponent(companyId)}; path=/; samesite=lax`
}

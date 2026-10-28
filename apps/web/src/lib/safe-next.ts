/** Telas de auth: voltar para elas depois do login só cria laço (`/login?next=/login`). */
/** Tela inicial do app (o `/` é a landing pública). */
export const APP_HOME = '/dashboard'

const AUTH_PATHS = ['/login', '/cadastro', '/recuperar-senha', '/redefinir-senha']

export const isAuthPath = (pathname: string) =>
  AUTH_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))

/**
 * Destino depois do login (`?next=`): só caminho relativo do próprio site, começando por `/`
 * e fora das telas de auth. Qualquer outra coisa vira o `APP_HOME`.
 */
export function safeNext(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return APP_HOME
  const base = 'http://same.origin'
  let url: URL
  try {
    url = new URL(raw, base)
  } catch {
    return APP_HOME
  }
  if (url.origin !== base || isAuthPath(url.pathname)) return APP_HOME
  return `${url.pathname}${url.search}${url.hash}`
}

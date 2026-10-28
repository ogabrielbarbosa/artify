import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import type { Database } from './lib/database.types'
import { safeNext } from './lib/safe-next'

/** Rotas abertas sem sessão (e o `/` exato: a landing). */
const PUBLIC_PATHS = [
  '/login',
  '/cadastro',
  '/recuperar-senha',
  '/redefinir-senha',
  // Consentimento OAuth do MCP: a própria página manda ao login preservando `authorization_id`.
  '/oauth/consentimento',
  // Vitrine do design system; em produção a página responde 404.
  ...(process.env.NODE_ENV === 'production' ? [] : ['/ui']),
]
/** Com sessão, estas mandam para o `?next=` (ou o `/dashboard`). */
const GUEST_ONLY_PATHS = ['/login', '/cadastro']

/**
 * Volta do OAuth das redes: a URL traz `code`/`state`, que não podem vazar (Referer, `?next=`).
 * F: a antiga fica um ciclo (a api de antes ainda manda para lá).
 */
const OAUTH_RETURN_PATHS = ['/conexoes/retorno', '/conectar/redes/retorno']

const matches = (pathname: string, paths: string[]) => paths.some((p) => pathname === p || pathname.startsWith(`${p}/`))

/** Renova a sessão do Supabase (cookies) e protege as rotas do app. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })
  // Cache-Control/Expires/Pragma de quando a sessão renova: resposta com cookie de auth não pode
  // ficar em cache de CDN (o token de um iria para outro). O Supabase só os passa na 1ª escrita.
  const noCache: Record<string, string> = {}

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet, headers) => {
          Object.assign(noCache, headers)
          for (const { name, value } of toSet) request.cookies.set(name, value)
          response = NextResponse.next({ request })
          for (const { name, value, options } of toSet) response.cookies.set(name, value, options)
          for (const [key, value] of Object.entries(noCache)) response.headers.set(key, value)
        },
      },
    },
  )

  // Valida o JWT (e renova se preciso); nada entre o client e esta chamada.
  const { data } = await supabase.auth.getClaims()
  const signedIn = Boolean(data?.claims)
  const { pathname, search } = request.nextUrl

  const oauthReturn = OAUTH_RETURN_PATHS.includes(pathname)
  const redirect = (to: URL) => {
    const res = NextResponse.redirect(to)
    if (oauthReturn) res.headers.set('Referrer-Policy', 'no-referrer')
    // Leva junto os cookies da sessão renovada (e os headers que impedem cache).
    for (const cookie of response.cookies.getAll()) res.cookies.set(cookie)
    for (const [key, value] of Object.entries(noCache)) res.headers.set(key, value)
    return res
  }

  if (!signedIn && pathname !== '/' && !matches(pathname, PUBLIC_PATHS)) {
    const to = new URL('/login', request.url)
    // Sessão vencida no retorno do OAuth: o code não vai para o `?next=`; a pessoa recomeça a conexão.
    to.searchParams.set('next', oauthReturn ? '/conexoes' : `${pathname}${search}`)
    return redirect(to)
  }
  if (signedIn && matches(pathname, GUEST_ONLY_PATHS)) {
    // Já logado: vai para onde ia (`?next=` seguro) em vez de sempre para o Dashboard.
    return redirect(new URL(safeNext(request.nextUrl.searchParams.get('next')), request.url))
  }
  if (oauthReturn) response.headers.set('Referrer-Policy', 'no-referrer')
  return response
}

export const config = {
  // Fora: estáticos, fontes do render e o PWA (manifest e ícones gerados), que o navegador busca sem sessão.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|render/|manifest.webmanifest$|icon$|apple-icon$|icons/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
}

import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import type { Database } from './lib/database.types'

/** Rotas abertas sem sessão. */
const PUBLIC_PATHS = [
  '/login',
  '/cadastro',
  '/recuperar-senha',
  '/redefinir-senha',
  // Vitrine do design system; em produção a página responde 404.
  ...(process.env.NODE_ENV === 'production' ? [] : ['/ui']),
]
/** Com sessão, estas mandam para o Dashboard. */
const GUEST_ONLY_PATHS = ['/login', '/cadastro']

const matches = (pathname: string, paths: string[]) => paths.some((p) => pathname === p || pathname.startsWith(`${p}/`))

/** Renova a sessão do Supabase (cookies) e protege as rotas do app. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          for (const { name, value } of toSet) request.cookies.set(name, value)
          response = NextResponse.next({ request })
          for (const { name, value, options } of toSet) response.cookies.set(name, value, options)
        },
      },
    },
  )

  // Valida o JWT (e renova se preciso); nada entre o client e esta chamada.
  const { data } = await supabase.auth.getClaims()
  const signedIn = Boolean(data?.claims)
  const { pathname, search } = request.nextUrl

  const redirect = (to: URL) => {
    const res = NextResponse.redirect(to)
    // Leva junto os cookies da sessão renovada.
    for (const cookie of response.cookies.getAll()) res.cookies.set(cookie)
    return res
  }

  if (!signedIn && !matches(pathname, PUBLIC_PATHS)) {
    const to = new URL('/login', request.url)
    to.searchParams.set('next', `${pathname}${search}`)
    return redirect(to)
  }
  if (signedIn && matches(pathname, GUEST_ONLY_PATHS)) {
    return redirect(new URL('/', request.url))
  }
  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
}

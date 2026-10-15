import 'server-only'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import type { TypedSupabaseClient } from './supabase-browser'
import type { Database } from './database.types'

/** Cliente do servidor (Server Components, Route Handlers, Server Actions), com a sessão nos cookies. */
export async function getSupabaseServer(): Promise<TypedSupabaseClient> {
  const cookieStore = await cookies()
  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (toSet) => {
          try {
            for (const { name, value, options } of toSet) cookieStore.set(name, value, options)
          } catch {
            // Server Component não grava cookie; o proxy renova a sessão.
          }
        },
      },
    },
  )
}

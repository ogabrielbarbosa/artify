import { writeActingCookie } from './acting-cookie'
import { setActingCompany } from './api'
import { getSupabaseBrowser } from './supabase-browser'

/** Sai da conta: encerra a sessão, esquece a company atuante e recarrega em /login (limpa os caches). */
export async function signOut(): Promise<void> {
  await getSupabaseBrowser().auth.signOut()
  writeActingCookie(null)
  setActingCompany(null)
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign('/login')
}

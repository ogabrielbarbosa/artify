import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Platform } from './messages'

/** O pedaço do `chrome.storage.local` que a sessão usa. */
export type KeyValueStorage = {
  get: (key: string) => Promise<Record<string, unknown>>
  set: (items: Record<string, unknown>) => Promise<void>
  remove: (key: string) => Promise<void>
}

const COMPANY_KEY = 'autor:companyId'

/**
 * Sessão própria da extensão (supabase-js com o storage da extensão). Nasce de um magic link de uso único
 * entregue pelo web e se renova sozinha; nunca divide o refresh token com o site.
 */
export function createSession(opts: { supabaseUrl: string; anonKey: string; storage: KeyValueStorage }) {
  const { storage } = opts
  const supabase: SupabaseClient = createClient(opts.supabaseUrl, opts.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storage: {
        getItem: async (key) => {
          const v = (await storage.get(key))[key]
          return typeof v === 'string' ? v : null
        },
        setItem: (key, value) => storage.set({ [key]: value }),
        removeItem: (key) => storage.remove(key),
      },
    },
  })

  return {
    async connect(tokenHash: string, companyId: string) {
      const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' })
      if (error || !data.session) throw error ?? new Error('verifyOtp sem sessão')
      await storage.set({ [COMPANY_KEY]: companyId })
    },
    async signOut() {
      // Só a sessão da extensão: o site continua logado.
      await supabase.auth.signOut({ scope: 'local' })
      await storage.remove(COMPANY_KEY)
    },
    async accessToken(): Promise<string | null> {
      const { data } = await supabase.auth.getSession()
      return data.session?.access_token ?? null
    },
    async refresh(): Promise<string | null> {
      const { data, error } = await supabase.auth.refreshSession()
      return error ? null : (data.session?.access_token ?? null)
    },
    async companyId(): Promise<string | null> {
      const v = (await storage.get(COMPANY_KEY))[COMPANY_KEY]
      return typeof v === 'string' ? v : null
    },
    async setCompanyId(companyId: string | null) {
      if (companyId) await storage.set({ [COMPANY_KEY]: companyId })
      else await storage.remove(COMPANY_KEY)
    },
    /** Handles `rival` da company na rede. A RLS é teto, não filtro: filtra pela company (o superadmin vê todas). */
    async listRivals(platform: Platform, companyId: string): Promise<string[]> {
      const { data, error } = await supabase
        .from('account')
        .select('handle')
        .eq('company_id', companyId)
        .eq('platform', platform)
        .eq('kind', 'rival')
      if (error) throw error
      return (data ?? []).map((r: { handle: string }) => r.handle)
    },
  }
}

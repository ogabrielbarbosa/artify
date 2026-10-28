import { browser } from 'wxt/browser'
import { createInternalHandler, handleExternal } from '../src/background/handlers'
import { API_URL, SUPABASE_ANON_KEY, SUPABASE_URL, WEB_URL } from '../src/config'
import { createApi } from '../src/lib/api'
import type { Msg } from '../src/lib/messages'
import { createSession } from '../src/lib/session'

export default defineBackground(() => {
  const session = createSession({
    supabaseUrl: SUPABASE_URL,
    anonKey: SUPABASE_ANON_KEY,
    storage: {
      get: (key) => browser.storage.local.get(key),
      set: (items) => browser.storage.local.set(items),
      remove: (key) => browser.storage.local.remove(key),
    },
  })
  const api = createApi({
    apiUrl: API_URL,
    fetch: (url, init) => fetch(url, init),
    getToken: () => session.accessToken(),
    refresh: () => session.refresh(),
    getCompanyId: () => session.companyId(),
    resetCompany: () => session.setCompanyId(null),
  })
  const deps = {
    allowedWebOrigins: [new URL(WEB_URL).origin],
    connect: (tokenHash: string, companyId: string) => session.connect(tokenHash, companyId),
    signOut: () => session.signOut(),
    setCompany: (companyId: string) => session.setCompanyId(companyId),
    openLogin: async () => {
      await browser.tabs.create({ url: `${WEB_URL}/extensao/conectar?ext=${browser.runtime.id}` })
    },
    listRivals: async (platform: 'instagram' | 'linkedin') => {
      // Sem company guardada (voltou para a própria), pergunta à api qual é.
      const companyId = (await session.companyId()) ?? (await api.me())?.companyId
      if (!companyId) throw new Error('sem sessão')
      return session.listRivals(platform, companyId)
    },
    api,
    now: () => Date.now(),
  }
  const handleInternal = createInternalHandler(deps)

  browser.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
    const origin = sender.origin ?? (sender.url ? new URL(sender.url).origin : undefined)
    void handleExternal(msg, origin, deps).then(sendResponse)
    return true
  })
  browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    // Só a própria extensão (content scripts e popup) chega aqui.
    if (sender.id !== browser.runtime.id) return false
    void handleInternal(msg as Msg).then(sendResponse)
    return true
  })
})

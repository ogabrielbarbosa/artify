import type { Api } from '../lib/api'
import type { AddResult, Existing, Msg, Platform, Status } from '../lib/messages'

export type HandlerDeps = {
  /** Origens do app web que podem entregar o link (`externally_connectable` já filtra; aqui é a segunda trava). */
  allowedWebOrigins: string[]
  connect: (tokenHash: string, companyId: string) => Promise<void>
  signOut: () => Promise<void>
  setCompany: (companyId: string) => Promise<void>
  openLogin: () => Promise<void>
  /** Handles dos perfis de inspiração da company na rede (leitura pelo Supabase, com a RLS). */
  listRivals: (platform: Platform) => Promise<string[]>
  api: Api
  now: () => number
}

const CACHE_MS = 60_000

/** Mensagem do app web: troca o magic link de uso único por uma sessão própria da extensão. */
export async function handleExternal(
  msg: unknown,
  senderOrigin: string | undefined,
  deps: HandlerDeps,
): Promise<{ ok: boolean; error?: string }> {
  if (!senderOrigin || !deps.allowedWebOrigins.includes(senderOrigin)) return { ok: false, error: 'forbidden' }
  const m = msg as { type?: unknown; tokenHash?: unknown; companyId?: unknown } | null
  if (m?.type !== 'autor:connect' || typeof m.tokenHash !== 'string' || typeof m.companyId !== 'string') {
    return { ok: false, error: 'invalid' }
  }
  try {
    await deps.connect(m.tokenHash, m.companyId)
    return { ok: true }
  } catch {
    return { ok: false, error: 'connect_failed' }
  }
}

/** Mensagens dos content scripts e do popup. Os handles já adicionados ficam 60 s em cache por rede. */
export function createInternalHandler(deps: HandlerDeps) {
  const cache = new Map<Platform, { at: number; handles: string[] }>()

  return async (msg: Msg): Promise<Status | Existing | AddResult | { ok: true }> => {
    switch (msg.type) {
      case 'status': {
        const me = await deps.api.me()
        return me ? { signedIn: true, ...me } : { signedIn: false }
      }
      case 'existing': {
        const hit = cache.get(msg.platform)
        if (hit && deps.now() - hit.at < CACHE_MS) return { handles: hit.handles }
        try {
          const handles = await deps.listRivals(msg.platform)
          cache.set(msg.platform, { at: deps.now(), handles })
          return { handles }
        } catch {
          return { handles: [] }
        }
      }
      case 'add': {
        const res = await deps.api.addInspiration(msg.input, msg.displayName)
        if (res.ok) cache.clear()
        return res
      }
      case 'login':
        await deps.openLogin()
        return { ok: true }
      case 'signOut':
        cache.clear()
        await deps.signOut()
        return { ok: true }
      case 'setCompany':
        cache.clear()
        await deps.setCompany(msg.companyId)
        return { ok: true }
    }
  }
}

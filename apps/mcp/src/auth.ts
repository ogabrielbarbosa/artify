import type { SupabaseClient } from '@supabase/supabase-js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Quem chama o `/mcp`: o usuário (`sub`) e o cliente OAuth (`client_id`) do token. */
export type McpAuth = { userId: string; clientId: string; clientName: string | null }

/** Nome do cliente OAuth (`client_name` do registro) a partir do próprio token; `null` se não achar. */
export type ClientNameLookup = (accessToken: string, clientId: string) => Promise<string | null>

const bearer = (authorization: string | undefined) => /^Bearer\s+(\S+)$/i.exec(authorization ?? '')?.[1]

/**
 * Valida o JWT do Supabase (`getClaims`: assinatura, `exp`) e exige `sub` uuid e
 * `client_id`: só token emitido para um cliente OAuth entra no MCP; o token de
 * sessão do web (sem `client_id`) não. Depois confere a sessão no Auth
 * (`isActive`), para que revogar a concessão corte o acesso sem esperar o `exp`.
 * Qualquer falha → `null` (o app responde 401).
 */
export async function verifyMcpToken(
  supabase: SupabaseClient,
  authorization: string | undefined,
  isActive: SessionCheck,
  lookupName?: ClientNameLookup,
): Promise<McpAuth | null> {
  const token = bearer(authorization)
  if (!token) return null
  let claims: Record<string, unknown>
  try {
    const { data, error } = await supabase.auth.getClaims(token)
    if (error || !data) return null
    claims = data.claims
  } catch {
    return null
  }
  const { sub, client_id: clientId } = claims
  if (typeof sub !== 'string' || !UUID.test(sub)) return null
  if (typeof clientId !== 'string' || !clientId) return null
  if (!(await isActive(token))) return null
  const clientName = lookupName ? await lookupName(token, clientId).catch(() => null) : null
  return { userId: sub.toLowerCase(), clientId, clientName }
}

/**
 * Lê o `client_name` pelas concessões do próprio usuário
 * (`GET /auth/v1/user/oauth/grants`, a API por trás de `auth.oauth.listGrants`),
 * autenticado com o token OAuth da requisição: sem chave de serviço. O nome é
 * do cliente, não do usuário, então fica em cache por `client_id` (10 min),
 * inclusive o "não achou" (falha do Auth não), com no máximo `maxEntries` clientes (sai o mais antigo).
 */
export function grantsClientName(
  supabaseUrl: string,
  anonKey: string,
  { ttlMs = 10 * 60_000, maxEntries = 500 }: { ttlMs?: number; maxEntries?: number } = {},
): ClientNameLookup {
  const cache = new Map<string, { name: string | null; until: number }>()
  const remember = (clientId: string, name: string | null) => {
    cache.delete(clientId)
    if (cache.size >= maxEntries) cache.delete(cache.keys().next().value!)
    cache.set(clientId, { name, until: Date.now() + ttlMs })
    return name
  }
  return async (accessToken, clientId) => {
    const hit = cache.get(clientId)
    if (hit && hit.until > Date.now()) {
      // Reinsere: o Map guarda a ordem, e quem é usado fica por último (LRU simples).
      cache.delete(clientId)
      cache.set(clientId, hit)
      return hit.name
    }
    const res = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user/oauth/grants`, {
      headers: { apikey: anonKey, authorization: `Bearer ${accessToken}` },
    })
    // Falha do Auth não entra no cache (pode ser passageira); "sem concessão para o cliente" entra.
    if (!res.ok) return null
    const grants = (await res.json()) as { client?: { id?: string; name?: string | null } }[]
    return remember(clientId, grants.find((g) => g.client?.id === clientId)?.client?.name?.trim() || null)
  }
}

/** Diz se a sessão por trás do token ainda existe no Auth (concessão não revogada). */
export type SessionCheck = (accessToken: string) => Promise<boolean>

/**
 * Confere a sessão no Auth (`GET /auth/v1/user`, via `auth.getUser(token)`):
 * revogar a concessão apaga a sessão do cliente OAuth e o Auth passa a recusar
 * o token, que o `getClaims` (só assinatura e `exp`) ainda aceitaria até expirar.
 * Guarda só o "válido", por token, por `ttlMs` (≤ 60 s: é o atraso máximo para
 * a revogação valer), com no máximo `maxEntries` tokens (sai o mais antigo).
 * Recusa e falha do Auth não entram no cache.
 */
export function activeSession(
  supabase: Pick<SupabaseClient, 'auth'>,
  { ttlMs = 60_000, maxEntries = 1000, now = Date.now }: { ttlMs?: number; maxEntries?: number; now?: () => number } = {},
): SessionCheck {
  const ttl = Math.min(ttlMs, 60_000)
  const until = new Map<string, number>()
  return async (accessToken) => {
    const hit = until.get(accessToken)
    if (hit !== undefined && hit > now()) return true
    until.delete(accessToken)
    try {
      const { data, error } = await supabase.auth.getUser(accessToken)
      if (error || !data.user) return false
    } catch {
      return false
    }
    if (until.size >= maxEntries) until.delete(until.keys().next().value!)
    until.set(accessToken, now() + ttl)
    return true
  }
}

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
 * sessão do web (sem `client_id`) não. Qualquer falha → `null` (o app responde 401).
 */
export async function verifyMcpToken(
  supabase: SupabaseClient,
  authorization: string | undefined,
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
  const clientName = lookupName ? await lookupName(token, clientId).catch(() => null) : null
  return { userId: sub.toLowerCase(), clientId, clientName }
}

/**
 * Lê o `client_name` pelas concessões do próprio usuário
 * (`GET /auth/v1/user/oauth/grants`, a API por trás de `auth.oauth.listGrants`),
 * autenticado com o token OAuth da requisição: sem chave de serviço. O nome é
 * do cliente, não do usuário, então fica em cache por `client_id` (10 min).
 */
export function grantsClientName(supabaseUrl: string, anonKey: string, ttlMs = 10 * 60_000): ClientNameLookup {
  const cache = new Map<string, { name: string | null; until: number }>()
  return async (accessToken, clientId) => {
    const hit = cache.get(clientId)
    if (hit && hit.until > Date.now()) return hit.name
    const res = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user/oauth/grants`, {
      headers: { apikey: anonKey, authorization: `Bearer ${accessToken}` },
    })
    if (!res.ok) return null
    const grants = (await res.json()) as { client?: { id?: string; name?: string | null } }[]
    const name = grants.find((g) => g.client?.id === clientId)?.client?.name?.trim() || null
    cache.set(clientId, { name, until: Date.now() + ttlMs })
    return name
  }
}

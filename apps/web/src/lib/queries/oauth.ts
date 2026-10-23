'use client'

import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query'
import { getSupabaseBrowser } from '../supabase-browser'

/** Um assistente com acesso à conta: concessão OAuth do Supabase + último uso no `mcp_audit_log`. */
export type ConnectedApp = {
  clientId: string
  /** `client_name` do registro do cliente OAuth (pode faltar). */
  clientName: string | null
  grantedAt: string
  lastUsedAt: string | null
}

const grantsKey = (userId: string) => ['oauth-grants', userId] as const

/**
 * Apps conectados do usuário logado. As concessões vêm da API de grants do
 * Supabase Auth (`auth.oauth.listGrants`, com a sessão do próprio usuário); o
 * último uso, da auditoria do MCP: a concessão é da pessoa, não da company, então
 * o filtro é `profile_id` (a RLS deixa o superadmin ler linhas de outros usuários).
 */
export function useConnectedApps(userId: string): UseQueryResult<ConnectedApp[]> {
  return useQuery({
    queryKey: grantsKey(userId),
    queryFn: async () => {
      const supabase = getSupabaseBrowser()
      const { data, error } = await supabase.auth.oauth.listGrants()
      if (error) throw error
      // Mais recente primeiro.
      const grants = [...(data ?? [])].sort((a, z) => z.granted_at.localeCompare(a.granted_at))
      if (!grants.length) return []
      // Último uso de todos os clientes numa consulta só; a primeira linha de cada `client_id` é a mais recente.
      const { data: rows, error: auditError } = await supabase
        .from('mcp_audit_log')
        .select('client_id, created_at')
        .eq('profile_id', userId)
        .in(
          'client_id',
          grants.map((g) => g.client.id),
        )
        .order('created_at', { ascending: false })
      if (auditError) throw auditError
      const lastUse = new Map<string, string>()
      for (const r of rows ?? []) if (r.client_id && !lastUse.has(r.client_id)) lastUse.set(r.client_id, r.created_at)
      return grants.map(
        (g): ConnectedApp => ({
          clientId: g.client.id,
          clientName: g.client.name?.trim() || null,
          grantedAt: g.granted_at,
          lastUsedAt: lastUse.get(g.client.id) ?? null,
        }),
      )
    },
  })
}

/**
 * Revoga a concessão de um cliente (`auth.oauth.revokeGrant`, sessão do usuário):
 * o Auth apaga as sessões e os refresh tokens daquele cliente.
 */
export function useRevokeGrant(userId: string): UseMutationResult<void, Error, string> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (clientId: string) => {
      const { error } = await getSupabaseBrowser().auth.oauth.revokeGrant({ clientId })
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: grantsKey(userId) }),
  })
}

// B — status do assistente no onboarding (passo 8) e no checklist da home -----------------------

export type AssistantStatus =
  | { state: 'waiting' }
  | { state: 'authorized' }
  | { state: 'connected'; firstCallAt: string }

export const assistantStatusKey = (userId: string) => ['assistant-status', userId] as const

/**
 * Assistente conectado? Concessão OAuth (`listGrants`) e a primeira linha da pessoa no `mcp_audit_log`
 * (`profile_id`: a concessão é da pessoa). Consulta a cada 5 s até a primeira chamada chegar.
 */
export function useAssistantStatus(
  userId: string,
  opts: { enabled?: boolean; poll?: boolean } = {},
): UseQueryResult<AssistantStatus> {
  const { enabled = true, poll = true } = opts
  return useQuery({
    queryKey: assistantStatusKey(userId),
    queryFn: async (): Promise<AssistantStatus> => {
      const supabase = getSupabaseBrowser()
      const { data: rows, error: auditError } = await supabase
        .from('mcp_audit_log')
        .select('created_at')
        .eq('profile_id', userId)
        .order('created_at', { ascending: true })
        .limit(1)
      if (auditError) throw auditError
      const first = rows?.[0]?.created_at
      if (first) return { state: 'connected', firstCallAt: first }
      const { data, error } = await supabase.auth.oauth.listGrants()
      if (error) throw error
      return (data ?? []).length > 0 ? { state: 'authorized' } : { state: 'waiting' }
    },
    enabled: Boolean(userId) && enabled,
    // Só o passo 8 do onboarding espera a primeira chamada; a home lê uma vez.
    refetchInterval: (q) => (poll && q.state.data?.state !== 'connected' ? 5000 : false),
  })
}

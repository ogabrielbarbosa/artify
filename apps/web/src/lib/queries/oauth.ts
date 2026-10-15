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
      return Promise.all(
        grants.map(async (g): Promise<ConnectedApp> => {
          const { data: rows, error: auditError } = await supabase
            .from('mcp_audit_log')
            .select('created_at')
            .eq('profile_id', userId)
            .eq('client_id', g.client.id)
            .order('created_at', { ascending: false })
            .limit(1)
          if (auditError) throw auditError
          return {
            clientId: g.client.id,
            clientName: g.client.name?.trim() || null,
            grantedAt: g.granted_at,
            lastUsedAt: rows?.[0]?.created_at ?? null,
          }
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

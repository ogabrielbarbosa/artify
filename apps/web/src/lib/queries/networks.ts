'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '../api'
import type { Platform } from '../platform'
import { getSupabaseBrowser } from '../supabase-browser'

/** Conexão oficial (view `platform_connection_public`, sem segredo). */
export type NetworkConnection = {
  id: string
  platform: Platform
  account_id: string | null
  username: string | null
  display_name: string | null
  status: 'active' | 'expired' | 'revoked' | 'error'
  expires_at: string | null
  last_error: string | null
  expiring_soon: boolean
  can_publish: boolean
  can_read_insights: boolean
  can_manage_comments: boolean
  connected_by_name: string | null
  connected_at: string
  /** LinkedIn só com o botão: foto do OAuth e a busca do perfil (conexão sem conta). */
  picture_url: string | null
  profile_status: 'searching' | 'matched' | 'needs_confirmation' | null
  profile_candidates: LinkedInCandidate[] | null
}

/** Perfil que a busca por nome achou (o "É um destes?"). */
export type LinkedInCandidate = { handle: string; name: string; headline: string | null; location: string | null; photo: string | null }

export type Availability = { instagram: boolean; linkedin: boolean; media: boolean }
export type OwnAccountLite = { id: string; platform: Platform; handle: string; display_name: string | null }
/** Volta do OAuth: lista fechada na api. */
export type ReturnTo = '/conexoes' | `/onboarding${'' | `?passo=${number}`}`

export const networksKey = (companyId: string) => ['networks', companyId] as const

export function useAvailability() {
  return useQuery({
    queryKey: ['networks', 'availability'],
    queryFn: () => apiFetch<Availability>('/v1/connections/availability'),
    staleTime: 5 * 60_000,
  })
}

/** Conexões, contas próprias e agendados por rede da company do workspace. */
export function useNetworks(companyId: string) {
  return useQuery({
    queryKey: networksKey(companyId),
    queryFn: async () => {
      const sb = getSupabaseBrowser()
      const [conns, accounts, scheduled] = await Promise.all([
        sb
          .from('platform_connection_public')
          .select(
            'id, platform, account_id, username, display_name, status, expires_at, last_error, expiring_soon, can_publish, can_read_insights, can_manage_comments, connected_by_name, connected_at, picture_url, profile_status, profile_candidates',
          )
          .eq('company_id', companyId),
        sb.from('account').select('id, platform, handle, display_name').eq('company_id', companyId).eq('kind', 'own'),
        sb.from('pipeline_card').select('platform').eq('company_id', companyId).eq('publish_status', 'scheduled'),
      ])
      if (conns.error) throw conns.error
      if (accounts.error) throw accounts.error
      if (scheduled.error) throw scheduled.error
      const count = (p: Platform) => (scheduled.data ?? []).filter((r) => r.platform === p).length
      return {
        connections: (conns.data ?? []) as unknown as NetworkConnection[],
        ownAccounts: (accounts.data ?? []) as OwnAccountLite[],
        scheduled: { instagram: count('instagram'), linkedin: count('linkedin') } as Record<Platform, number>,
      }
    },
    enabled: Boolean(companyId),
    // Enquanto o worker procura o perfil do LinkedIn, o cartão se atualiza sozinho.
    refetchInterval: (q) => (q.state.data?.connections.some((c) => c.profile_status === 'searching') ? 5000 : false),
  })
}

/** "É um destes?": liga o perfil do LinkedIn escolhido (handle) ou colado (link). */
export function useConfirmLinkedInProfile(companyId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { handle?: string; profileUrl?: string }) =>
      apiFetch<{ accountId: string }>('/v1/connections/linkedin/profile', { method: 'POST', json: body }),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: networksKey(companyId) }),
        qc.invalidateQueries({ queryKey: ['accounts'] }),
        qc.invalidateQueries({ queryKey: ['me'] }),
      ]),
  })
}

/** Onde a aba guarda o nonce do OAuth até a volta da rede (só este navegador conclui). */
export const NONCE_KEY = 'autorai_oauth_nonce'
/** De onde a aba começou o OAuth: a volta com erro mostra o motivo ali (sem conta própria, /conexoes cai no onboarding). */
export const RETURN_KEY = 'autorai_oauth_return'

/** Caminhos de volta aceitos pela api (lista fechada). */
export const isReturnTo = (v: string | null): v is ReturnTo => v !== null && /^(\/conexoes|\/onboarding(\?passo=\d{1,2})?)$/.test(v)

/**
 * Começa o OAuth: a api devolve a URL de autorização da rede e o nonce, que fica
 * no `sessionStorage` desta aba até a página de retorno concluir. Uma cópia vai para o
 * `localStorage`: no app instalado (PWA) a rede pode devolver numa janela do navegador, que não
 * vê o `sessionStorage` do app (o nonce continua preso a este navegador).
 */
export async function startConnection(platform: Platform, returnTo: ReturnTo = '/conexoes'): Promise<void> {
  const { authorizeUrl, nonce } = await apiFetch<{ authorizeUrl: string; nonce: string }>(`/v1/connections/${platform}/start`, {
    method: 'POST',
    json: { returnTo },
  })
  try {
    for (const storage of [sessionStorage, localStorage]) {
      storage.setItem(NONCE_KEY, nonce)
      storage.setItem(RETURN_KEY, returnTo)
    }
  } catch {
    // Sem storage (aba privada restrita): a volta cai em "link venceu".
  }
  window.location.assign(authorizeUrl)
}

export function useDisconnect(companyId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (platform: Platform) =>
      apiFetch<{ disconnected: boolean; scheduledCards: number }>(`/v1/connections/${platform}`, { method: 'DELETE' }),
    onSettled: () => qc.invalidateQueries({ queryKey: networksKey(companyId) }),
  })
}

/** `?motivo=` da volta do OAuth em texto para a pessoa. */
export const CONNECTION_ERRORS: Record<string, string> = {
  access_denied: 'Você cancelou a conexão.',
  state_invalid: 'O link de conexão venceu ou foi aberto em outro navegador. Tente de novo.',
  other_window:
    'O link de conexão venceu ou voltou numa janela diferente da que começou (como o app instalado). Abra o autor.ai no navegador e conecte de novo por lá.',
  forbidden: 'Você não tem acesso a este workspace.',
  exchange_failed: 'A rede recusou a conexão. Tente de novo.',
  not_professional:
    'O Instagram precisa ser uma conta profissional (Empresa ou Criador de conteúdo). No app do Instagram: Configurações → Tipo de conta e ferramentas → Mudar para conta profissional.',
  account_in_use: 'Essa conta já está conectada em outro workspace. Desconecte lá ou peça acesso a ele.',
  own_account_required: 'Informe o link do seu perfil do LinkedIn para conectar.',
  invalid_handle: 'Esse link não é de um perfil do LinkedIn. Cole linkedin.com/in/seu-nome.',
  own_exists: 'Seu LinkedIn aqui é outro perfil. Conecte com o perfil que está em Minhas redes.',
  account_exists: 'Esse perfil já está em Inspiração; remova de lá antes de conectar como seu.',
  not_configured: 'Conexão indisponível neste ambiente.',
  internal: 'Algo deu errado ao conectar. Tente de novo.',
}

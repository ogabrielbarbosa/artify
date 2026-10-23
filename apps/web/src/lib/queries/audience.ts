'use client'

import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query'
import { useEffect, useId } from 'react'
import { apiFetch } from '../api'
import { getSupabaseBrowser } from '../supabase-browser'
import { useWorkspace } from '../workspace'

/** E — perguntas do público (comentários do Instagram agrupados pelos workers). */
export type AudienceKind = 'question' | 'request' | 'objection' | 'praise'
export type AudienceStatus = 'open' | 'used' | 'dismissed'
export type AudienceFilter = 'open' | 'used' | 'dismissed' | 'praise'
export type AudienceExample = { comment_id: string; post_id: string | null; excerpt: string; like_count: number }
export type AudienceQuestion = {
  id: string
  text: string
  kind: AudienceKind
  mentions: number
  likes: number
  last_seen: string
  status: AudienceStatus
  used_card_id: string | null
  examples: AudienceExample[]
}
export type AudienceState = {
  connected: boolean
  hasCommentsScope: boolean
  lastCollectedAt: string | null
  activeJobId: string | null
}

export const audienceKey = (companyId: string) => ['audience', companyId] as const

/** Abertas/Usadas/Descartadas sem elogios; "Elogios" = os `praise` abertos. */
export function useAudienceQuestions(companyId: string, filter: AudienceFilter): UseQueryResult<AudienceQuestion[]> {
  return useQuery({
    queryKey: [...audienceKey(companyId), 'questions', filter],
    queryFn: async () => {
      let q = getSupabaseBrowser()
        .from('audience_question')
        .select('id, text, kind, mentions, likes, last_seen, status, used_card_id, examples')
        .eq('company_id', companyId)
      q = filter === 'praise' ? q.eq('kind', 'praise').eq('status', 'open') : q.eq('status', filter).in('kind', ['question', 'request', 'objection'])
      const { data, error } = await q.order('mentions', { ascending: false }).order('last_seen', { ascending: false }).limit(50)
      if (error) throw error
      return (data ?? []) as AudienceQuestion[]
    },
    enabled: Boolean(companyId),
  })
}

/** Conexão do Instagram (escopo de comentários), última leitura e leitura em andamento. */
export function useAudienceState(companyId: string): UseQueryResult<AudienceState> {
  return useQuery({
    queryKey: [...audienceKey(companyId), 'state'],
    queryFn: async () => {
      const supabase = getSupabaseBrowser()
      const [conn, last, active] = await Promise.all([
        supabase.from('platform_connection_public').select('status, can_manage_comments').eq('company_id', companyId).eq('platform', 'instagram').limit(1),
        supabase
          .from('job')
          .select('finished_at')
          .eq('company_id', companyId)
          .eq('kind', 'collect_comments')
          .eq('status', 'succeeded')
          .order('finished_at', { ascending: false })
          .limit(1),
        supabase.from('job').select('id').eq('company_id', companyId).eq('kind', 'collect_comments').in('status', ['queued', 'running']).limit(1),
      ])
      for (const r of [conn, last, active]) if (r.error) throw r.error
      const c = (conn.data ?? [])[0] as { status: string; can_manage_comments: boolean | null } | undefined
      return {
        connected: c?.status === 'active',
        hasCommentsScope: c?.can_manage_comments === true,
        lastCollectedAt: ((last.data ?? [])[0] as { finished_at: string | null } | undefined)?.finished_at ?? null,
        activeJobId: ((active.data ?? [])[0] as { id: string } | undefined)?.id ?? null,
      }
    },
    enabled: Boolean(companyId),
  })
}

export function useUpdateAudienceQuestion(): UseMutationResult<unknown, Error, { id: string; status: AudienceStatus; cardId?: string }> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status, cardId }) =>
      apiFetch(`/v1/audience-questions/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        companyId,
        json: cardId ? { status, cardId } : { status },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: audienceKey(companyId) }),
  })
}

/** "Ler comentários agora": `POST /v1/audience-questions/collect` (já na fila → o mesmo job). */
export function useCollectComments(): UseMutationResult<{ jobId: string }, Error, void> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => apiFetch<{ jobId: string }>('/v1/audience-questions/collect', { method: 'POST', companyId }),
    onSuccess: ({ jobId }) => {
      qc.setQueryData<AudienceState>([...audienceKey(companyId), 'state'], (prev) => (prev ? { ...prev, activeJobId: jobId } : prev))
    },
  })
}

/** Realtime dos jobs `collect_comments` da company: terminou, relê as perguntas e o estado. */
export function useAudienceRealtime(companyId: string): void {
  const qc = useQueryClient()
  const instance = useId()
  useEffect(() => {
    if (!companyId) return
    const refresh = () => void qc.invalidateQueries({ queryKey: audienceKey(companyId) })
    const supabase = getSupabaseBrowser()
    const channel = supabase
      .channel(`audience:${companyId}:${instance}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'job', filter: `company_id=eq.${companyId}` },
        (payload: { new: { kind?: string } }) => {
          if (payload.new?.kind === 'collect_comments') refresh()
        },
      )
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [companyId, qc, instance])
}

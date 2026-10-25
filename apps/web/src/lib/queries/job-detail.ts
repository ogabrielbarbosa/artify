'use client'

import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query'
import { apiFetch, type ApiError } from '../api'
import type { Json } from '../database.types'
import type { JobItemFate } from '../job-items'
import type { AnalysisStatus, JobKind, JobStatus, Origin } from '../labels'
import { getSupabaseBrowser } from '../supabase-browser'
import { useWorkspace } from '../workspace'
import { jobHistoryKey } from './connections'
import { activeJobsKey } from './jobs'

/** I — detalhe de uma coleta: o job com o @ da conta. */
export type JobDetail = {
  id: string
  kind: JobKind
  status: JobStatus
  progress: number
  total: number | null
  error: string | null
  origin: Origin
  origin_detail: string | null
  account_id: string | null
  created_at: string
  started_at: string | null
  finished_at: string | null
  canceled_at: string | null
  account: { handle: string } | null
}

/** Item da coleta, com o post gravado (quando há) para a análise. */
export type JobItemRow = {
  id: string
  position: number
  external_id: string | null
  fate: JobItemFate
  raw: Json
  source: 'apify' | 'official'
  created_at: string
  post: {
    id: string
    thumbnail_url: string | null
    caption: string | null
    url: string | null
    analysis_status: AnalysisStatus
    analysis_error: string | null
  } | null
}

export const jobDetailKey = (companyId: string, id: string) => ['jobs', 'detail', companyId, id] as const
export const jobItemsKey = (companyId: string, id: string) => ['jobs', 'items', companyId, id] as const

async function fetchJob(companyId: string, id: string): Promise<JobDetail | null> {
  const { data, error } = await getSupabaseBrowser()
    .from('job')
    .select(
      'id, kind, status, progress, total, error, origin, origin_detail, account_id, created_at, started_at, finished_at, ' +
        'canceled_at, account:account!job_company_id_account_id_fkey(handle)',
    )
    // RLS é teto, não filtro: o superadmin enxerga todas as companies.
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return (data ?? null) as unknown as JobDetail | null
}

async function fetchItems(companyId: string, id: string): Promise<JobItemRow[]> {
  const { data, error } = await getSupabaseBrowser()
    .from('job_item')
    .select(
      'id, position, external_id, fate, raw, source, created_at, ' +
        'post:post!job_item_post_fkey(id, thumbnail_url, caption, url, analysis_status, analysis_error)',
    )
    .eq('company_id', companyId)
    .eq('job_id', id)
    .order('position', { ascending: true })
  if (error) throw error
  return (data ?? []) as unknown as JobItemRow[]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** O job (nulo se não existe na company; id que não é uuid nem consulta). */
export function useJobDetail(companyId: string, id: string): UseQueryResult<JobDetail | null> {
  return useQuery({
    queryKey: jobDetailKey(companyId, id),
    queryFn: () => (UUID.test(id) ? fetchJob(companyId, id) : Promise.resolve(null)),
    enabled: Boolean(companyId),
  })
}

export function useJobItems(companyId: string, id: string, enabled: boolean): UseQueryResult<JobItemRow[]> {
  return useQuery({
    queryKey: jobItemsKey(companyId, id),
    queryFn: () => fetchItems(companyId, id),
    enabled: Boolean(companyId) && enabled,
  })
}

/** `POST /v1/jobs/:id/cancel`; relê o detalhe, os itens, o histórico e os ativos. */
export function useCancelJob(): UseMutationResult<{ id: string; status: 'canceled' }, ApiError, { id: string }> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id }) =>
      apiFetch<{ id: string; status: 'canceled' }>(`/v1/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST', companyId }),
    onSettled: async (_d, _e, { id }) => {
      await Promise.all(
        [jobDetailKey(companyId, id), jobItemsKey(companyId, id), jobHistoryKey(companyId), activeJobsKey(companyId)].map(
          (queryKey) => qc.invalidateQueries({ queryKey }),
        ),
      )
    },
  })
}

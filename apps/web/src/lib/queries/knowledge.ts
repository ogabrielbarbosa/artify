'use client'

import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query'
import { apiFetch, type ApiError } from '../api'
import { getSupabaseBrowser } from '../supabase-browser'
import { useWorkspace } from '../workspace'
import { jobHistoryKey } from './connections'
import { activeJobsKey } from './jobs'

/** Item da base de conhecimento (sem o texto e o embedding, que ficam para o assistente). */
export type KnowledgeItem = {
  id: string
  input: 'url' | 'upload'
  url: string | null
  status: 'processing' | 'ready' | 'failed'
  error: string | null
  kind: 'pdf' | 'html' | null
  title: string | null
  authors: string[]
  year: number | null
  venue: string | null
  abstract: string | null
  no_text: boolean
  file_path: string | null
  created_at: string
}

export const knowledgeKey = (companyId: string) => ['knowledge', companyId] as const

export async function fetchKnowledge(companyId: string): Promise<KnowledgeItem[]> {
  const { data, error } = await getSupabaseBrowser()
    .from('knowledge_item' as never)
    .select('id, input, url, status, error, kind, title, authors, year, venue, abstract, no_text, file_path, created_at')
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw error
  return (data ?? []) as unknown as KnowledgeItem[]
}

export function useKnowledge(companyId: string): UseQueryResult<KnowledgeItem[]> {
  return useQuery({
    queryKey: knowledgeKey(companyId),
    queryFn: () => fetchKnowledge(companyId),
    enabled: Boolean(companyId),
    // Enquanto algum item está sendo lido, confere de novo (o job some da lista quando termina).
    refetchInterval: (q) => (q.state.data?.some((i) => i.status === 'processing') ? 4000 : false),
  })
}

function useKnowledgeMutation<TData, TVars>(
  request: (companyId: string, vars: TVars) => Promise<TData>,
): UseMutationResult<TData, ApiError, TVars> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation<TData, ApiError, TVars>({
    mutationFn: (vars) => request(companyId, vars),
    onSettled: async () => {
      await Promise.all(
        [knowledgeKey(companyId), activeJobsKey(companyId), jobHistoryKey(companyId)].map((queryKey) =>
          qc.invalidateQueries({ queryKey }),
        ),
      )
    },
  })
}

export function useAddKnowledgeLink() {
  return useKnowledgeMutation((companyId, { url }: { url: string }) =>
    apiFetch<{ item: { id: string }; jobId: string }>('/v1/knowledge', { method: 'POST', json: { url }, companyId }),
  )
}

/** PUT do PDF na URL assinada do Storage. */
async function putFile(url: string, file: File): Promise<void> {
  const res = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/pdf', 'x-upsert': 'false' }, body: file })
  if (!res.ok) throw new Error(`upload HTTP ${res.status}`)
}

export function useUploadKnowledgePdf() {
  return useKnowledgeMutation(async (companyId, { file }: { file: File }) => {
    const { item, uploadUrl } = await apiFetch<{ item: { id: string }; uploadUrl: string }>('/v1/knowledge/upload', {
      method: 'POST',
      json: { filename: file.name, bytes: file.size },
      companyId,
    })
    await putFile(uploadUrl, file)
    return apiFetch<{ jobId: string }>(`/v1/knowledge/${encodeURIComponent(item.id)}/complete`, { method: 'POST', companyId })
  })
}

export function useDeleteKnowledge() {
  return useKnowledgeMutation((companyId, { id }: { id: string }) =>
    apiFetch<void>(`/v1/knowledge/${encodeURIComponent(id)}`, { method: 'DELETE', companyId }),
  )
}

/** URL assinada (10 min) do arquivo guardado. */
export function knowledgeFileUrl(companyId: string, id: string): Promise<{ url: string }> {
  return apiFetch<{ url: string }>(`/v1/knowledge/${encodeURIComponent(id)}/file`, { companyId })
}

'use client'

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useId } from 'react'
import type { Tables } from '../database.types'
import type { JobKind, JobStatus } from '../labels'
import { getSupabaseBrowser } from '../supabase-browser'

type Job = Tables<'job'>

/** Job em andamento, com o @ da conta (quando há). */
export type JobRow = Pick<Job, 'id' | 'progress' | 'total' | 'account_id' | 'created_at'> & {
  kind: JobKind
  status: JobStatus
  account: { handle: string } | null
}

const ACTIVE: JobStatus[] = ['queued', 'running']
const isActive = (status: unknown) => ACTIVE.includes(status as JobStatus)

export const activeJobsKey = (companyId: string) => ['jobs', 'active', companyId] as const

async function fetchActiveJobs(companyId: string): Promise<JobRow[]> {
  const { data, error } = await getSupabaseBrowser()
    .from('job')
    .select('id, kind, status, progress, total, account_id, created_at, account:account!job_company_id_account_id_fkey(handle)')
    // RLS é teto, não filtro: o superadmin enxerga todas as companies.
    .eq('company_id', companyId)
    .in('status', ACTIVE)
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as JobRow[]
}

type JobChange = { eventType: string; new: Partial<Job>; old: Partial<Job> }

/** Aplica um evento do Realtime ao cache. Devolve `true` se faltou o @ da conta (refetch). */
function applyChange(qc: QueryClient, companyId: string, change: JobChange): boolean {
  let missingHandle = false
  qc.setQueryData<JobRow[]>(activeJobsKey(companyId), (prev = []) => {
    const id = change.eventType === 'DELETE' ? change.old.id : change.new.id
    if (!id) return prev
    const current = prev.find((j) => j.id === id)
    if (change.eventType === 'DELETE' || !isActive(change.new.status)) return prev.filter((j) => j.id !== id)

    const n = change.new
    const next: JobRow = {
      id,
      kind: n.kind as JobKind,
      status: n.status as JobStatus,
      progress: n.progress ?? 0,
      total: n.total ?? null,
      account_id: n.account_id ?? null,
      created_at: n.created_at ?? current?.created_at ?? new Date().toISOString(),
      account: current && current.account_id === (n.account_id ?? null) ? current.account : null,
    }
    if (next.account_id && !next.account) missingHandle = true
    return current ? prev.map((j) => (j.id === id ? next : j)) : [...prev, next]
  })
  return missingHandle
}

/**
 * Jobs `queued|running` da company, ao vivo: Realtime em `postgres_changes` de `public.job`
 * filtrado por `company_id` (o canal usa o JWT da sessão, então a RLS vale também aqui).
 */
export function useActiveJobs(companyId: string): { jobs: JobRow[] } {
  const qc = useQueryClient()
  // Tópico único por instância: o shell e a tela de Conexões podem escutar ao mesmo tempo.
  const instance = useId()
  const query = useQuery({
    queryKey: activeJobsKey(companyId),
    queryFn: () => fetchActiveJobs(companyId),
    enabled: Boolean(companyId),
  })

  useEffect(() => {
    if (!companyId) return
    const supabase = getSupabaseBrowser()
    const channel = supabase
      .channel(`jobs:${companyId}:${instance}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'job', filter: `company_id=eq.${companyId}` },
        // O Realtime não aplica o filtro de coluna a DELETE (o `old` só traz a PK): aqui ele só
        // remove do cache um id que já esteja na lista desta company, então não vaza nada.
        (payload: JobChange) => {
          if (applyChange(qc, companyId, payload)) void qc.invalidateQueries({ queryKey: activeJobsKey(companyId) })
        },
      )
      // A cada (re)conexão relê a lista: eventos perdidos enquanto o canal esteve fora não voltam.
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') void qc.invalidateQueries({ queryKey: activeJobsKey(companyId) })
      })
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [companyId, qc, instance])

  return { jobs: query.data ?? [] }
}

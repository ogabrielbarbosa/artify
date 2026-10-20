'use client'

import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query'
import { useEffect, useId } from 'react'
import { apiFetch } from '../api'
import { TIME_ZONE } from '../format'
import type { JobStatus, ResearchDecision, ResearchSource } from '../labels'
import { getSupabaseBrowser } from '../supabase-browser'
import { useWorkspace } from '../workspace'
import { activeJobsKey } from './jobs'

/** Uma fonte de uma ideia (um `research_item`). */
export type WebResearchSource = {
  source: ResearchSource
  url: string
  title: string | null
  author: string | null
  metrics: Record<string, number>
}

/** Mesmo formato do `DailyResearch` do `core` (`getDailyResearch`), montado no cliente pelo PostgREST. */
export type WebDailyResearch = {
  date: string
  /** A data pedida, quando não havia run nela e caiu na mais próxima. */
  requested_date: string | null
  run: {
    id: string
    created_at: string
    source_stats: Partial<Record<ResearchSource, { count: number; error?: string }>>
    evaluated_count: number
    skipped_repeats: number
  }
  ideas: {
    id: string
    rank: number
    title: string
    archetypes: number[]
    decision: ResearchDecision
    why: string
    angle: string
    sources: WebResearchSource[]
  }[]
  also_noted: { title: string; skip_reason: string; sources: WebResearchSource[] }[]
  previous_date: string | null
  next_date: string | null
}

export type ResearchJob = { id: string; status: JobStatus; error: string | null; created_at: string }

export const researchKey = (companyId: string) => ['research', companyId] as const

const SP_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })

/** Dia civil em São Paulo (`YYYY-MM-DD`): o "hoje" da pesquisa. */
export const saoPauloToday = (now: Date = new Date()) => SP_DAY.format(now)

type RunRow = {
  id: string
  run_date: string
  created_at: string
  source_stats: WebDailyResearch['run']['source_stats']
  evaluated_count: number
  skipped_repeats: number
  also_noted: { title: string; skip_reason: string; item_ids?: string[] }[] | null
}
type IdeaRow = Omit<WebDailyResearch['ideas'][number], 'sources' | 'decision'> & { decision: string; item_ids: string[] }
type ItemRow = WebResearchSource & { id: string }

const RUN_SELECT = 'id, run_date, created_at, source_stats, evaluated_count, skipped_repeats, also_noted'

/** Lê os `research_item` pedidos (da company) e devolve quem monta as fontes de uma lista de ids. */
async function fetchSources(companyId: string, ids: string[]): Promise<(itemIds: string[]) => WebResearchSource[]> {
  let items: ItemRow[] = []
  if (ids.length) {
    const { data, error } = await getSupabaseBrowser()
      .from('research_item')
      .select('id, source, url, title, author, metrics')
      .eq('company_id', companyId)
      .in('id', ids)
    if (error) throw error
    items = (data ?? []) as ItemRow[]
  }
  const byId = new Map(items.map((i) => [i.id, i]))
  return (itemIds) =>
    itemIds.flatMap((id) => {
      const i = byId.get(id)
      return i ? [{ source: i.source, url: i.url, title: i.title, author: i.author, metrics: i.metrics ?? {} }] : []
    })
}

/** Mesma escolha do `core`: a run mais recente do dia; sem ela, o último dia antes; senão, o primeiro depois. */
async function fetchDailyResearch(companyId: string, date: string | null): Promise<WebDailyResearch | null> {
  const supabase = getSupabaseBrowser()
  const requested = date ?? saoPauloToday()
  // RLS é teto, não filtro: o superadmin enxerga todas as companies.
  const runs = () => supabase.from('research_run').select(RUN_SELECT).eq('company_id', companyId)
  const first = async (q: PromiseLike<{ data: unknown; error: unknown }>): Promise<RunRow | undefined> => {
    const { data, error } = await q
    if (error) throw error
    return ((data ?? []) as RunRow[])[0]
  }

  const row =
    (await first(runs().eq('run_date', requested).order('created_at', { ascending: false }).limit(1))) ??
    (await first(
      runs().lt('run_date', requested).order('run_date', { ascending: false }).order('created_at', { ascending: false }).limit(1),
    )) ??
    (await first(
      runs().gt('run_date', requested).order('run_date', { ascending: true }).order('created_at', { ascending: false }).limit(1),
    ))
  if (!row) return null

  const neighbour = (q: PromiseLike<{ data: unknown; error: unknown }>) => first(q).then((r) => r?.run_date ?? null)
  const [previous, next, ideasRes] = await Promise.all([
    neighbour(runs().lt('run_date', row.run_date).order('run_date', { ascending: false }).limit(1)),
    neighbour(runs().gt('run_date', row.run_date).order('run_date', { ascending: true }).limit(1)),
    supabase
      .from('research_idea')
      .select('id, rank, title, archetypes, decision, why, angle, item_ids')
      .eq('company_id', companyId)
      .eq('run_id', row.id)
      .order('rank', { ascending: true }),
  ])
  if (ideasRes.error) throw ideasRes.error
  const ideas = (ideasRes.data ?? []) as IdeaRow[]
  const alsoNoted = row.also_noted ?? []

  const ids = [...new Set([...ideas.flatMap((i) => i.item_ids), ...alsoNoted.flatMap((n) => n.item_ids ?? [])])]
  const sourcesOf = await fetchSources(companyId, ids)

  return {
    date: row.run_date,
    requested_date: row.run_date === requested ? null : requested,
    run: {
      id: row.id,
      created_at: row.created_at,
      source_stats: row.source_stats ?? {},
      evaluated_count: row.evaluated_count,
      skipped_repeats: row.skipped_repeats,
    },
    ideas: ideas.map(({ item_ids, decision, ...i }) => ({
      ...i,
      decision: decision === 'make' ? 'make' : 'maybe',
      sources: sourcesOf(item_ids),
    })),
    also_noted: alsoNoted.map((n) => ({ title: n.title, skip_reason: n.skip_reason, sources: sourcesOf(n.item_ids ?? []) })),
    previous_date: previous,
    next_date: next,
  }
}

/** Pesquisa de um dia (`null` = hoje em SP, ou o último dia com pesquisa); `null` se a company nunca teve uma. */
export function useDailyResearch(companyId: string, date: string | null): UseQueryResult<WebDailyResearch | null> {
  return useQuery({
    queryKey: [...researchKey(companyId), 'day', date],
    queryFn: () => fetchDailyResearch(companyId, date),
    enabled: Boolean(companyId),
  })
}

/** A ideia que originou um card (`source_research_idea_id`), com as fontes. */
export type WebResearchIdea = Pick<WebDailyResearch['ideas'][number], 'id' | 'title' | 'why' | 'angle' | 'sources'>

async function fetchResearchIdea(companyId: string, ideaId: string): Promise<WebResearchIdea | null> {
  const { data, error } = await getSupabaseBrowser()
    .from('research_idea')
    .select('id, title, why, angle, item_ids')
    .eq('company_id', companyId)
    .eq('id', ideaId)
    .limit(1)
  if (error) throw error
  const row = ((data ?? []) as Pick<IdeaRow, 'id' | 'title' | 'why' | 'angle' | 'item_ids'>[])[0]
  if (!row) return null
  const sourcesOf = await fetchSources(companyId, row.item_ids)
  return { id: row.id, title: row.title, why: row.why, angle: row.angle, sources: sourcesOf(row.item_ids) }
}

/** Ideia da pesquisa do dia de um card (título, porquê, ângulo e links); `null` se foi apagada. */
export function useResearchIdea(companyId: string, ideaId: string | null): UseQueryResult<WebResearchIdea | null> {
  return useQuery({
    queryKey: [...researchKey(companyId), 'idea', ideaId],
    queryFn: () => fetchResearchIdea(companyId, ideaId!),
    enabled: Boolean(companyId && ideaId),
  })
}

/** Último job `research_day` da company (o botão "Pesquisar agora" e o erro da última rodada). */
export function useActiveResearchJob(companyId: string): UseQueryResult<ResearchJob | null> {
  return useQuery({
    queryKey: [...researchKey(companyId), 'job'],
    queryFn: async () => {
      const { data, error } = await getSupabaseBrowser()
        .from('job')
        .select('id, status, error, created_at')
        .eq('company_id', companyId)
        .eq('kind', 'research_day')
        .order('created_at', { ascending: false })
        .limit(1)
      if (error) throw error
      return ((data ?? [])[0] as ResearchJob | undefined) ?? null
    },
    enabled: Boolean(companyId),
  })
}

/**
 * A company tem de onde pesquisar sem nicho? Espelha o `loadResearchContext` dos
 * jobs: conta `own` com bio ou post próprio já analisado com tema.
 */
export function useHasResearchContext(companyId: string): UseQueryResult<boolean> {
  return useQuery({
    queryKey: [...researchKey(companyId), 'context'],
    queryFn: async () => {
      const supabase = getSupabaseBrowser()
      const { data: accounts, error } = await supabase
        .from('account')
        .select('id, bio')
        .eq('company_id', companyId)
        .eq('kind', 'own')
      if (error) throw error
      const own = accounts ?? []
      if (own.some((a) => a.bio?.trim())) return true
      if (own.length === 0) return false
      const { data: posts, error: postsError } = await supabase
        .from('post')
        .select('id, analysis:post_analysis!post_analysis_company_id_post_id_fkey!inner(topic)')
        .eq('company_id', companyId)
        .in('account_id', own.map((a) => a.id))
        .not('analysis.topic', 'is', null)
        .limit(1)
      if (postsError) throw postsError
      return (posts ?? []).length > 0
    },
    enabled: Boolean(companyId),
  })
}

/** "Pesquisar agora": `POST /v1/research/run`. Já com um na fila, a api devolve o mesmo job. */
export function useRunResearch(): UseMutationResult<{ jobId: string; alreadyRunning: boolean }, Error, void> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => apiFetch<{ jobId: string; alreadyRunning: boolean }>('/v1/research/run', { method: 'POST', companyId }),
    onSuccess: ({ jobId }) => {
      // O botão vira "Pesquisando…" na hora; o Realtime do job confirma.
      qc.setQueryData<ResearchJob | null>([...researchKey(companyId), 'job'], (prev) =>
        prev?.id === jobId ? prev : { id: jobId, status: 'queued', error: null, created_at: new Date().toISOString() },
      )
      void qc.invalidateQueries({ queryKey: activeJobsKey(companyId) })
    },
  })
}

/** Realtime de `research_run` e `job` da company: qualquer mudança relê a pesquisa e o job. */
export function useResearchRealtime(companyId: string): void {
  const qc = useQueryClient()
  const instance = useId()
  useEffect(() => {
    if (!companyId) return
    const refresh = () => void qc.invalidateQueries({ queryKey: researchKey(companyId) })
    const filter = `company_id=eq.${companyId}`
    const supabase = getSupabaseBrowser()
    const channel = supabase
      .channel(`research:${companyId}:${instance}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'research_run', filter }, refresh)
      // Só os jobs da pesquisa: as coletas de conta mexem no `job` o tempo todo.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'job', filter }, (payload: { new: { kind?: string } }) => {
        if (payload.new?.kind === 'research_day') refresh()
      })
      // A cada (re)conexão relê: eventos perdidos enquanto o canal esteve fora não voltam.
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') refresh()
      })
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [companyId, qc, instance])
}

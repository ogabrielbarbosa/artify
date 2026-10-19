'use client'

import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { ApiError, apiFetch } from '../api'
import type { Json } from '../database.types'
import type { AccountKind, AccountStatus, JobKind, JobStatus, Origin } from '../labels'
import type { Platform } from '../platform'
import { getSupabaseBrowser } from '../supabase-browser'
import { useWorkspace } from '../workspace'
import { activeJobsKey, type JobRow } from './jobs'
import { pipelineKey } from './pipeline'
import { postsKey, redditPostsKey } from './posts'

/** Último job da conta (ativo ou o mais recente). */
export type AccountJob = {
  id: string
  kind: JobKind
  status: JobStatus
  progress: number
  total: number | null
  error: string | null
  created_at: string
  started_at: string | null
  finished_at: string | null
}

export type AccountListItem = {
  id: string
  platform: Platform
  /** A pessoa dona da conta: o mesmo `creator_id` reúne as contas de cada rede. */
  creator_id: string | null
  handle: string
  kind: AccountKind
  status: AccountStatus
  display_name: string | null
  /** Caminho da foto no bucket `avatars` (vira URL pelo `avatarUrl`). */
  avatar_path: string | null
  bio: string | null
  external_url: string | null
  is_verified: boolean
  category: string | null
  origin: Origin
  origin_detail: string | null
  created_at: string
  last_synced_at: string | null
  /** Seguidores do último `account_snapshot`; nulo enquanto não há coleta (nunca 0 no lugar). */
  followers: number | null
  /** Seguindo, do último snapshot; nulo sem coleta. */
  following: number | null
  /** Posts que o perfil tem no Instagram (último snapshot); `postCount` são os coletados. */
  igPostCount: number | null
  postCount: number
  job: AccountJob | null
  /** Perfil por rede; no LinkedIn: `experience[]`, `education[]`, `location`… (ver `LinkedInProfile`). */
  platform_data: Json
}

/** A pessoa (`creator`): reúne uma conta por rede. */
export type CreatorRow = {
  id: string
  kind: 'own' | 'rival'
  display_name: string
  notes: string | null
  created_at: string
}
export type CreatorWithAccounts = { creator: CreatorRow; accounts: AccountListItem[] }

export type SubredditListItem = {
  id: string
  name: string
  is_active: boolean
  origin: Origin
  origin_detail: string | null
  created_at: string
  postCount: number
}

/** Linha de conta como a api devolve (Drizzle, camelCase). */
export type ApiAccount = { id: string; handle: string; kind: AccountKind; status: AccountStatus; companyId: string }
export type ApiSubreddit = { id: string; name: string; isActive: boolean; companyId: string }
export type ApiCompany = { id: string; name: string; niche: string | null }

export const accountsKey = (companyId: string) => ['accounts', companyId] as const
export const subredditsKey = (companyId: string) => ['subreddits', companyId] as const
export const jobHistoryKey = (companyId: string) => ['jobs', 'history', companyId] as const

const ERROR_MESSAGES: Record<string, string> = {
  invalid_handle: 'Esse @ ou link não parece válido',
  unsupported_platform: 'Só aceitamos perfis do Instagram e do LinkedIn (linkedin.com/in/…)',
  account_exists: 'Essa conta já foi adicionada',
  own_exists: 'Já existe uma conta própria nessa rede. Remova-a antes de cadastrar outra',
  invalid_subreddit: 'Esse subreddit não parece válido',
  subreddit_exists: 'Esse subreddit já foi adicionado',
}

/** Texto da tela para um erro das ações de conexões (código da api → mensagem do mapa). */
export function connectionErrorMessage(err: unknown): string {
  // `own_exists` traz o texto da api (diz qual rede); o resto usa o mapa.
  if (err instanceof ApiError && err.code === 'own_exists' && err.message !== err.code) return err.message
  const known = err instanceof ApiError ? ERROR_MESSAGES[err.code] : undefined
  if (known) return known
  return 'Não deu para salvar agora. Tente de novo.'
}

/**
 * `@Fulano`, `fulano` ou o link do perfil (Instagram ou `linkedin.com/in/…`) → `fulano`, só para
 * comparar na tela com um @ já salvo (quem valida e normaliza de verdade é o core).
 */
export function looseHandle(input: string): string {
  return input
    .trim()
    .replace(/^(?:https?:\/\/)?(?:[a-z]{2,3}\.|www\.|m\.)?linkedin\.com\/in\//i, '')
    .replace(/^(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\//i, '')
    .replace(/[/?#].*$/, '')
    .replace(/^@/, '')
    .toLowerCase()
}

/** Rede e identificador de um `@`/link digitado (só para comparar com contas já salvas na tela). */
export function looseProfile(input: string): { platform: Platform; handle: string } {
  return { platform: /linkedin\.com\//i.test(input) ? 'linkedin' : 'instagram', handle: looseHandle(input) }
}

/** O mesmo `@`/link já é uma das contas? */
export function sameProfile(input: string, account: { platform: Platform; handle: string }): boolean {
  const p = looseProfile(input)
  return p.platform === account.platform && p.handle === account.handle
}

type AccountQueryRow = Omit<AccountListItem, 'followers' | 'following' | 'igPostCount' | 'postCount' | 'job'> & {
  snapshots:
    | { followers: number | null; following: number | null; post_count: number | null; captured_at: string }[]
    | null
  jobs: AccountJob[] | null
  posts: { count: number }[] | null
}

async function fetchAccounts(companyId: string, kind?: AccountKind): Promise<AccountListItem[]> {
  let query = getSupabaseBrowser()
    .from('account')
    .select(
      'id, platform, creator_id, handle, kind, status, display_name, avatar_path, bio, external_url, is_verified, category, platform_data, ' +
        'origin, origin_detail, created_at, last_synced_at, ' +
        'snapshots:account_snapshot!account_snapshot_company_id_account_id_fkey(followers, following, post_count, captured_at), ' +
        'jobs:job!job_company_id_account_id_fkey(id, kind, status, progress, total, error, created_at, started_at, finished_at), ' +
        'posts:post!post_company_id_account_id_fkey(count)',
    )
    // RLS é teto, não filtro: o superadmin enxerga todas as companies.
    .eq('company_id', companyId)
  if (kind) query = query.eq('kind', kind)
  const { data, error } = await query
    .order('captured_at', { referencedTable: 'snapshots', ascending: false })
    .limit(1, { referencedTable: 'snapshots' })
    .order('created_at', { referencedTable: 'jobs', ascending: false })
    .limit(1, { referencedTable: 'jobs' })
    .order('created_at', { ascending: true })
  if (error) throw error
  return ((data ?? []) as unknown as AccountQueryRow[]).map(({ snapshots, jobs, posts, ...account }) => ({
    ...account,
    followers: snapshots?.[0]?.followers ?? null,
    following: snapshots?.[0]?.following ?? null,
    igPostCount: snapshots?.[0]?.post_count ?? null,
    postCount: posts?.[0]?.count ?? 0,
    job: jobs?.[0] ?? null,
  }))
}

/** Contas da company (opcionalmente de um tipo), com seguidores do último snapshot, nº de posts e último job. */
export function useAccounts(companyId: string, kind?: AccountKind): UseQueryResult<AccountListItem[]> {
  return useQuery({
    queryKey: [...accountsKey(companyId), kind ?? 'all'],
    queryFn: () => fetchAccounts(companyId, kind),
    enabled: Boolean(companyId),
  })
}

/**
 * Pessoas own/rival da company com as contas de cada uma (uma por rede), da mais antiga à mais
 * nova. Referências não têm pessoa e ficam fora.
 */
export async function fetchCreators(companyId: string): Promise<CreatorWithAccounts[]> {
  const [creators, accounts] = await Promise.all([
    getSupabaseBrowser()
      .from('creator')
      .select('id, kind, display_name, notes, created_at')
      .eq('company_id', companyId)
      .order('created_at', { ascending: true }),
    fetchAccounts(companyId),
  ])
  if (creators.error) throw creators.error
  return ((creators.data ?? []) as unknown as CreatorRow[]).map((creator) => ({
    creator,
    accounts: accounts.filter((a) => a.creator_id === creator.id && a.kind !== 'reference'),
  }))
}

/** Pessoas da company (opcionalmente só `own` ou `rival`). Sob `accountsKey`: toda mudança de conta recarrega. */
export function useCreators(companyId: string, kind?: 'own' | 'rival'): UseQueryResult<CreatorWithAccounts[]> {
  return useQuery({
    queryKey: [...accountsKey(companyId), 'creators'],
    queryFn: () => fetchCreators(companyId),
    enabled: Boolean(companyId),
    select: (all) => (kind ? all.filter((c) => c.creator.kind === kind) : all),
  })
}

type SubredditQueryRow = Omit<SubredditListItem, 'postCount'> & { posts: { count: number }[] | null }

async function fetchSubreddits(companyId: string): Promise<SubredditListItem[]> {
  const { data, error } = await getSupabaseBrowser()
    .from('subreddit')
    .select(
      'id, name, is_active, origin, origin_detail, created_at, ' +
        'posts:reddit_post!reddit_post_company_id_subreddit_id_fkey(count)',
    )
    .eq('company_id', companyId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return ((data ?? []) as unknown as SubredditQueryRow[]).map(({ posts, ...sub }) => ({
    ...sub,
    postCount: posts?.[0]?.count ?? 0,
  }))
}

/** Subreddits seguidos pela company, com o nº de `reddit_post` coletados. */
export function useSubreddits(companyId: string): UseQueryResult<SubredditListItem[]> {
  return useQuery({
    queryKey: subredditsKey(companyId),
    queryFn: () => fetchSubreddits(companyId),
    enabled: Boolean(companyId),
  })
}

/** Ações vão para a company do workspace (explícita) e, no fim, recarregam o que mudou. */
function useConnectionMutation<TData, TVars>(
  request: (companyId: string, vars: TVars) => Promise<TData>,
  invalidate: (companyId: string, vars: TVars) => readonly (readonly unknown[])[],
): UseMutationResult<TData, ApiError, TVars> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation<TData, ApiError, TVars>({
    mutationFn: (vars) => request(companyId, vars),
    onSuccess: async (_data, vars) => {
      await Promise.all(invalidate(companyId, vars).map((queryKey) => qc.invalidateQueries({ queryKey })))
    },
  })
}

export type AddAccountVars = {
  /** `@usuario`, link do Instagram ou `linkedin.com/in/…`. */
  input: string
  kind: 'own' | 'rival'
  /** Liga a conta a uma pessoa existente (mesmo `kind`); sem ele, `own` usa a própria e `rival` cria uma nova. */
  creatorId?: string
  displayName?: string
}
export type AddAccountResult = { account: ApiAccount; creator: { id: string }; jobId: string }

export function useAddAccount(): UseMutationResult<AddAccountResult, ApiError, AddAccountVars> {
  return useConnectionMutation(
    (companyId, json: AddAccountVars) =>
      apiFetch<AddAccountResult>('/v1/accounts', { method: 'POST', json, companyId }),
    // A conta própria vive também no /v1/me (guard do onboarding).
    (companyId, vars) => [
      accountsKey(companyId),
      activeJobsKey(companyId),
      jobHistoryKey(companyId),
      ...(vars.kind === 'own' ? [['me']] : []),
    ],
  )
}

/** Renomeia a pessoa (e/ou troca as notas). */
export function useUpdateCreator(): UseMutationResult<
  unknown,
  ApiError,
  { id: string; displayName?: string; notes?: string | null }
> {
  return useConnectionMutation(
    (companyId, { id, ...json }: { id: string; displayName?: string; notes?: string | null }) =>
      apiFetch<unknown>(`/v1/creators/${encodeURIComponent(id)}`, { method: 'PATCH', json, companyId }),
    (companyId) => [accountsKey(companyId)],
  )
}

/** Remove a pessoa com as contas e os posts dela. */
export function useRemoveCreator(): UseMutationResult<void, ApiError, { id: string }> {
  return useConnectionMutation(
    (companyId, { id }: { id: string }) =>
      apiFetch<void>(`/v1/creators/${encodeURIComponent(id)}`, { method: 'DELETE', companyId }),
    (companyId) => [
      accountsKey(companyId),
      activeJobsKey(companyId),
      jobHistoryKey(companyId),
      postsKey(companyId),
      pipelineKey(companyId),
    ],
  )
}

export function useRemoveAccount(): UseMutationResult<void, ApiError, { id: string }> {
  return useConnectionMutation(
    (companyId, { id }: { id: string }) =>
      apiFetch<void>(`/v1/accounts/${encodeURIComponent(id)}`, { method: 'DELETE', companyId }),
    // Sem `['me']`: "Trocar @" remove e adiciona a própria em sequência, e um /v1/me sem conta
    // no meio mandaria o shell para o onboarding. Quem remove a própria sem trocar invalida o `me`.
    // Os posts da conta saem junto (Biblioteca, Dashboard) e os cards perdem a fonte.
    (companyId) => [
      accountsKey(companyId),
      activeJobsKey(companyId),
      jobHistoryKey(companyId),
      postsKey(companyId),
      pipelineKey(companyId),
    ],
  )
}

export function useSyncAccount(): UseMutationResult<{ jobId: string }, ApiError, { id: string }> {
  return useConnectionMutation(
    (companyId, { id }: { id: string }) =>
      apiFetch<{ jobId: string }>(`/v1/accounts/${encodeURIComponent(id)}/sync`, { method: 'POST', companyId }),
    (companyId) => [accountsKey(companyId), activeJobsKey(companyId), jobHistoryKey(companyId)],
  )
}

/**
 * Coleta completa (`ingest_account`) de conta já coletada: traz de novo os posts antigos, fora da
 * janela do "Sincronizar agora". Com uma ingestão já ativa, a api devolve o job dela.
 */
export function useIngestAccount(): UseMutationResult<{ jobId: string }, ApiError, { id: string }> {
  return useConnectionMutation(
    (companyId, { id }: { id: string }) =>
      apiFetch<{ jobId: string }>(`/v1/accounts/${encodeURIComponent(id)}/ingest`, { method: 'POST', companyId }),
    (companyId) => [accountsKey(companyId), activeJobsKey(companyId), jobHistoryKey(companyId)],
  )
}

/** Atualiza só o perfil (foto, bio, números) pelo job `sync_profile`. */
export function useSyncProfile(): UseMutationResult<{ jobId: string }, ApiError, { id: string }> {
  return useConnectionMutation(
    (companyId, { id }: { id: string }) =>
      apiFetch<{ jobId: string }>(`/v1/accounts/${encodeURIComponent(id)}/sync-profile`, { method: 'POST', companyId }),
    (companyId) => [accountsKey(companyId), activeJobsKey(companyId), jobHistoryKey(companyId)],
  )
}

export function useAddSubreddit(): UseMutationResult<ApiSubreddit, ApiError, { name: string }> {
  return useConnectionMutation(
    (companyId, json: { name: string }) =>
      apiFetch<ApiSubreddit>('/v1/subreddits', { method: 'POST', json, companyId }),
    (companyId) => [subredditsKey(companyId)],
  )
}

export function useRemoveSubreddit(): UseMutationResult<void, ApiError, { id: string }> {
  return useConnectionMutation(
    (companyId, { id }: { id: string }) =>
      apiFetch<void>(`/v1/subreddits/${encodeURIComponent(id)}`, { method: 'DELETE', companyId }),
    // Os posts do subreddit saem junto e os cards perdem a fonte.
    (companyId) => [subredditsKey(companyId), redditPostsKey(companyId), pipelineKey(companyId)],
  )
}

export function useSetSubredditActive(): UseMutationResult<
  { subreddit: ApiSubreddit },
  ApiError,
  { id: string; isActive: boolean }
> {
  return useConnectionMutation(
    (companyId, { id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch<{ subreddit: ApiSubreddit }>(`/v1/subreddits/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        json: { isActive },
        companyId,
      }),
    (companyId) => [subredditsKey(companyId)],
  )
}

export function useSyncReddit(): UseMutationResult<{ jobId: string }, ApiError, void> {
  return useConnectionMutation(
    (companyId) => apiFetch<{ jobId: string }>('/v1/reddit/sync', { method: 'POST', companyId }),
    (companyId) => [subredditsKey(companyId), activeJobsKey(companyId), jobHistoryKey(companyId)],
  )
}

export function useUpdateCompany(): UseMutationResult<
  { company: ApiCompany },
  ApiError,
  { name?: string; niche?: string | null }
> {
  return useConnectionMutation(
    (companyId, json: { name?: string; niche?: string | null }) =>
      apiFetch<{ company: ApiCompany }>('/v1/company', { method: 'PATCH', json, companyId }),
    () => [['me']],
  )
}

/** Linha do histórico de coletas: o job com o @ da conta (quando há). */
export type JobHistoryItem = {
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
  account: { handle: string } | null
}

export const JOB_HISTORY_LIMIT = 50

async function fetchJobHistory(companyId: string): Promise<JobHistoryItem[]> {
  const { data, error } = await getSupabaseBrowser()
    .from('job')
    .select(
      'id, kind, status, progress, total, error, origin, origin_detail, account_id, created_at, started_at, finished_at, ' +
        'account:account!job_company_id_account_id_fkey(handle)',
    )
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
    .limit(JOB_HISTORY_LIMIT)
  if (error) throw error
  return (data ?? []) as unknown as JobHistoryItem[]
}

/** Últimos 50 jobs da company (mais recentes primeiro), com o @ da conta. */
export function useJobHistory(companyId: string): UseQueryResult<JobHistoryItem[]> {
  return useQuery({
    queryKey: jobHistoryKey(companyId),
    queryFn: () => fetchJobHistory(companyId),
    enabled: Boolean(companyId),
  })
}

/**
 * O Realtime só atualiza a lista de jobs ativos. Quando um job entra (ex.: disparado pelo
 * ChatGPT) ou sai dela (terminou), recarrega o que ele muda: contas, subreddits e o histórico.
 */
export function useRefreshOnJobChanges(companyId: string, activeJobs: JobRow[]): void {
  const qc = useQueryClient()
  const previous = useRef<Set<string> | null>(null)
  const ids = activeJobs.map((j) => j.id).sort().join(',')

  useEffect(() => {
    const current = new Set(ids ? ids.split(',') : [])
    const prev = previous.current
    previous.current = current
    if (!prev) return
    const finished = [...prev].some((id) => !current.has(id))
    const started = [...current].some((id) => !prev.has(id))
    if (finished) {
      void qc.invalidateQueries({ queryKey: accountsKey(companyId) })
      void qc.invalidateQueries({ queryKey: subredditsKey(companyId) })
    }
    if (finished || started) void qc.invalidateQueries({ queryKey: jobHistoryKey(companyId) })
  }, [ids, companyId, qc])
}

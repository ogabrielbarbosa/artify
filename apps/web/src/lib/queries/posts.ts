'use client'

import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type UseInfiniteQueryResult,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query'
import { useEffect, useId } from 'react'
import { ApiError, apiFetch } from '../api'
import type {
  AccountKind,
  AnalysisStatus,
  CardFormat,
  JobKind,
  JobStatus,
  OutlierTier,
  PostFormat,
  ScoreMetricName,
} from '../labels'
import type { PostKind, PostSort } from '../library-url'
import type { Platform, PlatformFilter } from '../platform'
import { periodRange, type PeriodValue } from '../period'
import { getSupabaseBrowser } from '../supabase-browser'
import { useWorkspace } from '../workspace'
import { activeJobsKey } from './jobs'
import { pipelineKey } from './pipeline'

export const PAGE_SIZE = 40
/** Limite do core por chamada de apagar/reanalisar. */
const IDS_PER_CALL = 50

export type PostFilters = {
  /** Kinds de conta da aba (`TAB_KINDS`). */
  kinds: PostKind[]
  /** Rede do seletor global; `null`/ausente = Todas. */
  platform?: PlatformFilter
  accountId?: string
  format?: PostFormat[]
  period?: PeriodValue
  tier?: (OutlierTier | 'none')[]
  analysis?: AnalysisStatus[]
  sort: PostSort
}

/** Linha da lista: `post_with_score` + conta + tema da análise mais recente. Métricas nulas ficam nulas. */
export type PostListItem = {
  id: string
  account_id: string
  /** Rede do post (ausente em dados antigos: Instagram). */
  platform?: 'instagram' | 'linkedin'
  /** O que o score do outlier mede nesta rede (ausente em dados antigos: views). */
  score_metric?: ScoreMetricName | null
  /** Texto do post (no LinkedIn de texto, a peça principal do card). */
  caption?: string | null
  format: PostFormat
  posted_at: string | null
  views: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  duration_seconds: number | null
  thumbnail_url: string | null
  url: string | null
  analysis_status: AnalysisStatus
  outlier_tier: OutlierTier | null
  outlier_score: number | null
  account: { handle: string; avatar_path: string | null; kind: AccountKind }
  topic: string | null
}

/** Página da lista: as linhas e o total que casa com os filtros (o "128 posts"). */
export type PostPage = { items: PostListItem[]; total: number | null }

export const postsKey = (companyId: string) => ['posts', companyId] as const

const POST_SELECT =
  'id, account_id, platform, format, posted_at, views, likes, comments, shares, duration_seconds, thumbnail_url, url, ' +
  'caption, analysis_status, outlier_tier, outlier_score, score_metric, ' +
  'account:account!post_company_id_account_id_fkey!inner(handle, avatar_path, kind), ' +
  'analysis:post_analysis!post_analysis_company_id_post_id_fkey(topic, created_at)'

export type PostQueryRow = Omit<PostListItem, 'topic' | 'outlier_score'> & {
  outlier_score: number | string | null
  analysis: { topic: string | null }[] | null
}

export function toItem({ analysis, outlier_score, ...row }: PostQueryRow): PostListItem {
  return {
    ...row,
    // numeric do Postgres pode vir como texto.
    outlier_score: outlier_score === null ? null : Number(outlier_score),
    topic: analysis?.[0]?.topic ?? null,
  }
}

/** `post_with_score` com conta e tema, já filtrado pela company (Biblioteca e Dashboard). */
export function postsQuery(companyId: string) {
  return (
    getSupabaseBrowser()
      .from('post_with_score')
      .select(POST_SELECT, { count: 'exact' })
      // RLS é teto, não filtro: o superadmin enxerga todas as companies.
      .eq('company_id', companyId)
      // A análise mais recente (é versionada por modelo).
      .order('created_at', { referencedTable: 'analysis', ascending: false })
      .limit(1, { referencedTable: 'analysis' })
  )
}

const SORT_COLUMN: Record<PostSort, string> = {
  recent: 'posted_at',
  views: 'views',
  outlier: 'outlier_score',
  comments: 'comments',
}

async function fetchPostsPage(companyId: string, f: PostFilters, page: number): Promise<PostPage> {
  let q = postsQuery(companyId).in('account.kind', f.kinds)
  if (f.platform) q = q.eq('platform', f.platform)
  if (f.accountId) q = q.eq('account_id', f.accountId)
  if (f.format?.length) q = q.in('format', f.format)
  if (f.analysis?.length) q = q.in('analysis_status', f.analysis)
  if (f.tier?.length) {
    const tiers = f.tier.filter((t) => t !== 'none')
    if (!f.tier.includes('none')) q = q.in('outlier_tier', tiers)
    else if (tiers.length === 0) q = q.is('outlier_tier', null)
    else q = q.or(`outlier_tier.is.null,outlier_tier.in.(${tiers.join(',')})`)
  }
  if (f.period) {
    const { from, to } = periodRange(f.period)
    q = q.gte('posted_at', from.toISOString()).lt('posted_at', to.toISOString())
  }
  const start = page * PAGE_SIZE
  const { data, error, count } = await q
    .order(SORT_COLUMN[f.sort], { ascending: false, nullsFirst: false })
    .order('posted_at', { ascending: false, nullsFirst: false })
    .order('id', { ascending: false })
    .range(start, start + PAGE_SIZE - 1)
  if (error) throw error
  return { items: ((data ?? []) as unknown as PostQueryRow[]).map(toItem), total: count ?? null }
}

/** Posts de um tipo de conta com os filtros da Biblioteca, 40 por página. */
export function usePosts(companyId: string, f: PostFilters): UseInfiniteQueryResult<InfiniteData<PostPage>> {
  return useInfiniteQuery({
    queryKey: [...postsKey(companyId), 'list', f],
    queryFn: ({ pageParam }) => fetchPostsPage(companyId, f, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.items.length === PAGE_SIZE ? pages.length : undefined),
    enabled: Boolean(companyId),
  })
}

export type PostSearchResult = { items: PostListItem[]; hits: number }

/** Busca semântica (`GET /v1/posts/search`) e as linhas dos ids, na ordem dos hits. `not_configured` vira ApiError 503. */
export function usePostSearch(
  q: string,
  kinds: PostKind[],
  platform: PlatformFilter = null,
): UseQueryResult<PostSearchResult, Error> {
  const { companyId } = useWorkspace()
  return useQuery({
    queryKey: [...postsKey(companyId), 'search', q, kinds.join(','), platform],
    queryFn: async () => {
      // A busca do banco filtra um kind só: uma chamada por kind da aba, juntando pela similaridade.
      const perKind = await Promise.all(
        kinds.map(async (kind) => {
          const params = new URLSearchParams({ q, kind, limit: '50' })
          if (platform) params.set('platform', platform)
          const { hits } = await apiFetch<{ hits: { postId: string; similarity: number }[] }>(
            `/v1/posts/search?${params}`,
            { companyId },
          )
          return hits
        }),
      )
      const hits = perKind
        .flat()
        .sort((x, y) => y.similarity - x.similarity)
        .slice(0, 50)
      if (hits.length === 0) return { items: [], hits: 0 }
      const ids = hits.map((h) => h.postId)
      const { data, error } = await postsQuery(companyId).in('id', ids)
      if (error) throw error
      const byId = new Map(((data ?? []) as unknown as PostQueryRow[]).map((r) => [r.id, toItem(r)]))
      return { items: ids.flatMap((id) => byId.get(id) ?? []), hits: hits.length }
    },
    enabled: Boolean(companyId && q),
    // 503 (sem Gemini) e 400 não melhoram tentando de novo.
    retry: (count, err) => !(err instanceof ApiError) && count < 2,
  })
}

/** Busca indisponível no servidor (sem Gemini configurado). */
export function isSearchUnavailable(err: unknown): boolean {
  return err instanceof ApiError && err.code === 'not_configured'
}

/**
 * Mudanças em `post` (coleta, análise, apagar) chegam pelo Realtime filtrado por `company_id` e
 * recarregam as listas. Tópico por instância, como o dos jobs.
 */
export function usePostsRealtime(companyId: string): void {
  const qc = useQueryClient()
  const instance = useId()
  useEffect(() => {
    if (!companyId) return
    let timer: ReturnType<typeof setTimeout> | undefined
    // Uma coleta grava dezenas de posts seguidos: agrupa num recarregamento só.
    const refresh = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void qc.invalidateQueries({ queryKey: postsKey(companyId) }), 400)
    }
    const supabase = getSupabaseBrowser()
    const channel = supabase
      .channel(`posts:${companyId}:${instance}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post', filter: `company_id=eq.${companyId}` }, refresh)
      // A cada (re)conexão relê: eventos perdidos enquanto o canal esteve fora não voltam.
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') void qc.invalidateQueries({ queryKey: postsKey(companyId) })
      })
    return () => {
      clearTimeout(timer)
      void supabase.removeChannel(channel)
    }
  }, [companyId, qc, instance])
}

/** Uma medição de `post_snapshot` (série que só cresce); nulos ficam nulos (lacuna no gráfico). */
export type PostSnapshotPoint = {
  captured_at: string
  views: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  // C2 — métricas oficiais do Instagram (nulas nos snapshots do Apify)
  source: 'apify' | 'official'
  reach: number | null
  saves: number | null
  reposts: number | null
  follows: number | null
  profile_visits: number | null
  avg_watch_ms: number | null
  total_watch_ms: number | null
  /** 0–100. */
  skip_rate: number | null
}

export type PostSlide = { index: number; text: string; role: string }

/** A análise mais recente do post (`post_analysis`, versionada por modelo). */
export type PostAnalysis = {
  id: string
  created_at: string
  model: string
  transcript: string | null
  slides: PostSlide[] | null
  spoken_hook: string | null
  hook_framework: string | null
  hook_structure: string | null
  text_hook: string | null
  visual_hook_graphic: string | null
  visual_hook_movement: string | null
  visual_hook_layout: string | null
  visual_format: string | null
  audio_hook_structure: string | null
  audio_hook_specifics: string | null
  topic: string | null
  topic_summary: string | null
  content_structure: string | null
  cta: string | null
}

/** Detalhe do post (mapa §4.2): `post_with_score` + conta + série de snapshots + análise mais recente. */
export type PostDetailData = Omit<PostListItem, 'topic'> & {
  caption: string | null
  is_pinned: boolean
  metrics_updated_at: string | null
  analysis_error: string | null
  baseline_median: number | null
  snapshots: PostSnapshotPoint[]
  analysis: PostAnalysis | null
  /** A métrica do score (views ou engajamento) dos posts anteriores da conta que formam a base (até 20, do mais antigo ao mais novo). */
  priorValues: number[]
  /** Valor do score deste post: views no Instagram, `likes + 2 * comments + 3 * shares` no LinkedIn. */
  scoreValue: number | null
  platform_data?: Record<string, unknown> | null
}

const ANALYSIS_COLUMNS =
  'id, created_at, model, transcript, slides, spoken_hook, hook_framework, hook_structure, text_hook, ' +
  'visual_hook_graphic, visual_hook_movement, visual_hook_layout, visual_format, audio_hook_structure, ' +
  'audio_hook_specifics, topic, topic_summary, content_structure, cta'

const POST_DETAIL_SELECT =
  'id, account_id, platform, platform_data, score_metric, format, posted_at, views, likes, comments, shares, duration_seconds, thumbnail_url, url, ' +
  'caption, is_pinned, metrics_updated_at, analysis_status, analysis_error, outlier_tier, outlier_score, baseline_median, ' +
  'account:account!post_company_id_account_id_fkey!inner(handle, avatar_path, kind), ' +
  'snapshots:post_snapshot!post_snapshot_company_id_post_id_fkey(captured_at, views, likes, comments, shares, source, reach, saves, reposts, follows, profile_visits, avg_watch_ms, total_watch_ms, skip_rate), ' +
  `analysis:post_analysis!post_analysis_company_id_post_id_fkey(${ANALYSIS_COLUMNS})`

/** Janela da mediana (a view `post_with_score` usa os 20 anteriores). */
const BASELINE_WINDOW = 20
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type PostDetailRow = Omit<PostDetailData, 'outlier_score' | 'baseline_median' | 'analysis' | 'priorValues' | 'scoreValue'> & {
  outlier_score: number | string | null
  baseline_median: number | string | null
  analysis: PostAnalysis[] | null
}

const toNumber = (v: number | string | null) => (v === null ? null : Number(v))

type ScoreInputs = { views: number | null; likes: number | null; comments: number | null; shares: number | null }

/** A métrica do score (mesma conta do SQL): views, ou `likes + 2 * comments + 3 * shares` no LinkedIn. */
export function scoreOf(p: ScoreInputs, engagement: boolean): number | null {
  if (!engagement) return p.views
  if (p.likes === null && p.comments === null && p.shares === null) return null
  return (p.likes ?? 0) + 2 * (p.comments ?? 0) + 3 * (p.shares ?? 0)
}

async function fetchPost(companyId: string, id: string): Promise<PostDetailData | null> {
  const supabase = getSupabaseBrowser()
  const { data, error } = await supabase
    .from('post_with_score')
    .select(POST_DETAIL_SELECT)
    // RLS é teto, não filtro: post de outra company não aparece nem para o superadmin.
    .eq('company_id', companyId)
    .eq('id', id)
    .order('captured_at', { referencedTable: 'snapshots', ascending: true })
    .order('created_at', { referencedTable: 'analysis', ascending: false })
    .limit(1, { referencedTable: 'analysis' })
    .limit(1)
  if (error) throw error
  const row = ((data ?? []) as unknown as PostDetailRow[])[0]
  if (!row) return null

  const engagement = row.score_metric === 'engagement'
  let priorValues: number[] = []
  if (row.posted_at) {
    // Como a base do SQL: só entram posts com a métrica, e daí os 20 anteriores.
    let priorQuery = supabase
      .from('post')
      .select('views, likes, comments, shares')
      .eq('company_id', companyId)
      .eq('account_id', row.account_id)
    priorQuery = engagement
      ? priorQuery.or('likes.not.is.null,comments.not.is.null,shares.not.is.null')
      : priorQuery.not('views', 'is', null)
    const prior = await priorQuery
      .lt('posted_at', row.posted_at)
      .order('posted_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(BASELINE_WINDOW)
    if (prior.error) throw prior.error
    priorValues = ((prior.data ?? []) as ScoreInputs[]).map((p) => scoreOf(p, engagement) ?? 0).reverse()
  }

  const { analysis, outlier_score, baseline_median, ...rest } = row
  return {
    ...rest,
    snapshots: rest.snapshots ?? [],
    outlier_score: toNumber(outlier_score),
    baseline_median: toNumber(baseline_median),
    analysis: analysis?.[0] ?? null,
    priorValues,
    scoreValue: scoreOf(row, engagement),
  }
}

/**
 * Um post da company do workspace; `null` quando não existe (ou é de outra company).
 * Fica sob `postsKey`: o Realtime de `post` (`usePostsRealtime`) e as mutações recarregam.
 */
export function usePost(companyId: string, id: string): UseQueryResult<PostDetailData | null> {
  return useQuery({
    queryKey: [...postsKey(companyId), 'detail', id],
    // Id que não é UUID nem chega ao banco (daria erro de sintaxe em vez de "não existe").
    queryFn: () => (UUID.test(id) ? fetchPost(companyId, id) : null),
    enabled: Boolean(companyId && id),
  })
}

/** Marcos da curva do post, em dias (espelho do `GROWTH_DAYS` do core e do SQL). */
export const GROWTH_DAYS = [1, 3, 7, 14, 28] as const
/** Por que o ponto é nulo: idade não alcançada, sem coleta na faixa do marco ou snapshot sem a métrica. */
export type GrowthMissing = 'not_reached' | 'no_snapshot' | 'metric_null'
export type PostGrowthPoint = {
  day: number
  value: number | null
  missing: GrowthMissing | null
  /** Mediana da conta no mesmo marco; nula com menos de 5 posts anteriores com o marco. */
  baseline_median: number | null
  baseline_posts: number
  /** `value / baseline_median`, 2 casas; nula sem base ou com base 0. */
  ratio: number | null
  /** C2: fonte do snapshot usado; nula sem snapshot. */
  source: 'apify' | 'official' | null
}

const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))

/** Junta `post_growth` e `post_growth_baseline` por marco, na ordem de `GROWTH_DAYS` (mesma regra do core). */
export function toGrowthPoints(growth: Record<string, unknown>[], baseline: Record<string, unknown>[]): PostGrowthPoint[] {
  const byDay = new Map(growth.map((g) => [Number(g.day), g]))
  const baseByDay = new Map(baseline.map((b) => [Number(b.day), b]))
  if (byDay.size === 0) return []
  return GROWTH_DAYS.map((day) => {
    const g = byDay.get(day)
    const b = baseByDay.get(day)
    const value = numOrNull(g?.value)
    const median = numOrNull(b?.baseline_median)
    const missing: GrowthMissing | null = !g?.reached
      ? 'not_reached'
      : g.captured_at === null || g.captured_at === undefined
        ? 'no_snapshot'
        : value === null
          ? 'metric_null'
          : null
    return {
      day,
      value,
      missing,
      baseline_median: median,
      baseline_posts: Number(b?.posts ?? 0),
      ratio: value === null || median === null || median === 0 ? null : Math.round((value / median) * 100) / 100,
      source: g?.source === 'official' || g?.source === 'apify' ? g.source : null,
    }
  })
}

/** Curva do post em 1/3/7/14/28 dias contra a conta; sob `postsKey` (o Realtime de `post` recarrega). */
export function usePostGrowth(companyId: string, postId: string): UseQueryResult<PostGrowthPoint[]> {
  return useQuery({
    queryKey: [...postsKey(companyId), 'growth', postId],
    queryFn: async () => {
      const supabase = getSupabaseBrowser()
      const [growth, baseline] = await Promise.all([
        supabase.rpc('post_growth', { p_post_ids: [postId] }),
        supabase.rpc('post_growth_baseline', { p_post_id: postId }),
      ])
      if (growth.error) throw growth.error
      if (baseline.error) throw baseline.error
      return toGrowthPoints(
        (growth.data ?? []) as unknown as Record<string, unknown>[],
        (baseline.data ?? []) as unknown as Record<string, unknown>[],
      )
    },
    enabled: Boolean(companyId && UUID.test(postId)),
  })
}

/** Job de um link em análise (o card provisório). */
export type TrackedJob = {
  id: string
  kind: JobKind
  status: JobStatus
  progress: number
  total: number | null
  error: string | null
}

export function useJob(companyId: string, jobId: string, version: string): UseQueryResult<TrackedJob | null> {
  return useQuery({
    // `version` muda quando o Realtime mexe no job: relê o estado final (que sai da lista de ativos).
    queryKey: ['jobs', 'one', companyId, jobId, version],
    queryFn: async () => {
      const { data, error } = await getSupabaseBrowser()
        .from('job')
        .select('id, kind, status, progress, total, error')
        .eq('company_id', companyId)
        .eq('id', jobId)
        .limit(1)
      if (error) throw error
      return ((data ?? [])[0] as TrackedJob | undefined) ?? null
    },
    enabled: Boolean(companyId && jobId),
  })
}

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

/** Analisar link: `POST /v1/posts/analyze` → 202 `{ jobId }` (o progresso vem pelo Realtime de `job`). */
export function useAnalyzeLink(): UseMutationResult<{ jobId: string }, ApiError, { url: string }> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation<{ jobId: string }, ApiError, { url: string }>({
    mutationFn: ({ url }) =>
      apiFetch<{ jobId: string }>('/v1/posts/analyze', { method: 'POST', json: { url }, companyId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: activeJobsKey(companyId) }),
  })
}

/** Apagar posts (até 50 por chamada; listas maiores vão em lotes). */
export function useDeletePosts(): UseMutationResult<{ deleted: number }, ApiError, { postIds: string[] }> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation<{ deleted: number }, ApiError, { postIds: string[] }>({
    mutationFn: async ({ postIds }) => {
      let deleted = 0
      for (const ids of chunks(postIds, IDS_PER_CALL)) {
        const r = await apiFetch<{ deleted: number }>('/v1/posts/delete', {
          method: 'POST',
          json: { postIds: ids },
          companyId,
        })
        deleted += r.deleted
      }
      return { deleted }
    },
    // Cards que tinham o post como fonte mostram a fonte apagada.
    onSettled: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: postsKey(companyId) }),
        qc.invalidateQueries({ queryKey: pipelineKey(companyId) }),
      ])
    },
  })
}

/** Reanalisar posts: um job por post; o `analysis_status` vira `pending` na hora. */
export function useReanalyzePosts(): UseMutationResult<{ jobIds: string[] }, ApiError, { postIds: string[] }> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation<{ jobIds: string[] }, ApiError, { postIds: string[] }>({
    mutationFn: async ({ postIds }) => {
      const jobIds: string[] = []
      for (const ids of chunks(postIds, IDS_PER_CALL)) {
        const r = await apiFetch<{ jobIds: string[] }>('/v1/posts/reanalyze', {
          method: 'POST',
          json: { postIds: ids },
          companyId,
        })
        jobIds.push(...r.jobIds)
      }
      return { jobIds }
    },
    onSettled: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: postsKey(companyId) }),
        qc.invalidateQueries({ queryKey: activeJobsKey(companyId) }),
      ])
    },
  })
}

/** Card da pipeline como a api devolve (Drizzle, camelCase); só o que as telas usam daqui. */
export type ApiPipelineCard = { id: string; title: string; format: CardFormat; status: string }

type CardSourceBase = { title: string; format: CardFormat; platform: Platform; research?: string }
export type CardSourceInput =
  // E — card sem fonte (ex.: pergunta do público), com a pesquisa em `research`.
  | (CardSourceBase & { sourcePostId?: never; sourceRedditPostId?: never; sourceResearchIdeaId?: never })
  | (CardSourceBase & { sourcePostId: string; sourceRedditPostId?: never; sourceResearchIdeaId?: never })
  | (CardSourceBase & { sourceRedditPostId: string; sourcePostId?: never; sourceResearchIdeaId?: never })
  | (CardSourceBase & { sourceResearchIdeaId: string; sourcePostId?: never; sourceRedditPostId?: never })

/**
 * Cria um card da pipeline a partir de um post (Instagram, LinkedIn ou Reddit) ou de uma ideia da
 * pesquisa do dia (`platform` é a rede do card): `POST /v1/pipeline`.
 * O core resolve o `source_type` pela fonte. `companyId` omitido = a company atuante.
 */
export async function createCardFromSource(input: CardSourceInput, companyId?: string): Promise<ApiPipelineCard> {
  const { card } = await apiFetch<{ card: ApiPipelineCard }>('/v1/pipeline', {
    method: 'POST',
    json: input,
    ...(companyId === undefined ? {} : { companyId }),
  })
  return card
}

/** `createCardFromSource` na company do workspace; recarrega a Pipeline ao criar. */
export function useCreateCardFromSource(): UseMutationResult<ApiPipelineCard, ApiError, CardSourceInput> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation<ApiPipelineCard, ApiError, CardSourceInput>({
    mutationFn: (input) => createCardFromSource(input, companyId),
    onSuccess: () => qc.invalidateQueries({ queryKey: pipelineKey(companyId) }),
  })
}

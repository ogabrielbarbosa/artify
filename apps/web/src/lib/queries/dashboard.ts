'use client'

import { useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query'
import type { OutlierTier } from '../labels'
import type { Platform, PlatformFilter, ScoreMetric } from '../platform'
import { getSupabaseBrowser } from '../supabase-browser'
import {
  postsKey,
  postsQuery,
  toItem,
  type PostListItem,
  type PostQueryRow,
} from './posts'

/** Intervalo `[from, to)` do seletor de período (memoize: as chaves de cache usam as datas). */
export type DashboardRange = { from: Date; to: Date }

const DAY_MS = 24 * 60 * 60 * 1000
const OUTLIERS_DAYS = 30
const TOP_LIMIT = 5

/**
 * Variação em pontos percentuais (12 = +12%): `(cur - prev) / prev`. Nula quando falta um dos
 * lados ou o anterior é 0 — nunca "+0%" inventado.
 */
export function variation(cur: number | null, prev: number | null): number | null {
  if (cur === null || prev === null || prev === 0) return null
  return ((cur - prev) / prev) * 100
}

/** Somas de `dashboard_summary`: soma só de nulos é nula (nunca 0). */
export type DashboardSummary = {
  followers_now: number | null
  followers_start: number | null
  views: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  prev_views: number | null
  prev_likes: number | null
  prev_comments: number | null
  prev_shares: number | null
  posts: number
}

/** Um ponto por dia e rede (`followers_daily`), com o líquido contra o ponto anterior com dado. */
export type FollowersPoint = {
  day: string
  followers: number
  platform?: Platform
  /** Seguidores ganhos desde o ponto anterior; nulo sem ponto anterior. */
  net: number | null
  /** Dias desde o ponto anterior (> 1 quando faltou coleta). */
  days_since_previous: number | null
}
export type PerformancePost = {
  id: string
  posted_at: string
  /** Valor da barra: views no Instagram, engajamento (curtidas + 2 comentários + 3 compartilhamentos) no LinkedIn. */
  value: number | null
  score_metric: ScoreMetric
  outlier_tier: OutlierTier | null
  outlier_score: number | null
}
/** dow 0 = domingo … 6; bucket 0..7 = faixas de 3 h (São Paulo). */
export type HeatmapCell = { dow: number; bucket: number; median_score: number | null; posts: number }
export type RivalSummary = {
  account_id: string
  handle: string
  display_name: string | null
  avatar_path: string | null
  followers: number | null
  followers_growth: number | null
  posts: number
  platform: Platform
  /** Mediana da métrica do score da rede do rival (`score_metric`); `median_views` é nula no LinkedIn. */
  median_score_metric: number | null
  score_metric: ScoreMetric
}

// Debaixo de `postsKey`: o Realtime de `post` (coleta inicial) recarrega os blocos do Dashboard.
const dashboardKey = (companyId: string, block: string, ...rest: unknown[]) =>
  [...postsKey(companyId), 'dashboard', block, ...rest] as const

const rangeArgs = (range: DashboardRange) => ({ p_from: range.from.toISOString(), p_to: range.to.toISOString() })
const rangeKey = (range: DashboardRange) => [range.from.toISOString(), range.to.toISOString()]

// numeric do Postgres pode vir como texto.
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T[]> {
  const { data, error } = await getSupabaseBrowser().rpc(name as never, args as never)
  if (error) throw error
  return (data ?? []) as T[]
}

async function fetchSummary(
  accountId: string | null,
  range: DashboardRange,
  platform: PlatformFilter,
): Promise<DashboardSummary | null> {
  const [row] = await rpc<Record<string, unknown>>('dashboard_summary', {
    p_account_id: accountId,
    p_platform: platform,
    ...rangeArgs(range),
  })
  if (!row) return null
  return {
    followers_now: num(row.followers_now),
    followers_start: num(row.followers_start),
    views: num(row.views),
    likes: num(row.likes),
    comments: num(row.comments),
    shares: num(row.shares),
    prev_views: num(row.prev_views),
    prev_likes: num(row.prev_likes),
    prev_comments: num(row.prev_comments),
    prev_shares: num(row.prev_shares),
    posts: num(row.posts) ?? 0,
  }
}

const summaryKey = (companyId: string, accountId: string | null, range: DashboardRange, platform: PlatformFilter) =>
  dashboardKey(companyId, 'summary', accountId, platform, ...rangeKey(range))

/**
 * As funções do dashboard recebem a conta (security invoker: a RLS vale dentro delas) e a rede
 * (`null` = todas); a conta vem da lista da company do workspace, então a company já está fixada
 * por ela, e o escopo é a pessoa dela nas redes pedidas.
 */
export function useDashboardSummary(
  companyId: string,
  accountId: string | null,
  range: DashboardRange,
  platform: PlatformFilter,
): UseQueryResult<DashboardSummary | null> {
  return useQuery({
    queryKey: summaryKey(companyId, accountId, range, platform),
    queryFn: () => fetchSummary(accountId, range, platform),
    enabled: Boolean(companyId && accountId),
  })
}

/** Seguidores agora/no início por rede (cartões de audiência do "Todas"). */
export type Audience = { platform: Platform; followers_now: number | null; followers_start: number | null }

export function useAudienceByPlatform(
  companyId: string,
  accountId: string | null,
  range: DashboardRange,
  platforms: Platform[],
): { data: Audience[] | undefined; isPending: boolean } {
  const results = useQueries({
    queries: platforms.map((platform) => ({
      queryKey: summaryKey(companyId, accountId, range, platform),
      queryFn: () => fetchSummary(accountId, range, platform),
      enabled: Boolean(companyId && accountId),
    })),
  })
  const isPending = results.some((r) => r.isPending)
  const data = isPending
    ? undefined
    : platforms.map((platform, i) => ({
        platform,
        followers_now: results[i]!.data?.followers_now ?? null,
        followers_start: results[i]!.data?.followers_start ?? null,
      }))
  return { data, isPending }
}

export function useFollowersSeries(
  companyId: string,
  accountId: string | null,
  range: DashboardRange,
  platform: PlatformFilter,
): UseQueryResult<FollowersPoint[]> {
  return useQuery({
    queryKey: dashboardKey(companyId, 'followers', accountId, platform, ...rangeKey(range)),
    queryFn: async () => {
      const rows = await rpc<{
        day: string
        followers: number
        platform?: Platform
        net: number | null
        days_since_previous: number | null
      }>('followers_daily', {
        p_account_id: accountId,
        p_platform: platform,
        ...rangeArgs(range),
      })
      return rows.map((r) => ({
        day: r.day,
        followers: Number(r.followers),
        platform: r.platform,
        net: r.net === null ? null : Number(r.net),
        days_since_previous: r.days_since_previous === null ? null : Number(r.days_since_previous),
      }))
    },
    enabled: Boolean(companyId && accountId),
  })
}

/** Métrica do post (barras): views no Instagram; no LinkedIn, curtidas + 2 comentários + 3 compartilhamentos. */
function postValue(r: Record<string, unknown>): { value: number | null; score_metric: ScoreMetric } {
  if (r.score_metric !== 'engagement') return { value: num(r.views), score_metric: 'views' }
  const [likes, comments, shares] = [num(r.likes), num(r.comments), num(r.shares)]
  if (likes === null && comments === null && shares === null) return { value: null, score_metric: 'engagement' }
  return { value: (likes ?? 0) + 2 * (comments ?? 0) + 3 * (shares ?? 0), score_metric: 'engagement' }
}

/** Desempenho por post publicado no período (barras), em ordem de publicação. */
export function usePostsPerformance(
  companyId: string,
  accountIds: string[],
  range: DashboardRange,
  platform: PlatformFilter,
): UseQueryResult<PerformancePost[]> {
  return useQuery({
    queryKey: dashboardKey(companyId, 'performance', accountIds, platform, ...rangeKey(range)),
    queryFn: async () => {
      if (accountIds.length === 0) return []
      let query = getSupabaseBrowser()
        .from('post_with_score')
        .select('id, posted_at, views, likes, comments, shares, score_metric, outlier_tier, outlier_score')
        .eq('company_id', companyId)
        .in('account_id', accountIds)
      if (platform) query = query.eq('platform', platform)
      const { data, error } = await query
        .gte('posted_at', range.from.toISOString())
        .lt('posted_at', range.to.toISOString())
        .order('posted_at', { ascending: true })
      if (error) throw error
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        id: String(r.id),
        posted_at: String(r.posted_at),
        ...postValue(r),
        outlier_tier: (r.outlier_tier as OutlierTier | null) ?? null,
        outlier_score: num(r.outlier_score),
      }))
    },
    enabled: Boolean(companyId),
  })
}

/** Os 5 posts do período com mais views (no LinkedIn, que não tem views, com maior score de engajamento). */
export function useTopPosts(
  companyId: string,
  accountIds: string[],
  range: DashboardRange,
  platform: PlatformFilter,
): UseQueryResult<PostListItem[]> {
  return useQuery({
    queryKey: dashboardKey(companyId, 'top', accountIds, platform, ...rangeKey(range)),
    queryFn: async () => {
      if (accountIds.length === 0) return []
      let query = postsQuery(companyId).in('account_id', accountIds)
      if (platform) query = query.eq('platform', platform)
      const { data, error } = await query
        .gte('posted_at', range.from.toISOString())
        .lt('posted_at', range.to.toISOString())
        // LinkedIn não tem views: o ranking é o do score (engajamento relativo à própria base).
        .order(platform === 'linkedin' ? 'outlier_score' : 'views', { ascending: false, nullsFirst: false })
        .order('posted_at', { ascending: false, nullsFirst: false })
        .limit(TOP_LIMIT)
      if (error) throw error
      return ((data ?? []) as unknown as PostQueryRow[]).map(toItem)
    },
    enabled: Boolean(companyId),
  })
}

/** Janelas relativas ("últimos 30 dias", "últimas 24 h") contam a partir de cada busca, e voltar à aba rebusca. */
const sinceNow = (ms: number) => new Date(Date.now() - ms).toISOString()

/** Posts Viral e Hit dos últimos 30 dias, meus e dos rivais (independe do período e da conta; filtra pela rede). */
export function useRecentOutliers(companyId: string, platform: PlatformFilter): UseQueryResult<PostListItem[]> {
  return useQuery({
    queryKey: dashboardKey(companyId, 'outliers', platform),
    queryFn: async () => {
      const since = sinceNow(OUTLIERS_DAYS * DAY_MS)
      let query = postsQuery(companyId)
      if (platform) query = query.eq('platform', platform)
      const { data, error } = await query
        .in('account.kind', ['own', 'rival'])
        .in('outlier_tier', ['viral', 'hit'])
        .gte('posted_at', since)
        .order('posted_at', { ascending: false, nullsFirst: false })
        .order('id', { ascending: false })
        .limit(TOP_LIMIT)
      if (error) throw error
      return ((data ?? []) as unknown as PostQueryRow[]).map(toItem)
    },
    enabled: Boolean(companyId),
    refetchOnWindowFocus: true,
  })
}

export function usePostingHeatmap(
  companyId: string,
  accountId: string | null,
  range: DashboardRange,
  platform: PlatformFilter,
): UseQueryResult<HeatmapCell[]> {
  return useQuery({
    queryKey: dashboardKey(companyId, 'heatmap', accountId, platform, ...rangeKey(range)),
    queryFn: async () => {
      const rows = await rpc<Record<string, unknown>>('posting_heatmap', {
        p_account_id: accountId,
        p_platform: platform,
        ...rangeArgs(range),
      })
      return rows.map((r) => ({
        dow: Number(r.dow),
        bucket: Number(r.bucket),
        median_score: num(r.median_score),
        posts: Number(r.posts),
      }))
    },
    enabled: Boolean(companyId && accountId),
  })
}

/** Uma linha por rival da company (com ou sem posts no período). */
export function useRivalsSummary(
  companyId: string,
  range: DashboardRange,
  platform: PlatformFilter,
): UseQueryResult<RivalSummary[]> {
  return useQuery({
    queryKey: dashboardKey(companyId, 'rivals', platform, ...rangeKey(range)),
    queryFn: async () => {
      const rows = await rpc<Record<string, unknown>>('rivals_summary', {
        p_company_id: companyId,
        p_platform: platform,
        ...rangeArgs(range),
      })
      return rows.map((r) => ({
        account_id: String(r.account_id),
        handle: String(r.handle),
        display_name: (r.display_name as string | null) ?? null,
        avatar_path: (r.avatar_path as string | null) ?? null,
        followers: num(r.followers),
        followers_growth: num(r.followers_growth),
        posts: num(r.posts) ?? 0,
        median_views: num(r.median_views),
        platform: (r.platform as Platform | undefined) ?? 'instagram',
        // Funções antigas (sem a coluna): views.
        median_score_metric: num(r.median_score_metric ?? r.median_views),
        score_metric: r.score_metric === 'engagement' ? ('engagement' as const) : ('views' as const),
      }))
    },
    enabled: Boolean(companyId),
  })
}

// C2 — métricas oficiais do Instagram

/** `official_summary` da conta própria do Instagram no período (insights oficiais, até 48h de atraso). */
export type OfficialSummary = {
  posts_with_data: number
  reach: number | null
  saves: number | null
  shares: number | null
  follows: number | null
  profile_visits: number | null
  median_reach: number | null
  median_avg_watch_ms: number | null
  last_captured_at: string | null
}

export function useOfficialSummary(
  companyId: string,
  accountId: string | null,
  range: DashboardRange,
): UseQueryResult<OfficialSummary | null> {
  return useQuery({
    queryKey: dashboardKey(companyId, 'official', accountId, ...rangeKey(range)),
    queryFn: async () => {
      const [row] = await rpc<Record<string, unknown>>('official_summary', { p_account_id: accountId, ...rangeArgs(range) })
      if (!row) return null
      return {
        posts_with_data: num(row.posts_with_data) ?? 0,
        reach: num(row.reach),
        saves: num(row.saves),
        shares: num(row.shares),
        follows: num(row.follows),
        profile_visits: num(row.profile_visits),
        median_reach: num(row.median_reach),
        median_avg_watch_ms: num(row.median_avg_watch_ms),
        last_captured_at: (row.last_captured_at as string | null) ?? null,
      }
    },
    enabled: Boolean(companyId && accountId),
  })
}

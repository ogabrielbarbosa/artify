'use client'

import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useState } from 'react'
import type { OutlierTier } from '../labels'
import { getSupabaseBrowser } from '../supabase-browser'
import {
  postsKey,
  postsQuery,
  redditPostsKey,
  toItem,
  type PostListItem,
  type PostQueryRow,
  type RedditPostItem,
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
  prev_views: number | null
  prev_likes: number | null
  prev_comments: number | null
  posts: number
}

export type FollowersPoint = { day: string; followers: number }
export type PerformancePost = {
  id: string
  posted_at: string
  views: number | null
  outlier_tier: OutlierTier | null
  outlier_score: number | null
}
/** dow 0 = domingo … 6; bucket 0..7 = faixas de 3 h (São Paulo). */
export type HeatmapCell = { dow: number; bucket: number; median_score: number | null; posts: number }
export type RivalSummary = {
  account_id: string
  handle: string
  display_name: string | null
  avatar_url: string | null
  followers: number | null
  followers_growth: number | null
  posts: number
  median_views: number | null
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

/**
 * As funções do dashboard recebem só a conta (security invoker: a RLS vale dentro delas); a conta
 * vem da lista da company do workspace, então a company já está fixada por ela.
 */
export function useDashboardSummary(
  companyId: string,
  accountId: string | null,
  range: DashboardRange,
): UseQueryResult<DashboardSummary | null> {
  return useQuery({
    queryKey: dashboardKey(companyId, 'summary', accountId, ...rangeKey(range)),
    queryFn: async () => {
      const [row] = await rpc<Record<string, unknown>>('dashboard_summary', { p_account_id: accountId, ...rangeArgs(range) })
      if (!row) return null
      return {
        followers_now: num(row.followers_now),
        followers_start: num(row.followers_start),
        views: num(row.views),
        likes: num(row.likes),
        comments: num(row.comments),
        prev_views: num(row.prev_views),
        prev_likes: num(row.prev_likes),
        prev_comments: num(row.prev_comments),
        posts: num(row.posts) ?? 0,
      }
    },
    enabled: Boolean(companyId && accountId),
  })
}

export function useFollowersSeries(
  companyId: string,
  accountId: string | null,
  range: DashboardRange,
): UseQueryResult<FollowersPoint[]> {
  return useQuery({
    queryKey: dashboardKey(companyId, 'followers', accountId, ...rangeKey(range)),
    queryFn: async () => {
      const rows = await rpc<{ day: string; followers: number }>('followers_series', {
        p_account_id: accountId,
        ...rangeArgs(range),
      })
      return rows.map((r) => ({ day: r.day, followers: Number(r.followers) }))
    },
    enabled: Boolean(companyId && accountId),
  })
}

/** Views por post publicado no período (barras), em ordem de publicação. */
export function usePostsPerformance(
  companyId: string,
  accountId: string | null,
  range: DashboardRange,
): UseQueryResult<PerformancePost[]> {
  return useQuery({
    queryKey: dashboardKey(companyId, 'performance', accountId, ...rangeKey(range)),
    queryFn: async () => {
      const { data, error } = await getSupabaseBrowser()
        .from('post_with_score')
        .select('id, posted_at, views, outlier_tier, outlier_score')
        .eq('company_id', companyId)
        .eq('account_id', accountId!)
        .gte('posted_at', range.from.toISOString())
        .lt('posted_at', range.to.toISOString())
        .order('posted_at', { ascending: true })
      if (error) throw error
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        id: String(r.id),
        posted_at: String(r.posted_at),
        views: num(r.views),
        outlier_tier: (r.outlier_tier as OutlierTier | null) ?? null,
        outlier_score: num(r.outlier_score),
      }))
    },
    enabled: Boolean(companyId && accountId),
  })
}

/** Os 5 posts do período com mais views. */
export function useTopPosts(
  companyId: string,
  accountId: string | null,
  range: DashboardRange,
): UseQueryResult<PostListItem[]> {
  return useQuery({
    queryKey: dashboardKey(companyId, 'top', accountId, ...rangeKey(range)),
    queryFn: async () => {
      const { data, error } = await postsQuery(companyId)
        .eq('account_id', accountId!)
        .gte('posted_at', range.from.toISOString())
        .lt('posted_at', range.to.toISOString())
        .order('views', { ascending: false, nullsFirst: false })
        .order('posted_at', { ascending: false, nullsFirst: false })
        .limit(TOP_LIMIT)
      if (error) throw error
      return ((data ?? []) as unknown as PostQueryRow[]).map(toItem)
    },
    enabled: Boolean(companyId && accountId),
  })
}

/** "Agora" fixo por montagem: janelas relativas ("últimos 30 dias") sem trocar a chave a cada render. */
function useMountTime(): number {
  const [now] = useState(() => Date.now())
  return now
}

/** Posts Viral e Hit dos últimos 30 dias, meus e dos rivais (independe do período e da conta). */
export function useRecentOutliers(companyId: string): UseQueryResult<PostListItem[]> {
  const now = useMountTime()
  const since = new Date(now - OUTLIERS_DAYS * DAY_MS).toISOString()
  return useQuery({
    queryKey: dashboardKey(companyId, 'outliers', since),
    queryFn: async () => {
      const { data, error } = await postsQuery(companyId)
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
  })
}

export function usePostingHeatmap(
  companyId: string,
  accountId: string | null,
  range: DashboardRange,
): UseQueryResult<HeatmapCell[]> {
  return useQuery({
    queryKey: dashboardKey(companyId, 'heatmap', accountId, ...rangeKey(range)),
    queryFn: async () => {
      const rows = await rpc<Record<string, unknown>>('posting_heatmap', { p_account_id: accountId, ...rangeArgs(range) })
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
export function useRivalsSummary(companyId: string, range: DashboardRange): UseQueryResult<RivalSummary[]> {
  return useQuery({
    queryKey: dashboardKey(companyId, 'rivals', ...rangeKey(range)),
    queryFn: async () => {
      const rows = await rpc<Record<string, unknown>>('rivals_summary', { p_company_id: companyId, ...rangeArgs(range) })
      return rows.map((r) => ({
        account_id: String(r.account_id),
        handle: String(r.handle),
        display_name: (r.display_name as string | null) ?? null,
        avatar_url: (r.avatar_url as string | null) ?? null,
        followers: num(r.followers),
        followers_growth: num(r.followers_growth),
        posts: num(r.posts) ?? 0,
        median_views: num(r.median_views),
      }))
    },
    enabled: Boolean(companyId),
  })
}

/** Os 5 posts do Reddit com maior score publicados nas últimas 24 h. */
export function useRedditToday(companyId: string): UseQueryResult<RedditPostItem[]> {
  const now = useMountTime()
  const since = new Date(now - DAY_MS).toISOString()
  return useQuery({
    queryKey: [...redditPostsKey(companyId), 'dashboard', since],
    queryFn: async () => {
      const { data, error } = await getSupabaseBrowser()
        .from('reddit_post')
        .select(
          'id, subreddit_id, title, body, score, num_comments, posted_at, url, ' +
            'subreddit:subreddit!reddit_post_company_id_subreddit_id_fkey!inner(name)',
        )
        .eq('company_id', companyId)
        .gte('posted_at', since)
        .order('score', { ascending: false, nullsFirst: false })
        .limit(TOP_LIMIT)
      if (error) throw error
      return (data ?? []) as unknown as RedditPostItem[]
    },
    enabled: Boolean(companyId),
  })
}

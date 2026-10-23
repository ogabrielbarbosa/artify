/**
 * Métricas oficiais do Instagram (C2): leitura de `post_latest_official` e
 * `official_summary` para o MCP. Quem grava é o job `official_insights`
 * (`packages/jobs`); aqui só se lê e formata. Milissegundos viram segundos com
 * 1 casa.
 */

import { sql as dsql } from 'drizzle-orm'
import { z } from 'zod'
import type { Tx } from '@repo/db'
import { fmtCompact, metricFields, metricWithReason, toSaoPauloIso, type NullReason } from './mcp/format.js'

const OFFICIAL_POST_METRICS = [
  'views',
  'reach',
  'saves',
  'shares',
  'reposts',
  'follows',
  'profile_visits',
  'avg_watch_seconds',
  'total_watch_seconds',
  'skip_rate',
] as const

export const OfficialPost = z
  .object({
    captured_at: z.string().describe('Quando o oficial foi lido (São Paulo). Os números da Meta têm até 48h de atraso.'),
    ...metricFields(OFFICIAL_POST_METRICS),
  })
  .describe(
    'Insights oficiais do Instagram (só a conta própria conectada): alcance, salvamentos, compartilhamentos, reposts, ' +
      'seguidores e visitas ao perfil (posts de feed), tempo assistido e taxa de pulo (reels).',
  )
export type OfficialPost = z.infer<typeof OfficialPost>

export const OfficialAccount = z
  .object({
    posts_with_data: z.number().int().describe('Posts do período com métricas oficiais.'),
    reach: z.number().nullable(),
    saves: z.number().nullable(),
    shares: z.number().nullable(),
    follows: z.number().nullable().describe('Seguidores ganhos pelos posts (feed).'),
    profile_visits: z.number().nullable(),
    median_reach: z.number().nullable(),
    median_avg_watch_seconds: z.number().nullable().describe('Mediana do tempo médio assistido dos reels, em segundos.'),
    last_captured_at: z.string().nullable(),
  })
  .describe('Resumo oficial do Instagram no período (só a conta própria conectada); até 48h de atraso.')
export type OfficialAccount = z.infer<typeof OfficialAccount>

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))
const seconds = (ms: unknown): number | null => {
  const n = num(ms)
  return n === null ? null : Math.round(n / 100) / 10
}
const pt = (n: number) => String(n).replace('.', ',')

/** Linha de `post_snapshot` → as colunas oficiais do snapshot do `get_post` (nulas no Apify). */
export function snapshotOfficialFields(s: Record<string, unknown>) {
  return {
    source: (s.source === 'official' ? 'official' : 'apify') as 'apify' | 'official',
    reach: num(s.reach),
    saves: num(s.saves),
    reposts: num(s.reposts),
    follows: num(s.follows),
    profile_visits: num(s.profile_visits),
    avg_watch_seconds: seconds(s.avg_watch_ms),
    total_watch_seconds: seconds(s.total_watch_ms),
    skip_rate: num(s.skip_rate),
  }
}

/** O oficial mais recente do post, ou `null`. No reel, follows/visitas não existem; no feed, tempo assistido e pulo. */
export async function readPostOfficial(tx: Tx, companyId: string, postId: string, format: string): Promise<OfficialPost | null> {
  const [o] = await tx.execute<Record<string, unknown>>(dsql`
    select * from public.post_latest_official where post_id = ${postId}::uuid and company_id = ${companyId}::uuid
  `)
  if (!o) return null
  const isReel = format === 'reel'
  const feedOnly: NullReason = isReel ? 'not_exposed_by_platform' : 'not_provided'
  const reelOnly: NullReason = isReel ? 'not_provided' : 'not_exposed_by_platform'
  return {
    captured_at: toSaoPauloIso(o.captured_at as string)!,
    ...metricWithReason('views', num(o.views)),
    ...metricWithReason('reach', num(o.reach)),
    ...metricWithReason('saves', num(o.saves)),
    ...metricWithReason('shares', num(o.shares)),
    ...metricWithReason('reposts', num(o.reposts)),
    ...metricWithReason('follows', isReel ? null : num(o.follows), feedOnly),
    ...metricWithReason('profile_visits', isReel ? null : num(o.profile_visits), feedOnly),
    ...metricWithReason('avg_watch_seconds', isReel ? seconds(o.avg_watch_ms) : null, reelOnly),
    ...metricWithReason('total_watch_seconds', isReel ? seconds(o.total_watch_ms) : null, reelOnly),
    ...metricWithReason('skip_rate', isReel ? num(o.skip_rate) : null, reelOnly),
  }
}

/** "Oficial (até 48h de atraso): alcance 8,1 mil, 312 salvamentos, 95 compartilhamentos, 41 seguidores, 7,4 s assistidos em média." */
export function officialPostLine(o: OfficialPost): string {
  const parts = [
    o.reach !== null ? `alcance ${fmtCompact(o.reach)}` : null,
    o.saves !== null ? `${fmtCompact(o.saves)} salvamentos` : null,
    o.shares !== null ? `${fmtCompact(o.shares)} compartilhamentos` : null,
    o.follows !== null ? `${fmtCompact(o.follows)} seguidores` : null,
    o.avg_watch_seconds !== null ? `${pt(o.avg_watch_seconds)} s assistidos em média` : null,
  ].filter(Boolean)
  return `Oficial (até 48h de atraso): ${parts.length ? parts.join(', ') : 'sem números ainda'}.`
}

/** `official_summary` da conta no período; `null` sem post com oficial. */
export async function readAccountOfficial(tx: Tx, accountId: string, from: string, to: string): Promise<OfficialAccount | null> {
  const [s] = await tx.execute<Record<string, unknown>>(dsql`
    select * from public.official_summary(${accountId}::uuid, ${from}::timestamptz, ${to}::timestamptz)
  `)
  if (!s || !num(s.posts_with_data)) return null
  return {
    posts_with_data: num(s.posts_with_data)!,
    reach: num(s.reach),
    saves: num(s.saves),
    shares: num(s.shares),
    follows: num(s.follows),
    profile_visits: num(s.profile_visits),
    median_reach: num(s.median_reach),
    median_avg_watch_seconds: seconds(s.median_avg_watch_ms),
    last_captured_at: toSaoPauloIso((s.last_captured_at as string | null) ?? null),
  }
}

/** "Instagram oficial (até 48h de atraso), 2 posts: alcance 11,1 mil, 322 salvamentos, …; tempo médio assistido 7,4 s." */
export function officialAccountLine(o: OfficialAccount): string {
  const parts = [
    `alcance ${fmtCompact(o.reach)}`,
    `${fmtCompact(o.saves)} salvamentos`,
    `${fmtCompact(o.shares)} compartilhamentos`,
    `${fmtCompact(o.follows)} seguidores pelos posts`,
  ]
  const watch = o.median_avg_watch_seconds === null ? '' : `; tempo médio assistido ${pt(o.median_avg_watch_seconds)} s`
  return `Instagram oficial (até 48h de atraso), ${o.posts_with_data} posts: ${parts.join(', ')}${watch}.`
}

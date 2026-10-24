/**
 * Curva do post (C1): o valor do post em 1, 3, 7, 14 e 28 dias de vida e a
 * comparação com a própria conta na mesma idade. A regra (faixa de tolerância
 * de cada marco, base de até 20 posts anteriores com pelo menos 5) vive no SQL
 * (`post_growth`, `post_growth_baseline`); aqui só se lê e formata.
 */

import { sql as dsql } from 'drizzle-orm'
import type { Tx } from '@repo/db'
import { toSaoPauloIso } from './mcp/format.js'

/** Marcos da curva, em dias desde a publicação (espelhado no SQL). */
export const GROWTH_DAYS = [1, 3, 7, 14, 28] as const
export type GrowthDay = (typeof GROWTH_DAYS)[number]

/** Por que o ponto é nulo: idade não alcançada, sem coleta na faixa do marco ou snapshot sem a métrica. */
export type GrowthMissing = 'not_reached' | 'no_snapshot' | 'metric_null'

export type GrowthPoint = {
  day: GrowthDay
  value: number | null
  /** ISO de São Paulo do snapshot usado. */
  captured_at: string | null
  /** Idade real do post no snapshot usado, em horas (1 casa). */
  age_hours: number | null
  missing: GrowthMissing | null
  /** Mediana da conta no mesmo marco (2 casas); nula com menos de 5 posts anteriores com o marco. */
  baseline_median: number | null
  baseline_posts: number
  /** `value / baseline_median`, 2 casas; nula sem base ou com base 0. */
  ratio: number | null
  /** C2: fonte do snapshot usado (`official` = Instagram oficial); nula sem snapshot. */
  source: 'apify' | 'official' | null
}

export type PostGrowth = { metric: 'views' | 'engagement'; points: GrowthPoint[] }

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))

/** Ainda não chegou na idade → `not_reached`; sem snapshot → `no_snapshot`; snapshot sem métrica → `metric_null`. */
export function growthMissing(r: { reached: boolean; captured_at: unknown; value: unknown }): GrowthMissing | null {
  if (!r.reached) return 'not_reached'
  if (r.captured_at === null || r.captured_at === undefined) return 'no_snapshot'
  if (r.value === null || r.value === undefined) return 'metric_null'
  return null
}

/** Razão do valor sobre a base (2 casas); nula sem um dos dois ou com base 0. */
export function growthRatio(value: number | null, baseline: number | null): number | null {
  if (value === null || baseline === null || baseline === 0) return null
  return round(value / baseline, 2)
}

/**
 * Curva do post `postId` da company `companyId` (a RLS é teto: o filtro de
 * company é daqui). Post sem `posted_at` (ou fora da company) → `points: []`.
 */
export async function readGrowth(tx: Tx, companyId: string, postId: string): Promise<PostGrowth> {
  const [post] = await tx.execute<{ platform: 'instagram' | 'linkedin'; posted_at: string | null }>(dsql`
    select platform, posted_at from public.post where id = ${postId}::uuid and company_id = ${companyId}::uuid
  `)
  const metric = post?.platform === 'linkedin' ? 'engagement' : 'views'
  if (!post?.posted_at) return { metric, points: [] }

  const rows = await tx.execute<{
    day: number
    reached: boolean
    captured_at: string | null
    value: string | null
    source: 'apify' | 'official' | 'official_basic' | null
  }>(dsql`
    select g.day, g.reached, g.captured_at, g.value, g.source
    from public.post_growth(array[${postId}::uuid]) g
    order by g.day
  `)
  const base = await tx.execute<{ day: number; baseline_median: string | null; posts: number }>(dsql`
    select day, baseline_median, posts from public.post_growth_baseline(${postId}::uuid)
  `)
  const baseByDay = new Map([...base].map((b) => [b.day, b]))
  const postedAt = new Date(post.posted_at).getTime()

  return {
    metric,
    points: [...rows].map((r) => {
      const value = num(r.value)
      const b = baseByDay.get(r.day)
      const median = num(b?.baseline_median)
      const capturedMs = r.captured_at === null ? null : new Date(r.captured_at).getTime()
      return {
        day: r.day as GrowthDay,
        value,
        captured_at: toSaoPauloIso(r.captured_at),
        age_hours: capturedMs === null ? null : round((capturedMs - postedAt) / 3_600_000, 1),
        missing: growthMissing(r),
        baseline_median: median === null ? null : round(median, 2),
        baseline_posts: b?.posts ?? 0,
        ratio: growthRatio(value, median),
        // F — `official_basic` (sync da conta conectada, sem insights) é métrica pública: sai como `apify`.
        source: r.source === null || r.source === undefined ? null : r.source === 'official' ? ('official' as const) : ('apify' as const),
      }
    }),
  }
}

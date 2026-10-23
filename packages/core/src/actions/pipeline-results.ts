import { sql as dsql, type SQL } from 'drizzle-orm'
import { withUser, type Platform } from '@repo/db'
import type { RequestContext } from '../context.js'
import { toSaoPauloIso } from '../mcp/format.js'
import { ARCHETYPE_NAMES } from '../research.js'
import { ActionError, type ActionDeps } from './deps.js'

// A — ciclo de aprendizado: quanto rendeu o card publicado e de onde vêm os acertos.

export const RESULT_MATURE_DAYS = 14 // mesmo valor de BRIEF_MATURE_DAYS (packages/jobs/src/config.ts)
const RESULT_HIT = 2
const PERIOD_DEFAULT = 90
const PERIOD_MIN = 7
const PERIOD_MAX = 365

export type OutlierTier = 'viral' | 'hit' | 'above_average' | 'average' | 'below_average'
type CardSource = 'own' | 'rival' | 'reference' | 'reddit' | 'free' | 'research'
type CardFormat = 'reel' | 'carousel' | 'text' | 'image' | 'document' | 'video'

export type CardResult = {
  post_id: string
  url: string | null
  posted_at: string | null
  score_metric: 'views' | 'engagement'
  metric_value: number | null
  views: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  outlier_score: number | null
  outlier_tier: OutlierTier | null
  /** `posted_at` há menos de 14 dias: o número ainda sobe. */
  maturing: boolean
}

/** `left join lateral` em `post_with_score` pelo `published_post_id` do card (alias `r`). */
export function cardResultJoin(cardAlias = 'c'): SQL {
  const c = dsql.raw(cardAlias)
  return dsql`
    left join lateral (
      select ps.id, ps.url, ps.posted_at, ps.score_metric, ps.views, ps.likes, ps.comments, ps.shares,
        ps.outlier_score, ps.outlier_tier,
        public.post_score_metric(ps.platform, ps.views, ps.likes, ps.comments, ps.shares) as metric_value,
        (ps.posted_at > now() - make_interval(days => ${RESULT_MATURE_DAYS})) as maturing
      from public.post_with_score ps
      where ps.id = ${c}.published_post_id and ps.company_id = ${c}.company_id
    ) r on true`
}

/** Colunas do `cardResultJoin`, prefixadas `r_`. */
export const CARD_RESULT_COLUMNS: SQL = dsql`
  r.id as r_post_id, r.url as r_url, r.posted_at as r_posted_at, r.score_metric as r_score_metric,
  r.metric_value as r_metric_value, r.views as r_views, r.likes as r_likes, r.comments as r_comments,
  r.shares as r_shares, r.outlier_score as r_outlier_score, r.outlier_tier as r_outlier_tier, r.maturing as r_maturing`

export type CardResultRow = {
  r_post_id: string | null
  r_url: string | null
  r_posted_at: Date | string | null
  r_score_metric: 'views' | 'engagement' | null
  r_metric_value: number | string | null
  r_views: number | null
  r_likes: number | null
  r_comments: number | null
  r_shares: number | null
  r_outlier_score: number | string | null
  r_outlier_tier: OutlierTier | null
  r_maturing: boolean | null
}

const num = (v: number | string | null) => (v === null ? null : Number(v))

/** Resultado do card a partir das colunas `r_*`; nulo sem post ligado. */
export function toCardResult(row: CardResultRow): CardResult | null {
  if (!row.r_post_id) return null
  return {
    post_id: row.r_post_id,
    url: row.r_url,
    posted_at: toSaoPauloIso(row.r_posted_at),
    score_metric: row.r_score_metric ?? 'views',
    metric_value: num(row.r_metric_value),
    views: row.r_views,
    likes: row.r_likes,
    comments: row.r_comments,
    shares: row.r_shares,
    outlier_score: num(row.r_outlier_score),
    outlier_tier: row.r_outlier_tier,
    maturing: row.r_maturing === true,
  }
}

export type ResultRow = {
  card_id: string
  title: string
  source_type: CardSource
  format: CardFormat
  parent_card_id: string | null
  archetypes: number[] | null
  linked: boolean
  maturing: boolean
  outlier_score: number | null
}

export type ResultGroup = {
  key: string
  label: string
  n: number
  median_outlier: number
  hits: number
  hit_rate: number
  small: boolean
  best: { card_id: string; title: string; outlier_score: number } | null
}

export type PipelineResults = {
  period_days: number
  platform: Platform | null
  totals: { published: number; unlinked: number; maturing: number; unmeasured: number; measured: number }
  by_source: ResultGroup[]
  by_archetype: ResultGroup[]
  by_format: ResultGroup[]
  by_lineage: ResultGroup[]
}

const SOURCE: Record<CardSource, [string, string]> = {
  research: ['research', 'Pesquisa do dia'],
  own: ['own', 'Meu post'],
  rival: ['inspiration', 'Inspiração'],
  reference: ['inspiration', 'Inspiração'],
  reddit: ['reddit', 'Reddit'],
  free: ['free', 'Livre'],
}
const FORMAT: Record<CardFormat, string> = {
  reel: 'Reel',
  carousel: 'Carrossel',
  text: 'Texto',
  image: 'Imagem',
  document: 'Documento',
  video: 'Vídeo',
}

function median(xs: number[]): number {
  const s = [...xs].sort((x, y) => x - y)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

type Measured = ResultRow & { outlier_score: number }

function groups(rows: Measured[], keysOf: (r: Measured) => [string, string][]): ResultGroup[] {
  const by = new Map<string, { label: string; rows: Measured[] }>()
  for (const r of rows) {
    for (const [key, label] of keysOf(r)) {
      const g = by.get(key) ?? { label, rows: [] }
      g.rows.push(r)
      by.set(key, g)
    }
  }
  return [...by.entries()]
    .map(([key, g]) => {
      const best = [...g.rows].sort((x, y) => y.outlier_score - x.outlier_score)[0]!
      const hits = g.rows.filter((r) => r.outlier_score >= RESULT_HIT).length
      return {
        key,
        label: g.label,
        n: g.rows.length,
        median_outlier: median(g.rows.map((r) => r.outlier_score)),
        hits,
        hit_rate: hits / g.rows.length,
        small: g.rows.length < 3,
        best: { card_id: best.card_id, title: best.title, outlier_score: best.outlier_score },
      }
    })
    // Amostra pequena (menos de 3) nunca é o melhor grupo: vai depois das outras.
    .sort((x, y) => Number(x.small) - Number(y.small) || y.median_outlier - x.median_outlier || y.n - x.n)
}

/**
 * Totais (partição: sem post → `unlinked`; post com menos de 14 dias → `maturing`;
 * sem multiplicador → `unmeasured`; o resto → `measured`) e grupos sobre os medidos.
 */
export function summarizeResults(rows: ResultRow[]): Omit<PipelineResults, 'period_days' | 'platform'> {
  const totals = { published: rows.length, unlinked: 0, maturing: 0, unmeasured: 0, measured: 0 }
  const measured: Measured[] = []
  for (const r of rows) {
    if (!r.linked) totals.unlinked++
    else if (r.maturing) totals.maturing++
    else if (r.outlier_score === null) totals.unmeasured++
    else {
      totals.measured++
      measured.push(r as Measured)
    }
  }
  return {
    totals,
    by_source: groups(measured, (r) => [SOURCE[r.source_type]]),
    by_archetype: groups(measured, (r) =>
      [...new Set(r.archetypes ?? [])].map((n) => [String(n), ARCHETYPE_NAMES[n] ?? `#${n}`] as [string, string]),
    ),
    by_format: groups(measured, (r) => [[r.format, FORMAT[r.format] ?? r.format]]),
    by_lineage: groups(measured, (r) => [r.parent_card_id ? ['variation', 'Variação'] : ['original', 'Original']]),
  }
}

/**
 * Resultados dos cards publicados da company (como o usuário). Com post ligado,
 * a janela é pela data do post; sem post, pela `updated_at` do card.
 */
export async function getPipelineResults(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { platform?: Platform; periodDays?: number } = {},
): Promise<PipelineResults> {
  const periodDays = a.periodDays ?? PERIOD_DEFAULT
  if (!Number.isInteger(periodDays) || periodDays < PERIOD_MIN || periodDays > PERIOD_MAX) {
    throw new ActionError('invalid_body', `period_days: de ${PERIOD_MIN} a ${PERIOD_MAX}`)
  }
  const rows = await withUser(deps.sql, ctx.userId, (tx) =>
    tx.execute<{
      card_id: string
      title: string
      source_type: CardSource
      format: CardFormat
      parent_card_id: string | null
      archetypes: number[] | null
      linked: boolean
      maturing: boolean | null
      outlier_score: number | string | null
    }>(dsql`
      select c.id as card_id, c.title, c.source_type, c.format, c.parent_card_id, ri.archetypes,
        (r.id is not null) as linked, r.maturing, r.outlier_score
      from public.pipeline_card c
      ${cardResultJoin('c')}
      left join public.research_idea ri on ri.id = c.source_research_idea_id and ri.company_id = c.company_id
      where c.company_id = ${ctx.companyId}::uuid and c.status = 'published'
        ${a.platform ? dsql`and c.platform = ${a.platform}::public.platform` : dsql``}
        and case when r.id is not null
          then r.posted_at >= now() - make_interval(days => ${periodDays})
          else c.updated_at >= now() - make_interval(days => ${periodDays}) end`),
  )
  const summary = summarizeResults(
    [...rows].map((r) => ({ ...r, maturing: r.maturing === true, outlier_score: num(r.outlier_score) })),
  )
  return { period_days: periodDays, platform: a.platform ?? null, ...summary }
}

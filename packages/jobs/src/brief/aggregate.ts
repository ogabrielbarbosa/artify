import { BRIEF_HIT, BRIEF_TOP_POSTS, BRIEF_TOPICS_MAX } from '../config.js'

export type OutlierTierName = 'viral' | 'hit' | 'above_average' | 'average' | 'below_average'

/** Post próprio maduro, com outlier e a análise vigente, como o brief o enxerga. */
export type BriefPost = {
  postId: string
  url: string | null
  format: string
  caption: string | null
  postedAt: Date
  /** De `post.duration_seconds`. */
  durationSeconds: number | null
  /** Views (Instagram) ou engajamento (LinkedIn). */
  metricValue: number | null
  outlierScore: number
  outlierTier: OutlierTierName
  /** Modelo da análise vigente. */
  model: string
  hookStructure: string | null
  visualFormat: string | null
  contentStructure: string | null
  topic: string | null
  spokenHook: string | null
  textHook: string | null
  hookFramework: string | null
}

export type BriefInput = { posts: BriefPost[]; maturingCount: number }

export type BriefDimension = 'hook_structure' | 'content_structure' | 'format' | 'visual_format' | 'duration' | 'topic'

export type BriefGroup = {
  key: string
  n: number
  medianOutlier: number
  hits: number
  hitRate: number
  /** Menos de 3 posts: aparece, mas não é padrão. */
  small: boolean
  best: BriefPost
  worst: BriefPost
}

/** `p1`…`pN`: como o Gemini cita os posts. */
export type BriefRef = { ref: string; post: BriefPost }

export type BriefAggregates = {
  overview: { posts: number; medianMetric: number | null; hits: number; maturingCount: number }
  dimensions: Record<BriefDimension, BriefGroup[]>
  top: BriefRef[]
  bottom: BriefRef[]
  /** União de topo e fundo, sem repetir; `p1` é o melhor. */
  refs: BriefRef[]
}

export const DIMENSIONS: BriefDimension[] = ['hook_structure', 'content_structure', 'format', 'visual_format', 'duration', 'topic']

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

export function durationBucket(seconds: number): '0–15' | '16–30' | '31–45' | '46–60' | '60+' {
  if (seconds <= 15) return '0–15'
  if (seconds <= 30) return '16–30'
  if (seconds <= 45) return '31–45'
  if (seconds <= 60) return '46–60'
  return '60+'
}

const isHit = (p: BriefPost) => p.outlierScore >= BRIEF_HIT

const KEY_OF: Record<BriefDimension, (p: BriefPost) => string | null> = {
  hook_structure: (p) => p.hookStructure?.trim() || null,
  content_structure: (p) => p.contentStructure?.trim() || null,
  format: (p) => p.format,
  visual_format: (p) => p.visualFormat?.trim() || null,
  duration: (p) => (p.durationSeconds === null ? null : durationBucket(p.durationSeconds)),
  topic: (p) => p.topic?.trim().toLowerCase() || null,
}

function groupBy(posts: BriefPost[], keyOf: (p: BriefPost) => string | null): BriefGroup[] {
  const by = new Map<string, BriefPost[]>()
  for (const p of posts) {
    const k = keyOf(p)
    if (k !== null) by.set(k, [...(by.get(k) ?? []), p])
  }
  return [...by.entries()].map(([key, ps]) => {
    const sorted = [...ps].sort((a, b) => b.outlierScore - a.outlierScore)
    const hits = ps.filter(isHit).length
    return {
      key,
      n: ps.length,
      medianOutlier: median(ps.map((p) => p.outlierScore)),
      hits,
      hitRate: hits / ps.length,
      small: ps.length < 3,
      best: sorted[0]!,
      worst: sorted.at(-1)!,
    }
  })
}

/** Amostra pequena (menos de 3) nunca é o melhor grupo: vai depois das outras. */
const byMedian = (a: BriefGroup, b: BriefGroup) => Number(a.small) - Number(b.small) || b.medianOutlier - a.medianOutlier || b.n - a.n

/** Agregados do brief, puros: a seleção e os filtros já foram feitos em SQL. */
export function aggregateBrief(input: BriefInput): BriefAggregates {
  const { posts } = input
  const dimensions = Object.fromEntries(
    DIMENSIONS.map((d) => {
      let groups = groupBy(posts, KEY_OF[d])
      if (d === 'topic') groups = groups.sort((a, b) => b.n - a.n).slice(0, BRIEF_TOPICS_MAX)
      return [d, groups.sort(byMedian)]
    }),
  ) as Record<BriefDimension, BriefGroup[]>

  const ranked = [...posts].sort((a, b) => b.outlierScore - a.outlierScore || a.postId.localeCompare(b.postId))
  const topPosts = ranked.slice(0, BRIEF_TOP_POSTS)
  const bottomPosts = [...ranked].reverse().slice(0, BRIEF_TOP_POSTS)
  const refs: BriefRef[] = []
  const refOf = new Map<string, BriefRef>()
  for (const p of [...topPosts, ...[...bottomPosts].reverse()]) {
    if (refOf.has(p.postId)) continue
    const r = { ref: `p${refs.length + 1}`, post: p }
    refs.push(r)
    refOf.set(p.postId, r)
  }
  const metrics = posts.flatMap((p) => (p.metricValue === null ? [] : [p.metricValue]))
  return {
    overview: {
      posts: posts.length,
      medianMetric: metrics.length ? median(metrics) : null,
      hits: posts.filter(isHit).length,
      maturingCount: input.maturingCount,
    },
    dimensions,
    top: topPosts.map((p) => refOf.get(p.postId)!),
    bottom: bottomPosts.map((p) => refOf.get(p.postId)!),
    refs,
  }
}

/**
 * Insights de mídia da Instagram API with Instagram Login (C2). Funções puras:
 * quais métricas pedir por tipo de mídia, como ler a resposta (as duas formas,
 * `values[0].value` e `total_value.value`), o mapa para as colunas do
 * `post_snapshot` e o uso da cota nos headers. Nunca chamado em teste com a Meta.
 */
import type { IgMedia } from './instagram.js'

/**
 * Métricas pedidas por tipo. `impressions` saiu da API de mídia em 2024-07-02;
 * `total_interactions`, `profile_activity` e `crossposted_views` ficam de fora.
 */
export const MEDIA_METRICS = {
  FEED: ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'reposts', 'follows', 'profile_visits'],
  REELS: [
    'views',
    'reach',
    'likes',
    'comments',
    'shares',
    'saved',
    'reposts',
    'ig_reels_avg_watch_time',
    'ig_reels_video_view_total_time',
    'reels_skip_rate',
  ],
} as const

/** `REELS` para reel; `FEED` para imagem, carrossel (o álbum inteiro) e vídeo de feed; story e anúncio → `null`. */
export function mediaMetricsFor(m: Pick<IgMedia, 'mediaType' | 'mediaProductType'>): readonly string[] | null {
  if (m.mediaProductType === 'REELS') return MEDIA_METRICS.REELS
  if (m.mediaProductType === 'STORY' || m.mediaProductType === 'AD') return null
  return MEDIA_METRICS.FEED
}

const numberOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Corpo de `/{media-id}/insights` → `{ métrica: valor }`; toda métrica pedida vira chave (ausente → `null`). */
export function parseInsights(body: unknown, metrics: readonly string[]): Record<string, number | null> {
  const out: Record<string, number | null> = Object.fromEntries(metrics.map((m) => [m, null]))
  const data = (body as { data?: unknown } | null)?.data
  if (!Array.isArray(data)) return out
  for (const item of data as Record<string, unknown>[]) {
    const name = typeof item?.name === 'string' ? item.name : null
    if (!name || !(name in out)) continue
    const values = item.values as { value?: unknown }[] | undefined
    const total = item.total_value as { value?: unknown } | undefined
    out[name] = numberOrNull(Array.isArray(values) ? values[0]?.value : undefined) ?? numberOrNull(total?.value)
  }
  return out
}

/** Métricas oficiais nas colunas do `post_snapshot` (camelCase). */
export type OfficialPostMetrics = {
  views: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  reach: number | null
  saves: number | null
  reposts: number | null
  follows: number | null
  profileVisits: number | null
  avgWatchMs: number | null
  totalWatchMs: number | null
  /** 0–100, como a API devolve. */
  skipRate: number | null
}

export function toPostMetrics(i: Record<string, number | null>): OfficialPostMetrics {
  const g = (k: string) => i[k] ?? null
  return {
    views: g('views'),
    likes: g('likes'),
    comments: g('comments'),
    shares: g('shares'),
    reach: g('reach'),
    saves: g('saved'),
    reposts: g('reposts'),
    follows: g('follows'),
    profileVisits: g('profile_visits'),
    avgWatchMs: g('ig_reels_avg_watch_time'),
    totalWatchMs: g('ig_reels_video_view_total_time'),
    skipRate: g('reels_skip_rate'),
  }
}

/** Percentual da cota usada: `X-App-Usage` (app) e `X-Business-Use-Case-Usage` (conta). */
export type IgUsage = { appPct: number | null; bucPct: number | null }

const maxPct = (o: unknown): number | null => {
  if (!o || typeof o !== 'object') return null
  const r = o as Record<string, unknown>
  const vals = [r.call_count, r.total_cputime, r.total_time].map(numberOrNull).filter((v): v is number => v !== null)
  return vals.length ? Math.max(...vals) : null
}

const parseJson = (s: string | null): unknown => {
  if (s === null) return undefined
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}

/** Headers de uso → percentuais (máximo de call_count/total_cputime/total_time); sem os dois headers → `null`. */
export function parseUsage(h: Headers): IgUsage | null {
  const app = h.get('x-app-usage')
  const buc = h.get('x-business-use-case-usage')
  if (app === null && buc === null) return null
  const bucBody = parseJson(buc)
  let bucPct: number | null = null
  if (bucBody && typeof bucBody === 'object') {
    for (const entries of Object.values(bucBody as Record<string, unknown>)) {
      for (const e of Array.isArray(entries) ? entries : []) {
        const p = maxPct(e)
        if (p !== null) bucPct = bucPct === null ? p : Math.max(bucPct, p)
      }
    }
  }
  return { appPct: maxPct(parseJson(app)), bucPct }
}

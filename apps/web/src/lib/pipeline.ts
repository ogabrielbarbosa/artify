import type { CardStatus, OutlierTier, PlatformName } from './labels'

// A — ciclo de aprendizado: card parado e resultado do post publicado no quadro.

/** Mesmo valor do core (`STALE_CARD_DAYS` em packages/core/src/mcp/tools/workspace.ts). */
export const STALE_CARD_DAYS = 7
/** Mesmo valor do core (`RESULT_MATURE_DAYS` em packages/core/src/actions/pipeline-results.ts). */
export const RESULT_MATURE_DAYS = 14

const DAY_MS = 86_400_000

/**
 * Dias inteiros sem edição de um card em ideia/roteiro/pronto parado há mais de 7 dias;
 * `null` quando não está parado (publicado, editado há pouco ou planejado para o futuro).
 */
export function staleDays(
  card: { status: CardStatus; updated_at: string; planned_for: string | null },
  now: Date,
): number | null {
  if (card.status === 'published') return null
  if (card.planned_for && Date.parse(card.planned_for) >= now.getTime()) return null
  const elapsed = now.getTime() - Date.parse(card.updated_at)
  if (!(elapsed > STALE_CARD_DAYS * DAY_MS)) return null
  return Math.floor(elapsed / DAY_MS)
}

/** Post publicado ligado ao card, como o quadro lê de `post_with_score`. */
export type PublishedPostResult = {
  id: string
  platform: PlatformName
  score_metric: 'views' | 'engagement'
  views: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  outlier_score: number | null
  outlier_tier: OutlierTier | null
  posted_at: string | null
  url: string | null
  caption: string | null
  thumbnail_url: string | null
}

export type WebCardResult = {
  tier: OutlierTier | null
  score: number | null
  metric: 'views' | 'engagement'
  /** Views no Instagram; curtidas + 2·comentários + 3·compartilhamentos no LinkedIn. */
  value: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  postedAt: string | null
  /** Publicado há menos de 14 dias: o número ainda sobe. */
  maturing: boolean
  url: string | null
}

export function cardResultOf(p: PublishedPostResult, now: Date): WebCardResult {
  const engagement = p.score_metric === 'engagement' || p.platform === 'linkedin'
  const value = engagement
    ? p.likes === null && p.comments === null && p.shares === null
      ? null
      : (p.likes ?? 0) + 2 * (p.comments ?? 0) + 3 * (p.shares ?? 0)
    : p.views
  return {
    tier: p.outlier_tier,
    score: p.outlier_score,
    metric: engagement ? 'engagement' : 'views',
    value,
    likes: p.likes,
    comments: p.comments,
    shares: p.shares,
    postedAt: p.posted_at,
    maturing: p.posted_at !== null && now.getTime() - Date.parse(p.posted_at) < RESULT_MATURE_DAYS * DAY_MS,
    url: p.url,
  }
}

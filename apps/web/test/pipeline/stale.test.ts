import { describe, expect, it } from 'vitest'
import { cardResultOf, RESULT_MATURE_DAYS, STALE_CARD_DAYS, staleDays } from '../../src/lib/pipeline'

const NOW = new Date('2026-10-26T12:00:00.000Z')
const DAY = 86_400_000
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()

describe('staleDays', () => {
  it('7 dias exatos não é parado; um minuto a mais é', () => {
    expect(STALE_CARD_DAYS).toBe(7)
    expect(staleDays({ status: 'idea', updated_at: ago(7 * DAY), planned_for: null }, NOW)).toBeNull()
    expect(staleDays({ status: 'idea', updated_at: ago(7 * DAY + 60_000), planned_for: null }, NOW)).toBe(7)
    expect(staleDays({ status: 'script', updated_at: ago(19 * DAY), planned_for: null }, NOW)).toBe(19)
  })

  it('publicado não conta; planejado no futuro não conta; data perdida conta', () => {
    expect(staleDays({ status: 'published', updated_at: ago(30 * DAY), planned_for: null }, NOW)).toBeNull()
    const future = new Date(NOW.getTime() + 14 * DAY).toISOString()
    expect(staleDays({ status: 'ready', updated_at: ago(30 * DAY), planned_for: future }, NOW)).toBeNull()
    expect(staleDays({ status: 'ready', updated_at: ago(30 * DAY), planned_for: ago(2 * DAY) }, NOW)).toBe(30)
  })
})

describe('cardResultOf', () => {
  const base = {
    id: 'p',
    platform: 'instagram' as const,
    score_metric: 'views' as const,
    views: 12300,
    likes: 10,
    comments: 5,
    shares: 2,
    outlier_score: 3.4,
    outlier_tier: 'hit' as const,
    posted_at: ago(20 * DAY),
    url: 'https://x',
    caption: null,
    thumbnail_url: null,
  }

  it('Instagram usa views; LinkedIn soma o engajamento', () => {
    expect(cardResultOf(base, NOW)).toMatchObject({ metric: 'views', value: 12300, maturing: false, score: 3.4, tier: 'hit' })
    const li = cardResultOf({ ...base, platform: 'linkedin', score_metric: 'engagement', views: null }, NOW)
    expect(li).toMatchObject({ metric: 'engagement', value: 26 })
    const none = cardResultOf({ ...base, platform: 'linkedin', score_metric: 'engagement', likes: null, comments: null, shares: null }, NOW)
    expect(none.value).toBeNull()
  })

  it('post com menos de 14 dias está medindo', () => {
    expect(RESULT_MATURE_DAYS).toBe(14)
    expect(cardResultOf({ ...base, posted_at: ago(3 * DAY) }, NOW).maturing).toBe(true)
  })
})

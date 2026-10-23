import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { GrowthCurve } from '@/components/library/GrowthCurve'
import { OfficialPostMetrics } from '@/components/library/OfficialPostMetrics'
import { dailySnapshots, latestOfficial } from '@/lib/official'
import type { PostGrowthPoint, PostSnapshotPoint } from '@/lib/queries/posts'

// Métricas oficiais do Instagram no detalhe do post (C2).

const S = (captured_at: string, over: Partial<PostSnapshotPoint> = {}): PostSnapshotPoint => ({
  captured_at,
  views: 100,
  likes: 1,
  comments: 1,
  shares: 1,
  source: 'apify',
  reach: null,
  saves: null,
  reposts: null,
  follows: null,
  profile_visits: null,
  avg_watch_ms: null,
  total_watch_ms: null,
  skip_rate: null,
  ...over,
})

describe('dailySnapshots', () => {
  it('um ponto por dia de SP, preferindo o oficial', () => {
    // 07h e 10h SP do dia 8 (10h e 13h UTC)
    const out = dailySnapshots([
      S('2026-10-08T10:00:00Z', { source: 'official', views: 900 }),
      S('2026-10-08T13:00:00Z', { views: 800 }),
    ])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ source: 'official', views: 900 })
  })

  it('23h30 SP e 00h30 SP do dia seguinte são dias diferentes', () => {
    const out = dailySnapshots([
      S('2026-10-09T02:30:00Z', { views: 1 }), // 23h30 SP do dia 8
      S('2026-10-09T03:30:00Z', { source: 'official', views: 2 }), // 00h30 SP do dia 9
    ])
    expect(out.map((p) => p.views)).toEqual([1, 2])
  })

  it('sem oficial no dia, o Apify mais recente', () => {
    const out = dailySnapshots([S('2026-10-08T10:00:00Z', { views: 1 }), S('2026-10-08T20:00:00Z', { views: 5 })])
    expect(out.map((p) => p.views)).toEqual([5])
  })
})

describe('OfficialPostMetrics', () => {
  it('reel: alcance, salvamentos e tempo assistido, sem seguidores', () => {
    const snaps = [
      S('2026-10-08T10:00:00Z'),
      S('2026-10-09T10:00:00Z', { source: 'official', reach: 8100, saves: 312, shares: 95, avg_watch_ms: 7412, skip_rate: 38.5 }),
    ]
    expect(latestOfficial(snaps)!.reach).toBe(8100)
    render(<OfficialPostMetrics snapshots={snaps} format="reel" />)
    const region = screen.getByRole('region', { name: 'Métricas oficiais' })
    expect(within(region).getByText(/até 48h de atraso/)).toBeInTheDocument()
    expect(within(region).getByText('8.100')).toBeInTheDocument()
    expect(within(region).getByText('7,4 s')).toBeInTheDocument()
    expect(within(region).queryByText('Seguidores')).toBeNull()
  })

  it('carrossel: seguidores e visitas ao perfil, sem tempo assistido', () => {
    const snaps = [S('2026-10-09T10:00:00Z', { source: 'official', reach: 3000, follows: 41, profile_visits: 260 })]
    render(<OfficialPostMetrics snapshots={snaps} format="carousel" />)
    const region = screen.getByRole('region', { name: 'Métricas oficiais' })
    expect(within(region).getByText('Seguidores')).toBeInTheDocument()
    expect(within(region).getByText('41')).toBeInTheDocument()
    expect(within(region).queryByText('Tempo médio assistido')).toBeNull()
  })

  it('sem oficial não renderiza nada', () => {
    const { container } = render(<OfficialPostMetrics snapshots={[S('2026-10-09T10:00:00Z')]} format="reel" />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('GrowthCurve com fonte', () => {
  const P = (day: number, source: PostGrowthPoint['source']): PostGrowthPoint => ({
    day,
    value: source ? 100 : null,
    missing: source ? null : 'not_reached',
    baseline_median: null,
    baseline_posts: 0,
    ratio: null,
    source,
  })
  it('selo "oficial" só nos pontos dessa fonte', () => {
    render(<GrowthCurve points={[P(1, 'apify'), P(3, 'official'), P(7, null), P(14, null), P(28, null)]} />)
    const region = screen.getByRole('region', { name: 'Curva de crescimento' })
    expect(within(region).getAllByText('oficial')).toHaveLength(1)
  })
})

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { GrowthCurve } from '@/components/library/GrowthCurve'
import { toGrowthPoints, type PostGrowthPoint } from '@/lib/queries/posts'

const at = '2026-10-01T12:00:00Z'

describe('toGrowthPoints', () => {
  it('toGrowthPoints junta curva e base e calcula missing e ratio', () => {
    const points = toGrowthPoints(
      [
        { day: 1, reached: true, captured_at: at, value: '1200' },
        { day: 7, reached: true, captured_at: null, value: null },
        { day: 14, reached: true, captured_at: at, value: null },
        { day: 28, reached: false, captured_at: null, value: null },
        { day: 3, reached: true, captured_at: at, value: '450' },
      ],
      [
        { day: 1, baseline_median: '300', posts: 5 },
        { day: 3, baseline_median: '0', posts: 5 },
        { day: 7, baseline_median: null, posts: 0 },
        { day: 14, baseline_median: null, posts: 2 },
        { day: 28, baseline_median: null, posts: 0 },
      ],
    )
    expect(points.map((p) => p.day)).toEqual([1, 3, 7, 14, 28])
    expect(points[0]).toEqual({ day: 1, value: 1200, missing: null, baseline_median: 300, baseline_posts: 5, ratio: 4, source: null })
    expect(points[1]).toMatchObject({ value: 450, baseline_median: 0, ratio: null, missing: null })
    expect(points[2]).toMatchObject({ missing: 'no_snapshot', ratio: null })
    expect(points[3]).toMatchObject({ missing: 'metric_null', baseline_posts: 2 })
    expect(points[4]).toMatchObject({ missing: 'not_reached' })
  })

  it('post sem posted_at (nenhuma linha) → vazio', () => {
    expect(toGrowthPoints([], [])).toEqual([])
  })
})

const P = (over: Partial<PostGrowthPoint> & { day: number }): PostGrowthPoint => ({
  value: null,
  missing: null,
  baseline_median: null,
  baseline_posts: 0,
  ratio: null,
  source: null,
  ...over,
})

describe('GrowthCurve', () => {
  it('GrowthCurve mostra valor, razão colorida e os nulos', () => {
    render(
      <GrowthCurve
        points={[
          P({ day: 1, value: 12_300, baseline_median: 3075, baseline_posts: 5, ratio: 4 }),
          P({ day: 3, value: 450, ratio: 1 }),
          P({ day: 7, missing: 'no_snapshot' }),
          P({ day: 14, missing: 'metric_null' }),
          P({ day: 28, missing: 'not_reached' }),
        ]}
      />,
    )
    const region = screen.getByRole('region', { name: 'Curva de crescimento' })
    expect(region).toHaveTextContent('12,3 mil')
    expect(screen.getByText('4x')).toHaveClass('text-success')
    expect(screen.getByText('1x')).toHaveClass('text-text-secondary')
    expect(screen.getByText('sem coleta')).toBeInTheDocument()
    expect(screen.getByText('ainda não')).toBeInTheDocument()
    for (const d of ['1d', '3d', '7d', '14d', '28d']) expect(screen.getByRole('columnheader', { name: d })).toBeInTheDocument()
  })

  it('razão abaixo de 0,5 em vermelho', () => {
    render(<GrowthCurve points={[P({ day: 1, value: 40, baseline_median: 100, ratio: 0.4 })]} />)
    expect(screen.getByText('0,4x')).toHaveClass('text-error')
  })

  it('carregando mostra o esqueleto', () => {
    render(<GrowthCurve points={undefined} />)
    expect(screen.getByRole('region', { name: 'Curva de crescimento' })).not.toHaveTextContent('1d')
  })
})

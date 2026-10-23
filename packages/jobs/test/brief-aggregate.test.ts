import { describe, expect, it } from 'vitest'
import { aggregateBrief, durationBucket, median, type BriefPost } from '../src/brief/aggregate.js'
import { briefFingerprint } from '../src/brief/fingerprint.js'
import { BRIEF_TOPICS_MAX } from '../src/config.js'

let seq = 0
function post(over: Partial<BriefPost> = {}): BriefPost {
  seq++
  return {
    postId: `00000000-0000-0000-0000-${String(seq).padStart(12, '0')}`,
    url: `https://instagram.com/p/${seq}`,
    format: 'reel',
    caption: `legenda ${seq}`,
    postedAt: new Date('2026-09-01T12:00:00Z'),
    durationSeconds: null,
    metricValue: 1000,
    outlierScore: 1,
    outlierTier: 'average',
    model: 'm1',
    hookStructure: null,
    visualFormat: null,
    contentStructure: null,
    topic: null,
    spokenHook: null,
    textHook: null,
    hookFramework: null,
    ...over,
  }
}

describe('durationBucket', () => {
  it('faixas nas bordas', () => {
    expect(durationBucket(15)).toBe('0–15')
    expect(durationBucket(16)).toBe('16–30')
    expect(durationBucket(60)).toBe('46–60')
    expect(durationBucket(61)).toBe('60+')
  })
})

describe('median', () => {
  it('n ímpar e par', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([1, 2, 3, 4])).toBe(2.5)
  })
})

describe('aggregateBrief', () => {
  it('acerto com 2× exato e taxa de acerto', () => {
    const posts = [2, 1.99, 3].map((o) => post({ outlierScore: o, hookStructure: 'Choque' }))
    const g = aggregateBrief({ posts, maturingCount: 0 }).dimensions.hook_structure[0]!
    expect(g).toMatchObject({ key: 'Choque', n: 3, hits: 2, small: false })
    expect(g.hitRate).toBeCloseTo(2 / 3)
    expect(g.best.outlierScore).toBe(3)
    expect(g.worst.outlierScore).toBe(1.99)
  })

  it('grupo com menos de 3 posts é small', () => {
    const posts = [post({ hookStructure: 'A' }), post({ hookStructure: 'A' })]
    expect(aggregateBrief({ posts, maturingCount: 0 }).dimensions.hook_structure[0]!.small).toBe(true)
  })

  it('valor nulo não forma grupo; visual_format e duration somem sem valor', () => {
    const posts = [post({ hookStructure: null }), post({ hookStructure: 'B' })]
    const agg = aggregateBrief({ posts, maturingCount: 0 })
    expect(agg.dimensions.hook_structure.map((g) => g.key)).toEqual(['B'])
    expect(agg.dimensions.visual_format).toEqual([])
    expect(agg.dimensions.duration).toEqual([])
  })

  it('duração agrupa por faixa', () => {
    const posts = [post({ durationSeconds: 10 }), post({ durationSeconds: 20 }), post({ durationSeconds: 25 })]
    const keys = aggregateBrief({ posts, maturingCount: 0 }).dimensions.duration.map((g) => [g.key, g.n])
    expect(keys).toEqual(expect.arrayContaining([['0–15', 1], ['16–30', 2]]))
  })

  it('temas aparados e sem caixa; só os BRIEF_TOPICS_MAX com mais posts', () => {
    const same = [post({ topic: '  Agentes ' }), post({ topic: 'agentes' })]
    expect(aggregateBrief({ posts: same, maturingCount: 0 }).dimensions.topic).toMatchObject([{ key: 'agentes', n: 2 }])

    const many = Array.from({ length: 10 }, (_, i) =>
      Array.from({ length: i < 2 ? 1 : 3 }, () => post({ topic: `tema ${i}` })),
    ).flat()
    const topics = aggregateBrief({ posts: many, maturingCount: 0 }).dimensions.topic
    expect(topics).toHaveLength(BRIEF_TOPICS_MAX)
    expect(topics.map((t) => t.key)).not.toContain('tema 0')
    expect(topics.map((t) => t.key)).not.toContain('tema 1')
  })

  it('visão geral, topo e refs únicos', () => {
    const posts = [1, 2, 3, 4, 5, 6, 7, 8].map((o, i) => post({ outlierScore: o, metricValue: i === 0 ? null : o * 100 }))
    const agg = aggregateBrief({ posts, maturingCount: 3 })
    expect(agg.overview).toEqual({ posts: 8, medianMetric: 500, hits: 7, maturingCount: 3 })
    expect(agg.top[0]).toMatchObject({ ref: 'p1' })
    expect(agg.top[0]!.post.outlierScore).toBe(8)
    expect(agg.top).toHaveLength(5)
    expect(agg.bottom).toHaveLength(5)
    expect(agg.bottom[0]!.post.outlierScore).toBe(1)
    expect(agg.refs).toHaveLength(8)
    expect(new Set(agg.refs.map((r) => r.ref)).size).toBe(8)
  })

  it('grupos ordenados pela mediana', () => {
    const posts = [
      post({ format: 'reel', outlierScore: 1 }),
      post({ format: 'carousel', outlierScore: 3 }),
    ]
    expect(aggregateBrief({ posts, maturingCount: 0 }).dimensions.format.map((g) => g.key)).toEqual(['carousel', 'reel'])
  })
})

describe('amostra pequena nunca vem primeiro', () => {
  it('grupo com menos de 3 posts vai depois dos outros, mesmo com mediana maior', () => {
    const posts = [
      post({ hookStructure: 'Raro', outlierScore: 6 }),
      ...[1, 1.2, 1.5].map((o) => post({ hookStructure: 'Comum', outlierScore: o })),
    ]
    expect(aggregateBrief({ posts, maturingCount: 0 }).dimensions.hook_structure.map((g) => g.key)).toEqual(['Comum', 'Raro'])
  })
})

describe('briefFingerprint', () => {
  it('estável à ordem; muda com outlier e modelo', () => {
    const a = post({ outlierScore: 2.004 })
    const b = post({ outlierScore: 3 })
    const fp = briefFingerprint([a, b])
    expect(fp).toMatch(/^[0-9a-f]{64}$/)
    expect(briefFingerprint([b, a])).toBe(fp)
    expect(briefFingerprint([{ ...a, outlierScore: 2.01 }, b])).not.toBe(fp)
    expect(briefFingerprint([{ ...a, model: 'm2' }, b])).not.toBe(fp)
  })
})

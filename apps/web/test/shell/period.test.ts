import { describe, expect, it } from 'vitest'
import { periodRange } from '../../src/lib/period'

const DAY = 24 * 60 * 60 * 1000

describe('periodRange', () => {
  const now = new Date('2026-10-14T15:30:00Z')

  it('periodRange 30d termina agora e começa 30 dias antes', () => {
    const { from, to } = periodRange({ preset: '30d' }, now)
    expect(to.getTime()).toBe(now.getTime())
    expect(to.getTime() - from.getTime()).toBe(30 * DAY)
  })

  it('7d e 90d', () => {
    expect(now.getTime() - periodRange({ preset: '7d' }, now).from.getTime()).toBe(7 * DAY)
    expect(now.getTime() - periodRange({ preset: '90d' }, now).from.getTime()).toBe(90 * DAY)
  })

  it('personalizado: do início do dia "de" ao fim do dia "até" em São Paulo', () => {
    const { from, to } = periodRange({ preset: 'custom', from: '2026-10-01', to: '2026-10-10' }, now)
    expect(from.toISOString()).toBe('2026-10-01T03:00:00.000Z')
    expect(to.toISOString()).toBe('2026-10-11T03:00:00.000Z')
  })
})

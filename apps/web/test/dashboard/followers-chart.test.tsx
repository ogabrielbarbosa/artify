import { describe, expect, it } from 'vitest'
import { followerRows, netLabel } from '@/components/dashboard/FollowersChart'

describe('FollowersChart: líquido por dia', () => {
  it('netLabel: no dia, em N dias e negativo', () => {
    expect(netLabel(37, 1)).toBe('+37 no dia')
    expect(netLabel(52, 2)).toBe('+52 em 2 dias')
    expect(netLabel(-12, 1)).toBe('−12 no dia')
    expect(netLabel(0, null)).toBe('0 no dia')
    expect(netLabel(1500, 1)).toBe('+1.500 no dia')
  })

  it('followerRows: rede única leva net e netDays; duas redes não', () => {
    const single = followerRows([
      { day: '2026-10-02', followers: 1037, platform: 'instagram', net: 37, days_since_previous: 1 },
      { day: '2026-10-01', followers: 1000, platform: 'instagram', net: null, days_since_previous: null },
    ])
    expect(single.multi).toBe(false)
    expect(single.rows).toEqual([
      { day: '2026-10-01', followers: 1000, net: null, netDays: null },
      { day: '2026-10-02', followers: 1037, net: 37, netDays: 1 },
    ])

    const multi = followerRows([
      { day: '2026-10-01', followers: 1000, platform: 'instagram', net: 5, days_since_previous: 1 },
      { day: '2026-10-01', followers: 300, platform: 'linkedin', net: -2, days_since_previous: 1 },
    ])
    expect(multi.multi).toBe(true)
    expect(multi.rows).toEqual([{ day: '2026-10-01', instagram: 1000, linkedin: 300 }])
  })
})

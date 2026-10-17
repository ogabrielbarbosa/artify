import { describe, expect, it } from 'vitest'
import { engagementOf } from '../../src/mcp/format.js'

describe('engagementOf', () => {
  it('nulo só quando curtidas, comentários e compartilhamentos são todos nulos', () => {
    expect(engagementOf(null, null, null)).toBeNull()
    expect(engagementOf(0, 0, 0)).toBe(0)
  })

  it('curtidas ocultas mas com comentários ou compartilhamentos ainda têm engajamento', () => {
    expect(engagementOf(null, 4, null)).toBe(8)
    expect(engagementOf(null, null, 2)).toBe(6)
    expect(engagementOf(10, 4, 2)).toBe(10 + 8 + 6)
  })
})

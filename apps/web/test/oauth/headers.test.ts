import { describe, expect, it } from 'vitest'
import nextConfig from '../../next.config'

describe('next.config headers', () => {
  it('/oauth/* não pode ir num iframe (CSP frame-ancestors + X-Frame-Options)', async () => {
    const rules = (await nextConfig.headers?.()) ?? []
    const oauth = rules.find((r) => r.source === '/oauth/:path*')
    expect(oauth?.headers).toEqual(
      expect.arrayContaining([
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        { key: 'X-Frame-Options', value: 'DENY' },
      ]),
    )
  })
})

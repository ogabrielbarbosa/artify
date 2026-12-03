import { describe, expect, it, vi } from 'vitest'
import { downloadImage, ImageError } from '../src/index.js'

const PUBLIC = async () => ['93.184.216.34']
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])

const fake = (routes: Record<string, () => Response>) =>
  vi.fn(async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    return routes[url]?.() ?? new Response('nope', { status: 404 })
  }) as unknown as typeof fetch

const codeOf = async (p: Promise<unknown>) => {
  const err = await p.catch((e) => e)
  expect(err).toBeInstanceOf(ImageError)
  return (err as ImageError).code
}

describe('downloadImage', () => {
  it('JPEG', async () => {
    const fetch = fake({ 'https://x.com/a': () => new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } }) })
    const r = await downloadImage('https://x.com/a', { fetch, lookup: PUBLIC })
    expect(r.mime).toBe('image/jpeg')
    expect(r.finalUrl).toBe('https://x.com/a')
  })
  it('PNG pelos bytes mesmo sem content-type', async () => {
    const fetch = fake({ 'https://x.com/a': () => new Response(PNG) })
    expect((await downloadImage('https://x.com/a', { fetch, lookup: PUBLIC })).mime).toBe('image/png')
  })
  it('HTML com content-type image/jpeg → not_an_image', async () => {
    const fetch = fake({ 'https://x.com/a': () => new Response('<html>oi</html>', { headers: { 'content-type': 'image/jpeg' } }) })
    expect(await codeOf(downloadImage('https://x.com/a', { fetch, lookup: PUBLIC }))).toBe('not_an_image')
  })
  it('16 MB → too_large', async () => {
    const fetch = fake({ 'https://x.com/a': () => new Response(new Uint8Array(16 * 1024 * 1024)) })
    expect(await codeOf(downloadImage('https://x.com/a', { fetch, lookup: PUBLIC }))).toBe('too_large')
  })
  it('redirect para 10.0.0.1 → blocked_url', async () => {
    const fetch = fake({ 'https://x.com/a': () => new Response(null, { status: 302, headers: { location: 'http://10.0.0.1/x' } }) })
    expect(await codeOf(downloadImage('https://x.com/a', { fetch, lookup: PUBLIC }))).toBe('blocked_url')
  })
  it('404 → image_unreachable', async () => {
    expect(await codeOf(downloadImage('https://x.com/a', { fetch: fake({}), lookup: PUBLIC }))).toBe('image_unreachable')
  })
})

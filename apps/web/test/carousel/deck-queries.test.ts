import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  fetch: vi.fn<(...a: unknown[]) => Promise<unknown>>(async () => ({})),
  calls: [] as { table: string; op: string; args: unknown[] }[],
  rows: {} as Record<string, unknown>,
  signed: vi.fn(async (paths: string[]) => ({ data: paths.map((p) => ({ path: p, signedUrl: `https://s/${p}` })), error: null })),
}))

vi.mock('../../src/lib/api', async (orig) => ({ ...(await orig<object>()), apiFetch: m.fetch }))
vi.mock('../../src/lib/supabase-browser', () => ({
  getSupabaseBrowser: () => ({
    from(table: string) {
      const b: Record<string, unknown> = {}
      for (const op of ['select', 'eq', 'order', 'limit', 'in']) {
        b[op] = (...args: unknown[]) => {
          m.calls.push({ table, op, args })
          return b
        }
      }
      const result = () => ({ data: m.rows[table] ?? null, error: null })
      b.maybeSingle = async () => result()
      b.then = (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res)
      return b
    },
    storage: { from: () => ({ createSignedUrls: m.signed }) },
  }),
}))

import { deckApi } from '../../src/lib/queries/carousel-deck'

beforeEach(() => {
  m.calls.length = 0
  m.rows = {}
  m.fetch.mockClear()
})

describe('deckApi', () => {
  it('saveCardDesign → PATCH /v1/pipeline/:id/carousel-design com o corpo', async () => {
    await deckApi.saveCardDesign('k-1', { patch: { accent: '#FF0000' } })
    expect(m.fetch).toHaveBeenCalledWith('/v1/pipeline/k-1/carousel-design', { method: 'PATCH', json: { patch: { accent: '#FF0000' } } })
  })

  it('saveSlide → PATCH do slide e devolve os avisos', async () => {
    m.fetch.mockResolvedValueOnce({ slide: {}, total: 2, warnings: [{ slide: 1, code: 'body_truncated' }], fit: [] })
    const r = await deckApi.saveSlide('k-1', 's_aaaaaaaa', { photoId: null })
    expect(m.fetch).toHaveBeenCalledWith('/v1/pipeline/k-1/slides/s_aaaaaaaa', { method: 'PATCH', json: { photoId: null } })
    expect(r.warnings).toEqual([{ slide: 1, code: 'body_truncated' }])
  })

  it('saveBrandDesign → PUT /v1/carousel-look', async () => {
    await deckApi.saveBrandDesign({ background: '#000000' })
    expect(m.fetch).toHaveBeenCalledWith('/v1/carousel-look', { method: 'PUT', json: { design: { background: '#000000' } } })
  })

  it('loadCard lê carousel_design e filtra por company_id', async () => {
    m.rows.pipeline_card = {
      id: 'k-1',
      title: 'T',
      platform: 'instagram',
      format: 'carousel',
      status: 'script',
      publish_status: 'none',
      content: { slides: [{ id: 's_aaaaaaaa', title: 'Capa', body: 'x', photo_id: 'p-1' }], cta: 'Comenta', caption: null },
      carousel_design: { accent: '#FF0000', lixo: 1 },
    }
    const card = await deckApi.loadCard('c-1', 'k-1')
    const select = m.calls.find((c) => c.table === 'pipeline_card' && c.op === 'select')!
    expect(String(select.args[0])).toContain('carousel_design')
    expect(m.calls).toContainEqual({ table: 'pipeline_card', op: 'eq', args: ['company_id', 'c-1'] })
    expect(card).toMatchObject({
      id: 'k-1',
      publishStatus: 'none',
      slides: [{ id: 's_aaaaaaaa', title: 'Capa', body: 'x', photo_id: 'p-1' }],
      cta: 'Comenta',
      override: { accent: '#FF0000' },
    })
  })

  it('loadPhotos devolve URLs assinadas da company', async () => {
    m.rows.carousel_photo = [{ id: 'p-1', path: 'c-1/p-1.jpg', width: 1080, height: 1350 }]
    const photos = await deckApi.loadPhotos('c-1')
    expect(m.calls).toContainEqual({ table: 'carousel_photo', op: 'eq', args: ['company_id', 'c-1'] })
    expect(m.calls).toContainEqual({ table: 'carousel_photo', op: 'eq', args: ['ready', true] })
    expect(m.signed).toHaveBeenCalledWith(['c-1/p-1.jpg'], 3600)
    expect(photos).toEqual([{ id: 'p-1', url: 'https://s/c-1/p-1.jpg', width: 1080, height: 1350 }])
  })

  it('uploadPhoto: cria, envia e conclui', async () => {
    const put = vi.fn(async () => new Response(null, { status: 200 }))
    vi.stubGlobal('fetch', put)
    m.fetch.mockResolvedValueOnce({ photoId: 'p-9', uploadUrl: 'https://up/x' }).mockResolvedValueOnce({})
    const blob = new Blob([new Uint8Array(10)], { type: 'image/jpeg' })
    expect(await deckApi.uploadPhoto(blob, 1080, 1350)).toEqual({ id: 'p-9' })
    expect(m.fetch).toHaveBeenNthCalledWith(1, '/v1/carousel-photos', { method: 'POST', json: { bytes: 10, width: 1080, height: 1350 } })
    expect(put).toHaveBeenCalledWith('https://up/x', expect.objectContaining({ method: 'PUT', body: blob }))
    expect(m.fetch).toHaveBeenNthCalledWith(2, '/v1/carousel-photos/p-9/complete', { method: 'POST' })
    vi.unstubAllGlobals()
  })
})

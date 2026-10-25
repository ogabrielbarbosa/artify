import { describe, expect, it } from 'vitest'
import { createInstagramOfficial, IG_GRAPH_VERSION, type IgMedia, type InstagramOfficial } from '../src/official/instagram.js'
import { createInstagramOfficialSource, igMediaToPost } from '../src/official/instagram-source.js'
import { fakeFetch, officialFixture } from './official-fetch.js'

// F — a conta própria conectada lida como fonte de posts. A Meta nunca é chamada.

const G = `https://graph.instagram.com/${IG_GRAPH_VERSION}`
const IG_USER = '17841400000000000'

const client = (f: ReturnType<typeof fakeFetch>) => createInstagramOfficial('IGQ-fixture-token', { fetch: f.fetch })
const mediaOf = async (name: string): Promise<IgMedia> => {
  const f = fakeFetch([['GET', { json: officialFixture(name) }]])
  return client(f).getMedia('x')
}

describe('listMedia', () => {
  it('pagina pelo after e para no primeiro item mais antigo que o since', async () => {
    const f = fakeFetch([
      ['after=c1', { json: officialFixture('ig-media-page-2') }],
      [`GET ${G}/${IG_USER}/media`, { json: officialFixture('ig-media-page-1') }],
    ])
    const items = await client(f).listMedia(IG_USER, { limit: 50, since: new Date('2026-09-01T00:00:00Z') })
    expect(items.map((m) => m.shortcode)).toEqual(['DRa3ReelAaa', 'DRa2StoryBb', 'DRa1ImageCc', 'DRa0VideoDd'])
    expect(f.calls).toHaveLength(2)
    expect(f.calls[1]!.url.searchParams.get('after')).toBe('c1')
    expect(f.calls[0]!.url.searchParams.get('fields')).toContain('like_count')
    expect(f.calls[0]!.url.searchParams.get('fields')).toContain('children{')
  })

  it('respeita o limit sem pedir a página seguinte', async () => {
    const f = fakeFetch([['GET', { json: officialFixture('ig-media-page-1') }]])
    const items = await client(f).listMedia(IG_USER, { limit: 2 })
    expect(items).toHaveLength(2)
    expect(f.calls).toHaveLength(1)
  })

  it('para quando não há paging.next', async () => {
    const f = fakeFetch([['GET', { json: officialFixture('ig-media-page-2') }]])
    const items = await client(f).listMedia(IG_USER, { limit: 50 })
    expect(items).toHaveLength(2)
    expect(f.calls).toHaveLength(1)
  })
})

describe('igMediaToPost', () => {
  it('I — guarda a mídia lida em raw', async () => {
    const f = fakeFetch([['GET', { json: officialFixture('ig-media-page-1') }]])
    const [reel] = await client(f).listMedia(IG_USER, { limit: 1 })
    expect(igMediaToPost(reel!, 'gabarbosa')!.raw).toBe(reel)
  })

  it('reel: shortcode, curtidas, comentários, vídeo e o media id', async () => {
    const f = fakeFetch([['GET', { json: officialFixture('ig-media-page-1') }]])
    const [reel] = await client(f).listMedia(IG_USER, { limit: 1 })
    const p = igMediaToPost(reel!, 'gabarbosa')!
    expect(p).toMatchObject({
      externalId: 'DRa3ReelAaa',
      ownerHandle: 'gabarbosa',
      format: 'reel',
      url: 'https://www.instagram.com/reel/DRa3ReelAaa/',
      caption: 'Reel novo',
      likes: 120,
      comments: 14,
      views: null,
      shares: null,
      durationSeconds: null,
      isPinned: false,
      platformData: { source: 'official', ig_media_id: '17930000000000003' },
      media: { videoUrl: 'https://scontent.cdninstagram.com/v3.mp4', slideUrls: [] },
    })
    expect(p.postedAt.toISOString()).toBe('2026-10-22T21:00:00.000Z')
  })

  it('carrossel: slides das imagens e capa dos vídeos filhos', async () => {
    const p = igMediaToPost(await mediaOf('ig-media-carousel'), 'gabarbosa')!
    expect(p.format).toBe('carousel')
    expect(p.media.slideUrls).toEqual(['https://scontent.cdninstagram.com/c1.jpg', 'https://scontent.cdninstagram.com/c3.jpg'])
    expect(p.media.videoUrl).toBeNull()
  })

  it('imagem e vídeo de feed', async () => {
    const f = fakeFetch([
      ['after=c1', { json: officialFixture('ig-media-page-2') }],
      ['GET', { json: officialFixture('ig-media-page-1') }],
    ])
    const items = await client(f).listMedia(IG_USER, { limit: 4 })
    const image = igMediaToPost(items[2]!, 'gabarbosa')!
    expect(image.format).toBe('image')
    expect(image.media.slideUrls).toEqual(['https://scontent.cdninstagram.com/i1.jpg'])
    expect(image.thumbnailUrl).toBe('https://scontent.cdninstagram.com/i1.jpg')
    expect(igMediaToPost(items[3]!, 'gabarbosa')!.format).toBe('reel')
  })

  it('story fica de fora', async () => {
    const f = fakeFetch([['GET', { json: officialFixture('ig-media-page-1') }]])
    const items = await client(f).listMedia(IG_USER, { limit: 2 })
    expect(igMediaToPost(items[1]!, 'gabarbosa')).toBeNull()
  })

  it('reel com áudio licenciado vem sem vídeo', async () => {
    const p = igMediaToPost(await mediaOf('ig-media-licensed-audio'), 'gabarbosa')!
    expect(p.media.videoUrl).toBeNull()
    expect(p.thumbnailUrl).toBe('https://scontent.cdninstagram.com/tl.jpg')
  })
})

describe('createInstagramOfficialSource', () => {
  it('fetchPosts repassa limit e since e tira story', async () => {
    const calls: unknown[] = []
    const f = fakeFetch([['GET', { json: officialFixture('ig-media-page-1') }]])
    const real = client(f)
    const ig: InstagramOfficial = {
      ...real,
      listMedia: async (id, opts) => {
        calls.push([id, opts])
        return real.listMedia(id, opts)
      },
    }
    const since = new Date('2026-10-01T00:00:00Z')
    const posts = await createInstagramOfficialSource(ig, IG_USER, 'gabarbosa').fetchPosts({ limit: 3, newerThan: since })
    expect(calls).toEqual([[IG_USER, { limit: 3, since }]])
    expect(posts.map((p) => p.externalId)).toEqual(['DRa3ReelAaa', 'DRa1ImageCc'])
  })

  it('fetchPost lê a mídia pelo id', async () => {
    const f = fakeFetch([['GET', { json: officialFixture('ig-media-carousel') }]])
    const p = await createInstagramOfficialSource(client(f), IG_USER, 'gabarbosa').fetchPost('17930000000000020')
    expect(p!.externalId).toBe('DRc0CarousFf')
    expect(f.calls[0]!.url.pathname).toBe(`/${IG_GRAPH_VERSION}/17930000000000020`)
  })
})

import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { avatarSourceId, createInstagramSource, normalizeIgPost, normalizeIgProfile } from '../src/apify/instagram.js'

const fx = (name: string): any[] =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'))

const posts = fx('ig-posts')
const byType = (t: string) => posts.find((p) => p.type === t)

describe('normalizeIgPost', () => {
  it('normaliza com platformData vazio e platform instagram', () => {
    const make = (items: unknown[]) => createInstagramSource('tok', { runActor: vi.fn(async () => items) })
    expect(make([]).platform).toBe('instagram')
    expect(normalizeIgPost(byType('Image')).platformData).toEqual({})
    expect(normalizeIgProfile(fx('ig-profile-scraper-public')[0])?.platformData).toEqual({})
  })

  it('I — guarda o item do actor em raw', () => {
    const raw = byType('Video')
    expect(normalizeIgPost(raw).raw).toBe(raw)
  })

  it('Video vira reel com views de videoPlayCount e videoUrl', () => {
    const raw = byType('Video')
    const p = normalizeIgPost(raw)
    expect(p.format).toBe('reel')
    expect(p.views).toBe(raw.videoPlayCount)
    expect(p.media.videoUrl).toBe(raw.videoUrl)
    expect(p.durationSeconds).toBe(raw.videoDuration)
    expect(p.externalId).toBe(raw.shortCode)
    expect(p.postedAt).toEqual(new Date(raw.timestamp))
  })

  it('views cai para igPlayCount e depois videoViewCount, nunca 0', () => {
    const base = { ...byType('Video') }
    expect(normalizeIgPost({ ...base, videoPlayCount: undefined }).views).toBe(base.igPlayCount)
    expect(
      normalizeIgPost({ ...base, videoPlayCount: undefined, igPlayCount: undefined }).views,
    ).toBe(base.videoViewCount)
    expect(normalizeIgPost({ ...base, videoPlayCount: -1 }).views).toBe(base.igPlayCount)
    expect(
      normalizeIgPost({ ...base, videoPlayCount: null, igPlayCount: null, videoViewCount: null }).views,
    ).toBeNull()
  })

  it('Sidecar vira carousel com slideUrls de childPosts', () => {
    const raw = byType('Sidecar')
    const p = normalizeIgPost(raw)
    expect(p.format).toBe('carousel')
    expect(p.media.slideUrls).toEqual(raw.childPosts.map((c: any) => c.displayUrl))
  })

  it('Sidecar sem childPosts usa images', () => {
    const raw = { ...byType('Sidecar'), childPosts: [] }
    expect(normalizeIgPost(raw).media.slideUrls).toEqual(raw.images)
  })

  it('Image vira image com slideUrls [displayUrl]', () => {
    const raw = byType('Image')
    const p = normalizeIgPost(raw)
    expect(p.format).toBe('image')
    expect(p.media.slideUrls).toEqual([raw.displayUrl])
    expect(p.media.videoUrl).toBeNull()
    expect(p.views).toBeNull()
  })

  it('likesCount -1 ou ausente vira null', () => {
    expect(normalizeIgPost(fx('ig-post-hidden-likes')[0]).likes).toBeNull()
    const { likesCount: _l, ...semLikes } = byType('Image')
    expect(normalizeIgPost(semLikes).likes).toBeNull()
    expect(normalizeIgPost({ ...byType('Image'), commentsCount: -1 }).comments).toBeNull()
  })

  it('ownerHandle vem em minúsculas e isPinned tem default false', () => {
    const raw = byType('Image')
    expect(raw.ownerUsername).not.toBe(raw.ownerUsername.toLowerCase())
    const p = normalizeIgPost(raw)
    expect(p.ownerHandle).toBe('ogabarbosa')
    expect(p.isPinned).toBe(false)
    expect(normalizeIgPost(posts[0]).isPinned).toBe(true)
  })

  it('item malformado lança erro com o shortCode', () => {
    expect(() => normalizeIgPost({ shortCode: 'ABC123', type: 'Reel??' })).toThrow(/ABC123/)
  })
})

describe('normalizeIgProfile', () => {
  it('perfil público normaliza seguidores', () => {
    const p = normalizeIgProfile(fx('ig-profile-public')[0])
    expect(p).toEqual({
      handle: 'ogabarbosa',
      externalId: '5512345678',
      displayName: 'Gabriel Barbosa',
      avatarUrl: expect.stringContaining('https://'),
      avatarSourceId: 'synthetic_ogabarbosa',
      bio: 'Conteúdo e IA para criadores.',
      externalUrl: null,
      isVerified: false,
      isBusiness: true,
      category: 'Creator',
      followers: 48210,
      following: 312,
      postCount: 387,
      isPrivate: false,
      platformData: {},
    })
  })

  it('retorno do profile-scraper traz bio, link, verificado e foto', () => {
    expect(normalizeIgProfile(fx('ig-profile-scraper-public')[0])).toEqual({
      handle: 'ogabarbosa',
      externalId: '5512345678',
      displayName: 'Gabriel Barbosa',
      avatarUrl: expect.stringContaining('835657978_18644270869045178_2584919403442794194_n.jpg'),
      avatarSourceId: '835657978_18644270869045178_2584919403442794194_n',
      bio: 'SJC - SP\n@liderhub.ai',
      externalUrl: 'https://liderhub.ai',
      isVerified: true,
      isBusiness: false,
      category: null,
      followers: 7965,
      following: 302,
      postCount: 9,
      isPrivate: false,
      platformData: {},
    })
  })

  it('biography vazia vira bio null', () => {
    expect(normalizeIgProfile({ ...fx('ig-profile-scraper-public')[0], biography: '' })?.bio).toBeNull()
  })

  it('externalUrl presente vence externalUrls[0].url', () => {
    const raw = { ...fx('ig-profile-scraper-public')[0], externalUrl: 'https://outro.com' }
    expect(normalizeIgProfile(raw)?.externalUrl).toBe('https://outro.com')
  })

  it('perfil privado volta com isPrivate true', () => {
    expect(normalizeIgProfile(fx('ig-profile-private')[0])?.isPrivate).toBe(true)
  })

  it('item de erro vira null', () => {
    expect(normalizeIgProfile(fx('ig-profile-notfound')[0])).toBeNull()
  })
})

describe('avatarSourceId', () => {
  it('pega o arquivo da URL sem extensão', () => {
    expect(avatarSourceId('https://x.fbcdn.net/v/t51/abc_n.jpg?stp=1')).toBe('abc_n')
  })
  it('id com %2F ou .. → null (vai para o caminho do Storage)', () => {
    expect(avatarSourceId('https://x.fbcdn.net/v/a%2F..%2Fb.jpg')).toBeNull()
    expect(avatarSourceId('https://x.fbcdn.net/v/a..b.jpg')).toBeNull()
    expect(avatarSourceId('https://x.fbcdn.net/v/..jpg')).toBeNull()
  })
  it('null ou URL inválida → null', () => {
    expect(avatarSourceId(null)).toBeNull()
    expect(avatarSourceId('not a url')).toBeNull()
  })
})

describe('createInstagramSource', () => {
  const make = (items: unknown[]) => {
    const runActor = vi.fn(async (_t: string, _a: string, _i: object) => items)
    return { runActor, source: createInstagramSource('tok', { runActor }) }
  }

  it('fetchProfile chama o instagram-profile-scraper e devolve o perfil', async () => {
    const { runActor, source } = make(fx('ig-profile-scraper-public'))
    const p = await source.fetchProfile('ogabarbosa')
    expect(p?.followers).toBe(7965)
    expect(runActor).toHaveBeenCalledWith('tok', 'apify/instagram-profile-scraper', {
      usernames: ['ogabarbosa'],
    })
  })

  it('perfil privado ou com erro → fetchProfile null', async () => {
    expect(await make(fx('ig-profile-scraper-private')).source.fetchProfile('x')).toBeNull()
    expect(await make(fx('ig-profile-private')).source.fetchProfile('x')).toBeNull()
    expect(await make(fx('ig-profile-notfound')).source.fetchProfile('x')).toBeNull()
    expect(await make([]).source.fetchProfile('x')).toBeNull()
  })

  it('fetchPosts envia input de posts com onlyPostsNewerThan e normaliza', async () => {
    const { runActor, source } = make(posts)
    const newerThan = new Date('2026-10-01T00:00:00Z')
    const out = await source.fetchPosts('ogabarbosa', { limit: 10, newerThan })
    expect(out).toHaveLength(10)
    expect(new Set(out.map((p) => p.format))).toEqual(new Set(['reel', 'carousel', 'image']))
    expect(runActor).toHaveBeenCalledWith('tok', 'apify/instagram-scraper', {
      directUrls: ['https://www.instagram.com/ogabarbosa/'],
      resultsType: 'posts',
      resultsLimit: 10,
      onlyPostsNewerThan: newerThan.toISOString(),
    })
  })

  it('fetchPosts sem newerThan omite onlyPostsNewerThan e ignora itens de erro', async () => {
    const { runActor, source } = make([...posts.slice(0, 2), ...fx('ig-profile-notfound')])
    const out = await source.fetchPosts('ogabarbosa', { limit: 5 })
    expect(out).toHaveLength(2)
    expect(runActor.mock.calls[0]![2]).not.toHaveProperty('onlyPostsNewerThan')
  })

  it('fetchPosts junta o grid e a aba Reels, sem duplicar, do mais novo ao mais antigo', async () => {
    // Reel fora do grid (não compartilhado no feed) só aparece com resultsType 'reels'.
    const grid = posts.filter((p) => p.type !== 'Video')
    const reels = [...fx('ig-reels'), byType('Video')]
    const runActor = vi.fn(async (_t: string, _a: string, input: { resultsType?: string }) =>
      input.resultsType === 'reels' ? reels : [...grid, byType('Video')],
    )
    const source = createInstagramSource('tok', { runActor })
    const newerThan = new Date('2024-01-01T00:00:00Z')
    const out = await source.fetchPosts('ogabarbosa', { limit: 50, newerThan })

    expect(runActor).toHaveBeenCalledWith('tok', 'apify/instagram-scraper', {
      directUrls: ['https://www.instagram.com/ogabarbosa/'],
      resultsType: 'reels',
      resultsLimit: 50,
      onlyPostsNewerThan: newerThan.toISOString(),
    })
    const ids = out.map((p) => p.externalId)
    expect(ids).toEqual(expect.arrayContaining(fx('ig-reels').map((r) => r.shortCode)))
    expect(new Set(ids).size).toBe(ids.length)
    expect(out).toHaveLength(grid.length + 3)
    const times = out.map((p) => p.postedAt.getTime())
    expect(times).toEqual([...times].sort((a, b) => b - a))
    expect(out.filter((p) => p.format === 'reel').every((p) => p.media.videoUrl)).toBe(true)
  })

  it('fetchPosts corta no limit depois de juntar', async () => {
    const runActor = vi.fn(async (_t: string, _a: string, input: { resultsType?: string }) =>
      input.resultsType === 'reels' ? fx('ig-reels') : posts,
    )
    const out = await createInstagramSource('tok', { runActor }).fetchPosts('x', { limit: 4 })
    expect(out).toHaveLength(4)
  })

  it('fetchPost devolve o post, ou null se vazio/erro', async () => {
    const url = 'https://www.instagram.com/p/SYNTH04abc/'
    const { runActor, source } = make(fx('ig-post-single'))
    expect((await source.fetchPost(url))?.externalId).toBe('SYNTH04abc')
    expect(runActor).toHaveBeenCalledWith('tok', 'apify/instagram-scraper', {
      directUrls: [url],
      resultsType: 'posts',
      resultsLimit: 1,
    })
    expect(await make([]).source.fetchPost(url)).toBeNull()
    expect(await make(fx('ig-profile-notfound')).source.fetchPost(url)).toBeNull()
  })
})

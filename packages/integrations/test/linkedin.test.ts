import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { createLinkedInSource, normalizeLiPost, normalizeLiProfile } from '../src/apify/linkedin.js'
import type { RunActor } from '../src/apify/client.js'
import type { Post } from '../src/platform.js'
import { createPlatforms } from '../src/platforms.js'

const fx = (name: string): any[] =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'))

const profile = fx('li-profile')[0]
const posts = fx('li-posts')
const manifest: any = JSON.parse(readFileSync(new URL('../fixtures/li-document-manifest.json', import.meta.url), 'utf8'))
const jsonRes = (body: unknown, ok = true) =>
  ({ ok, status: ok ? 200 : 500, json: async () => body }) as unknown as Response
const fakeFetch = (body: unknown, ok = true) => vi.fn(async () => jsonRes(body, ok)) as unknown as typeof fetch

describe('normalizeLiProfile', () => {
  it('normaliza o perfil', () => {
    const p = normalizeLiProfile(profile)!
    expect(p).toMatchObject({
      handle: 'maria-silva',
      externalId: profile.id,
      displayName: 'Maria Silva',
      bio: profile.about,
      category: profile.headline,
      isVerified: true,
      externalUrl: 'https://acme.example.com',
      followers: profile.followerCount,
      following: null,
      postCount: null,
      avatarUrl: profile.profilePicture.url,
      avatarSourceId: '1700000000000',
      isBusiness: false,
      isPrivate: false,
    })
    const pd = p.platformData as any
    expect(pd.experience[0]).toEqual({
      position: 'Head de Growth',
      companyName: 'Acme',
      duration: '3 anos',
      startDate: 'jan 2023',
      endDate: 'Present',
      description: 'Lidero aquisição.',
    })
    expect(pd.skills).toEqual(['Marketing', 'Growth'])
    expect(pd.topSkills).toEqual(['Marketing', 'Growth'])
    expect(pd.location).toBe('São Paulo, Brasil')
    expect(pd.connectionsCount).toBe(500)
    expect(pd.creator).toBe(true)
    expect(pd.education).toHaveLength(1)
  })

  it('perfil inexistente vira null', () => {
    expect(normalizeLiProfile(fx('li-profile-notfound')[0])).toBeNull()
    expect(normalizeLiProfile(undefined)).toBeNull()
  })

  it('formas estranhas nos campos aninhados não derrubam o perfil', () => {
    const p = normalizeLiProfile({
      ...profile,
      experience: [{ ...profile.experience[0], startDate: '2023-01', endDate: 5 }, 'lixo'],
      skills: [{ name: 42 }, { name: 'Growth' }, 'x'],
      topSkills: ['A', 7],
      location: 'São Paulo',
      profilePicture: 'http://x',
      education: 'nada',
      companyWebsites: [{ url: 9 }],
    })!
    expect(p.handle).toBe('maria-silva')
    const pd = p.platformData as any
    expect(pd.experience[0]).toMatchObject({ position: 'Head de Growth', startDate: null, endDate: null })
    expect(pd.skills).toEqual(['Growth'])
    expect(pd.topSkills).toEqual(['A'])
    expect(pd.location).toBeNull()
    expect(pd.education).toEqual([])
    expect(p.externalUrl).toBeNull()
  })

  it('avatarSourceId só tem caracteres seguros ou é null', () => {
    const mk = (photo: string | null) => normalizeLiProfile({ ...profile, profilePicture: null, photo })!
    expect(mk('https://x.com/a/b%20c.d/foo.bar!.jpg').avatarSourceId).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(mk(null).avatarSourceId).toBeNull()
    expect(mk(null).avatarUrl).toBeNull()
    expect(mk('https://x.com/a/pic.jpg').avatarSourceId).toBe('pic')
  })
})

describe('normalizeLiPost', () => {
  it('I — guarda o item do actor em raw', () => {
    expect(normalizeLiPost(posts[0])!.raw).toBe(posts[0])
  })

  it('formato de cada post', () => {
    const [text, image, doc, video] = posts.map((p) => normalizeLiPost(p)!) as [Post, Post, Post, Post, Post]
    expect(text.format).toBe('text')
    expect(text.url).toBe('https://www.linkedin.com/feed/update/urn:li:activity:730000000000000001/')
    expect(text.externalId).toBe('730000000000000001')
    expect(text.ownerHandle).toBe('maria-silva')
    expect(text.caption).toBe(posts[0].content)
    expect(text.postedAt).toEqual(new Date(posts[0].postedAt.timestamp))
    expect(text).toMatchObject({ likes: 101, comments: 11, shares: 4, views: null })
    expect(text.platformData).toMatchObject({ reactions: { LIKE: 81, PRAISE: 20 } })
    expect(image.format).toBe('image')
    expect(image.media.slideUrls).toEqual(posts[1].postImages.map((i: any) => i.url))
    expect(image.thumbnailUrl).toBe(posts[1].postImages[0].url)
    expect(doc.format).toBe('document')
    expect(doc.thumbnailUrl).toBe(posts[2].document.coverPages[0].imageUrls[0])
    expect(doc.platformData).toMatchObject({ document_title: 'Guia de Growth', page_count: 8 })
    expect(video.format).toBe('video')
    expect(video.media.videoUrl).toBe(posts[3].postVideo.videoUrl)
  })

  it('descarta repost, repostId ou repostedBy', () => {
    expect(normalizeLiPost(posts[4])).toBeNull()
    expect(normalizeLiPost({ ...posts[0], repostId: '1' })).toBeNull()
    expect(normalizeLiPost({ ...posts[0], repostedBy: { name: 'x' } })).toBeNull()
    expect(normalizeLiPost({ ...posts[0], repost: { id: '1' } })).toBeNull()
  })

  it('vídeo sem URL marca video_unavailable', () => {
    const noUrl = { ...posts[3], postVideo: { thumbnailUrl: 'https://x.com/t.jpg' } }
    const p = normalizeLiPost(noUrl)!
    expect(p.format).toBe('video')
    expect(p.media.videoUrl).toBeNull()
    expect(p.platformData.video_unavailable).toBe(true)
    const byType = normalizeLiPost({ ...posts[3], postVideo: undefined })!
    expect(byType.format).toBe('video')
    expect(byType.platformData.video_unavailable).toBe(true)
  })

  it('sem marcador de vídeo o post é text', () => {
    expect(normalizeLiPost({ ...posts[0], type: 'post' })!.format).toBe('text')
  })

  it('prefere activity explícito ao número solto de outro campo', () => {
    const p = normalizeLiPost({ ...posts[0], id: '999999999999', entityId: 'urn:li:activity:730000000000000001', shareUrn: 'urn:li:share:888888888888' })!
    expect(p.externalId).toBe('730000000000000001')
    expect(p.url).toBe('https://www.linkedin.com/feed/update/urn:li:activity:730000000000000001/')
  })

  it('sem activity, a URL mantém o tipo real do urn', () => {
    const base = { ...posts[0], id: undefined, entityId: undefined, linkedinUrl: undefined }
    const share = normalizeLiPost({ ...base, shareUrn: 'urn:li:share:7311111111111111' })!
    expect(share.externalId).toBe('7311111111111111')
    expect(share.url).toBe('https://www.linkedin.com/feed/update/urn:li:share:7311111111111111/')
    const ugc = normalizeLiPost({ ...base, shareUrn: undefined, entityId: 'urn:li:ugcPost:7322222222222222' })!
    expect(ugc.url).toBe('https://www.linkedin.com/feed/update/urn:li:ugcPost:7322222222222222/')
  })

  it('malformado lança', () => {
    expect(() => normalizeLiPost({ content: 'x' })).toThrow()
  })
})

describe('createLinkedInSource', () => {
  const make = (items: unknown[], f?: typeof fetch) => {
    const runActor = vi.fn<RunActor>(async () => items)
    return { runActor, src: createLinkedInSource('tok', { runActor, ...(f ? { fetch: f } : {}) }) }
  }

  it('fetchProfile chama o actor de perfil', async () => {
    const { src, runActor } = make([profile])
    expect(src.platform).toBe('linkedin')
    expect((await src.fetchProfile('maria-silva'))?.handle).toBe('maria-silva')
    expect(runActor).toHaveBeenCalledWith('tok', 'harvestapi/linkedin-profile-scraper', {
      profileScraperMode: 'Profile details no email ($4 per 1k)',
      queries: ['https://www.linkedin.com/in/maria-silva'],
    })
    expect(await make(fx('li-profile-notfound')).src.fetchProfile('x')).toBeNull()
    expect(await make([]).src.fetchProfile('x')).toBeNull()
  })

  it('fetchPosts descarta o repost', async () => {
    expect(posts).toHaveLength(5)
    const { src } = make(posts, fakeFetch(manifest))
    expect(await src.fetchPosts('maria-silva', { limit: 10 })).toHaveLength(4)
  })

  it('fetchPosts ignora o post malformado e devolve os outros', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { src } = make([posts[0], { content: 'sem id nem autor' }, posts[1]], fakeFetch(manifest))
    const out = await src.fetchPosts('maria-silva', { limit: 10 })
    expect(out.map((p) => p.format)).toEqual(['text', 'image'])
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('fetchPosts lança só se todos os itens falharam', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { src } = make([{ content: 'a' }, { content: 'b' }])
    await expect(src.fetchPosts('maria-silva', { limit: 10 })).rejects.toThrow(/malformado/)
    expect(await make([]).src.fetchPosts('maria-silva', { limit: 10 })).toEqual([])
    warn.mockRestore()
  })

  it('fetchPosts envia includeReposts=false e postedLimitDate', async () => {
    const { src, runActor } = make([])
    const d = new Date('2026-01-02T00:00:00Z')
    await src.fetchPosts('maria-silva', { limit: 7, newerThan: d })
    expect(runActor).toHaveBeenCalledWith('tok', 'harvestapi/linkedin-profile-posts', {
      targetUrls: ['https://www.linkedin.com/in/maria-silva'],
      maxPosts: 7,
      includeReposts: false,
      includeQuotePosts: false,
      postedLimitDate: d.toISOString(),
    })
    await src.fetchPosts('maria-silva', { limit: 7 })
    expect((runActor.mock.calls[1]![2] as any).postedLimitDate).toBeUndefined()
  })

  it('documento vira até 20 páginas', async () => {
    const f = fakeFetch(manifest)
    const { src } = make([posts[2]], f)
    const [doc] = await src.fetchPosts('maria-silva', { limit: 1 })
    expect(doc!.format).toBe('document')
    expect(doc!.media.slideUrls).toHaveLength(20)
    expect(doc!.media.slideUrls[0]).toBe(manifest.perResolutions[1].imageUrls[0])
    expect(f).toHaveBeenCalledWith(posts[2].document.manifestUrl)
  })

  it('manifest que falha cai para coverPages', async () => {
    for (const f of [fakeFetch({}, false), fakeFetch({ nada: 1 }), vi.fn(async () => { throw new Error('rede') }) as unknown as typeof fetch]) {
      const { src } = make([posts[2]], f)
      const [doc] = await src.fetchPosts('maria-silva', { limit: 1 })
      expect(doc!.media.slideUrls).toEqual([posts[2].document.coverPages[0].imageUrls[0]])
    }
  })

  it('fetchPost usa o mesmo actor com maxPosts 1 e devolve null para vazio/repost', async () => {
    const { src, runActor } = make([posts[0]])
    const url = 'https://www.linkedin.com/feed/update/urn:li:activity:730000000000000001/'
    expect((await src.fetchPost(url))?.externalId).toBe('730000000000000001')
    expect(runActor).toHaveBeenCalledWith('tok', 'harvestapi/linkedin-profile-posts', { targetUrls: [url], maxPosts: 1 })
    expect(await make([]).src.fetchPost(url)).toBeNull()
    expect(await make([posts[4]]).src.fetchPost(url)).toBeNull()
  })

  it('fetchPost só aceita o item com o id do link, mesmo que não seja o primeiro', async () => {
    const url = 'https://www.linkedin.com/feed/update/urn:li:activity:730000000000000001/'
    const other = { ...posts[1] }
    expect(other.entityId ?? other.id).not.toContain('730000000000000001')
    expect(await make([other]).src.fetchPost(url)).toBeNull()
    expect((await make([other, posts[0]]).src.fetchPost(url))?.externalId).toBe('730000000000000001')
  })

  it('createPlatforms liga o LinkedIn', () => {
    expect(createPlatforms({ apifyToken: 't' }).linkedin.platform).toBe('linkedin')
  })
})

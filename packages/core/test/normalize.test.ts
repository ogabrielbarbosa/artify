import { describe, expect, it } from 'vitest'
import { detectPost, detectProfile, normalizeHandle, normalizePostUrl, normalizeSubreddit } from '../src/normalize.js'

describe('normalizeHandle', () => {
  it('tira @, espaços e caixa', () => {
    expect(normalizeHandle('@Fulano')).toBe('fulano')
    expect(normalizeHandle('  ogabarbosa ')).toBe('ogabarbosa')
    expect(normalizeHandle('o.gaba_rbosa')).toBe('o.gaba_rbosa')
  })

  it('aceita URL de perfil', () => {
    expect(normalizeHandle('https://www.instagram.com/fulano/')).toBe('fulano')
    expect(normalizeHandle('instagram.com/Fulano')).toBe('fulano')
    expect(normalizeHandle('https://instagram.com/fulano/?igsh=abc')).toBe('fulano')
  })

  it('recusa o que não é handle', () => {
    expect(normalizeHandle('ful ano')).toBeNull()
    expect(normalizeHandle('')).toBeNull()
    expect(normalizeHandle('@')).toBeNull()
    expect(normalizeHandle('a'.repeat(31))).toBeNull()
    expect(normalizeHandle('fulano!')).toBeNull()
    expect(normalizeHandle('https://www.instagram.com/p/ABC123/')).toBeNull()
    expect(normalizeHandle('https://www.instagram.com/reel/ABC123/')).toBeNull()
    expect(normalizeHandle('https://example.com/fulano')).toBeNull()
  })
})

describe('normalizePostUrl', () => {
  it('aceita /p/ e /reel/, com ou sem query, e devolve a forma canônica', () => {
    expect(normalizePostUrl('instagram.com/reel/ABC123/?igsh=x')).toBe('https://www.instagram.com/p/ABC123/')
    expect(normalizePostUrl('https://www.instagram.com/p/C-x_9z/')).toBe('https://www.instagram.com/p/C-x_9z/')
    expect(normalizePostUrl('  https://instagram.com/p/ABC123  ')).toBe('https://www.instagram.com/p/ABC123/')
    expect(normalizePostUrl('https://www.instagram.com/reels/ABC123/')).toBe('https://www.instagram.com/p/ABC123/')
    expect(normalizePostUrl('https://www.instagram.com/tv/ABC123/?hl=pt')).toBe('https://www.instagram.com/p/ABC123/')
  })

  it('recusa perfil e outros sites', () => {
    expect(normalizePostUrl('https://www.instagram.com/fulano/')).toBeNull()
    expect(normalizePostUrl('https://example.com/p/ABC123/')).toBeNull()
    expect(normalizePostUrl('ABC123')).toBeNull()
  })
})

describe('normalizeSubreddit', () => {
  it('tira r/ e /r/ e caixa', () => {
    expect(normalizeSubreddit('/r/Marketing')).toBe('marketing')
    expect(normalizeSubreddit('r/Entrepreneur')).toBe('entrepreneur')
    expect(normalizeSubreddit(' smallbusiness ')).toBe('smallbusiness')
    expect(normalizeSubreddit('/r/side_project/')).toBe('side_project')
    expect(normalizeSubreddit('https://www.reddit.com/r/Marketing/')).toBe('marketing')
    expect(normalizeSubreddit('reddit.com/r/Entrepreneur')).toBe('entrepreneur')
    expect(normalizeSubreddit('https://old.reddit.com/r/SmallBusiness/?sort=top')).toBe('smallbusiness')
  })

  it('recusa nome inválido', () => {
    expect(normalizeSubreddit('a')).toBeNull()
    expect(normalizeSubreddit('a'.repeat(22))).toBeNull()
    expect(normalizeSubreddit('meu sub')).toBeNull()
    expect(normalizeSubreddit('r/')).toBeNull()
    expect(normalizeSubreddit('https://www.reddit.com/')).toBeNull()
    expect(normalizeSubreddit('https://www.reddit.com/r/marketing/comments/abc/titulo/')).toBeNull()
  })
})

describe('detectProfile', () => {
  it('LinkedIn: URL /in/ vira handle minúsculo', () => {
    expect(detectProfile('https://pt.linkedin.com/in/Gabriel-Barbosa-1a2b/?utm_source=x')).toEqual({
      platform: 'linkedin',
      handle: 'gabriel-barbosa-1a2b',
    })
  })
  it('Instagram: @handle, bare e URL', () => {
    const ig = { platform: 'instagram', handle: 'ogabarbosa' }
    expect(detectProfile('@ogabarbosa')).toEqual(ig)
    expect(detectProfile('https://instagram.com/ogabarbosa/')).toEqual(ig)
  })
  it('LinkedIn: sub-caminho e m.linkedin.com resolvem para o handle', () => {
    const li = { platform: 'linkedin', handle: 'fulano-1a2' }
    expect(detectProfile('https://www.linkedin.com/in/fulano-1a2/details/experience/')).toEqual(li)
    expect(detectProfile('https://www.linkedin.com/in/fulano-1a2/recent-activity/all/?x=1')).toEqual(li)
    expect(detectProfile('https://m.linkedin.com/in/fulano-1a2')).toEqual(li)
  })
  it('/company/ e lixo → null', () => {
    expect(detectProfile('https://www.linkedin.com/company/acme/')).toBeNull()
    expect(detectProfile('ful ano')).toBeNull()
  })
})

describe('detectPost', () => {
  const li = {
    platform: 'linkedin',
    externalId: '7251234567890123456',
    url: 'https://www.linkedin.com/feed/update/urn:li:activity:7251234567890123456/',
  }
  it('LinkedIn: /posts/ e /feed/update/ dão o mesmo resultado', () => {
    expect(detectPost('https://www.linkedin.com/posts/fulano_slug-activity-7251234567890123456-AbCd?utm=1')).toEqual(li)
    expect(detectPost('https://www.linkedin.com/feed/update/urn:li:activity:7251234567890123456/')).toEqual(li)
  })
  it('LinkedIn: share e ugcPost mantêm o tipo na URL canônica', () => {
    const share = {
      platform: 'linkedin',
      externalId: '7251234567890123456',
      url: 'https://www.linkedin.com/feed/update/urn:li:share:7251234567890123456/',
    }
    const ugc = { ...share, url: 'https://www.linkedin.com/feed/update/urn:li:ugcPost:7251234567890123456/' }
    expect(detectPost('https://www.linkedin.com/posts/fulano_slug-share-7251234567890123456-AbCd')).toEqual(share)
    expect(detectPost('https://www.linkedin.com/posts/fulano_slug-ugcPost-7251234567890123456-AbCd?utm=1')).toEqual(ugc)
    expect(detectPost('urn:li:share:7251234567890123456')).toEqual(share)
    expect(detectPost('urn:li:ugcPost:7251234567890123456')).toEqual(ugc)
    expect(detectPost('https://www.linkedin.com/feed/update/urn:li:ugcPost:7251234567890123456/')).toEqual(ugc)
  })
  it('LinkedIn: urn percent-encoded', () => {
    expect(detectPost('https://www.linkedin.com/feed/update/urn%3Ali%3Aactivity%3A7251234567890123456/')).toEqual(li)
  })
  it('Instagram: reel vira /p/', () => {
    expect(detectPost('https://www.instagram.com/reel/ABC123/?igsh=x')).toEqual({
      platform: 'instagram',
      externalId: 'ABC123',
      url: 'https://www.instagram.com/p/ABC123/',
    })
  })
  it('perfil ou lixo → null', () => {
    expect(detectPost('https://www.instagram.com/fulano/')).toBeNull()
    expect(detectPost('https://www.linkedin.com/in/fulano/')).toBeNull()
  })
})

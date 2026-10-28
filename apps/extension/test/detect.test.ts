import { describe, expect, it } from 'vitest'
import { isFollowingUrl, pageProfile } from '../src/lib/detect'

describe('pageProfile', () => {
  it('perfil do Instagram, com ou sem aba atrás', () => {
    expect(pageProfile('https://www.instagram.com/fulano/')).toEqual({ platform: 'instagram', handle: 'fulano' })
    expect(pageProfile('https://www.instagram.com/Fulano.Dev')).toEqual({ platform: 'instagram', handle: 'fulano.dev' })
    expect(pageProfile('https://www.instagram.com/fulano/following/')).toEqual({ platform: 'instagram', handle: 'fulano' })
    expect(pageProfile('https://www.instagram.com/fulano/reels/?hl=pt')).toEqual({ platform: 'instagram', handle: 'fulano' })
    expect(pageProfile('https://www.instagram.com/fulano/tagged/')).toEqual({ platform: 'instagram', handle: 'fulano' })
  })

  it('rotas do Instagram que não são perfil', () => {
    for (const url of [
      'https://www.instagram.com/',
      'https://www.instagram.com/explore/',
      'https://www.instagram.com/explore/tags/ia/',
      'https://www.instagram.com/p/Cabc123/',
      'https://www.instagram.com/reel/Cabc123/',
      'https://www.instagram.com/reels/',
      'https://www.instagram.com/direct/inbox/',
      'https://www.instagram.com/stories/fulano/123/',
      'https://www.instagram.com/accounts/edit/',
      'https://www.instagram.com/fulano/p/Cabc/',
    ]) {
      expect(pageProfile(url), url).toBeNull()
    }
  })

  it('perfil do LinkedIn em /in/, com ou sem caminho atrás; empresa não', () => {
    expect(pageProfile('https://www.linkedin.com/in/fulano-123/')).toEqual({ platform: 'linkedin', handle: 'fulano-123' })
    expect(pageProfile('https://www.linkedin.com/in/fulano/recent-activity/all/')).toEqual({
      platform: 'linkedin',
      handle: 'fulano',
    })
    expect(pageProfile('https://www.linkedin.com/company/x/')).toBeNull()
    expect(pageProfile('https://www.linkedin.com/feed/')).toBeNull()
  })

  it('outro site → null', () => {
    expect(pageProfile('https://example.com/fulano/')).toBeNull()
  })
})

describe('isFollowingUrl', () => {
  it('só o /<handle>/following/ do Instagram', () => {
    expect(isFollowingUrl('https://www.instagram.com/fulano/following/')).toBe(true)
    expect(isFollowingUrl('https://www.instagram.com/fulano/following')).toBe(true)
    expect(isFollowingUrl('https://www.instagram.com/fulano/followers/')).toBe(false)
    expect(isFollowingUrl('https://www.instagram.com/fulano/')).toBe(false)
  })
})

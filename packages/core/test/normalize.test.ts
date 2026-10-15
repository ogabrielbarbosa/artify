import { describe, expect, it } from 'vitest'
import { normalizeHandle, normalizePostUrl, normalizeSubreddit } from '../src/normalize.js'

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

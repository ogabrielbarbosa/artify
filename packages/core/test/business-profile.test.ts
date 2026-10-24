import { describe, expect, it } from 'vitest'
import {
  BusinessProfilePatch,
  EMPTY_BUSINESS_PROFILE,
  businessProfileSummary,
  ctaUsesDetail,
  businessProfileToText,
  hasAnyBusinessField,
  isBusinessProfileFilled,
  normalizePatch,
} from '../src/business-profile.js'

describe('business-profile', () => {
  it('normalizePatch trims and nulls empty text', () => {
    expect(normalizePatch({ what_you_do: '  ' })).toEqual({ what_you_do: null })
    expect(normalizePatch({ audience: '  devs ' })).toEqual({ audience: 'devs' })
  })

  it('normalizePatch dedupes case-insensitively', () => {
    expect(normalizePatch({ tools: [' Notion', 'notion', '', 'n8n'] })).toEqual({ tools: ['Notion', 'n8n'] })
  })

  it('normalizePatch canonicalizes option casing', () => {
    expect(normalizePatch({ tones: ['direto'], tools: ['NOTION', ' n8n ', 'Obsidian'] })).toEqual({
      tones: ['Direto'],
      tools: ['Notion', 'n8n', 'Obsidian'],
    })
    expect(normalizePatch({ publish_platforms: ['instagram', 'linkedin'], goals: ['leads'], offers: ['mentoria'] })).toEqual({
      publish_platforms: ['Instagram', 'LinkedIn'],
      goals: ['Leads'],
      offers: ['Mentoria'],
    })
    expect(normalizePatch({ tones: ['direto', 'Direto'] })).toEqual({ tones: ['Direto'] })
    expect(normalizePatch({ pains: ['direto'] })).toEqual({ pains: ['direto'] })
  })

  it('follow ignores a stale cta_detail in summary and text', () => {
    const p = { ...EMPTY_BUSINESS_PROFILE, cta_kind: 'follow' as const, cta_detail: 'QUERO' }
    expect(businessProfileSummary(p)).toBe('CTA: Seguir.')
    const text = businessProfileToText(p)
    expect(text).toContain('- CTA principal: Seguir')
    expect(text).not.toContain('QUERO')
    expect(ctaUsesDetail('follow')).toBe(false)
    expect(ctaUsesDetail('dm_keyword')).toBe(true)
  })

  it('summary is one short paragraph with what, audience, tone and CTA', () => {
    expect(businessProfileSummary(EMPTY_BUSINESS_PROFILE)).toBeNull()
    expect(
      businessProfileSummary({
        ...EMPTY_BUSINESS_PROFILE,
        what_you_do: 'Mentoria de automação',
        audience: 'Dentistas',
        tones: ['Direto', 'Didático'],
        cta_kind: 'link_bio',
        cta_detail: 'mentoria.com',
        pains: ['tempo'],
      }),
    ).toBe('Faz: Mentoria de automação. Público: Dentistas. Tom: Direto, Didático. CTA: Link na bio (mentoria.com).')
    expect(businessProfileSummary({ ...EMPTY_BUSINESS_PROFILE, tones: ['Direto'] })).toBe('Tom: Direto.')
    expect(businessProfileSummary({ ...EMPTY_BUSINESS_PROFILE, cta_kind: 'follow' })).toBe('CTA: Seguir.')
    expect(businessProfileSummary({ ...EMPTY_BUSINESS_PROFILE, what_you_do: 'Ensino IA.' })).toBe('Faz: Ensino IA.')
  })

  it('patch rejects over-limit lists and unknown keys', () => {
    expect(BusinessProfilePatch.safeParse({ tones: ['a', 'b', 'c', 'd'] }).success).toBe(false)
    expect(BusinessProfilePatch.safeParse({ foo: 1 }).success).toBe(false)
    expect(BusinessProfilePatch.safeParse({ what_you_do: 'x'.repeat(501) }).success).toBe(false)
    expect(BusinessProfilePatch.safeParse({ stage: 'nope' }).success).toBe(false)
    expect(BusinessProfilePatch.safeParse({ niche: null, stage: 'growing' }).success).toBe(true)
  })

  it('toText only includes filled fields', () => {
    const text = businessProfileToText({ ...EMPTY_BUSINESS_PROFILE, what_you_do: 'Ensino automação', tones: ['Direto'] })
    expect(text).toContain('Ensino automação')
    expect(text).toContain('Direto')
    expect(text).not.toContain('## Momento')
  })

  it('toText uses labels for enums', () => {
    const text = businessProfileToText({ ...EMPTY_BUSINESS_PROFILE, stage: 'growing', weekly_videos: '2-3' })
    expect(text).toContain('Crescendo')
    expect(text).toContain('2–3 por semana')
  })

  it('toText of empty profile', () => {
    expect(businessProfileToText(EMPTY_BUSINESS_PROFILE)).toBe('Perfil de negócio não preenchido.')
  })

  it('isBusinessProfileFilled needs what_you_do and audience', () => {
    expect(isBusinessProfileFilled(EMPTY_BUSINESS_PROFILE)).toBe(false)
    expect(isBusinessProfileFilled({ ...EMPTY_BUSINESS_PROFILE, what_you_do: 'a', audience: 'b' })).toBe(true)
    expect(isBusinessProfileFilled({ ...EMPTY_BUSINESS_PROFILE, what_you_do: 'a' })).toBe(false)
  })

  it('hasAnyBusinessField ignores niche, updated_at, blank text and empty lists', () => {
    expect(hasAnyBusinessField(EMPTY_BUSINESS_PROFILE)).toBe(false)
    expect(hasAnyBusinessField({ ...EMPTY_BUSINESS_PROFILE, niche: 'odonto', updated_at: '2026-10-22T00:00:00Z' })).toBe(false)
    expect(hasAnyBusinessField({ ...EMPTY_BUSINESS_PROFILE, story: '   ' })).toBe(false)
    expect(hasAnyBusinessField({ ...EMPTY_BUSINESS_PROFILE, tones: ['Direto'] })).toBe(true)
    expect(hasAnyBusinessField({ ...EMPTY_BUSINESS_PROFILE, market: 'b2b' })).toBe(true)
  })

  it('toText ends with the full voice guide section', () => {
    const guide = '## Instagram\n**Ritmo:** frases curtas.'
    const text = businessProfileToText({ ...EMPTY_BUSINESS_PROFILE, what_you_do: 'X', voice_guide: guide })
    expect(text.endsWith(`## Guia de voz\n${guide}`)).toBe(true)
    expect(businessProfileToText({ ...EMPTY_BUSINESS_PROFILE, what_you_do: 'X' })).not.toContain('Guia de voz')
  })

  it('automatic voice guide does not count as a filled business field', () => {
    expect(
      hasAnyBusinessField({
        ...EMPTY_BUSINESS_PROFILE,
        voice_guide: 'x',
        voice_guide_source: 'auto',
        voice_guide_updated_at: '2026-10-23T12:00:00.000Z',
      }),
    ).toBe(false)
  })

  it('patch accepts voice_guide up to 4000 and never the source', () => {
    expect(BusinessProfilePatch.safeParse({ voice_guide: 'x'.repeat(4000) }).success).toBe(true)
    expect(BusinessProfilePatch.safeParse({ voice_guide: 'x'.repeat(4001) }).success).toBe(false)
    expect(BusinessProfilePatch.safeParse({ voice_guide_source: 'manual' }).success).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import { OfficialApiError } from '../src/official/errors.js'
import { createInstagramOfficial, IG_GRAPH_VERSION } from '../src/official/instagram.js'
import { MEDIA_METRICS, mediaMetricsFor, parseInsights, parseUsage, toPostMetrics } from '../src/official/instagram-insights.js'
import { fakeFetch, officialFixture } from './official-fetch.js'

const TOKEN = 'IGQ-fixture-token'
const G = `https://graph.instagram.com/${IG_GRAPH_VERSION}`
const BUC = (pct: number) =>
  JSON.stringify({ '17841400000000001': [{ type: 'instagram', call_count: pct, total_cputime: 1, total_time: 2, estimated_time_to_regain_access: 0 }] })

describe('mediaMetricsFor', () => {
  it('REELS, FEED e ignorados', () => {
    expect(mediaMetricsFor({ mediaType: 'VIDEO', mediaProductType: 'REELS' })).toBe(MEDIA_METRICS.REELS)
    expect(mediaMetricsFor({ mediaType: 'CAROUSEL_ALBUM', mediaProductType: 'FEED' })).toBe(MEDIA_METRICS.FEED)
    expect(mediaMetricsFor({ mediaType: 'VIDEO', mediaProductType: null })).toBe(MEDIA_METRICS.FEED)
    expect(mediaMetricsFor({ mediaType: 'IMAGE', mediaProductType: 'STORY' })).toBeNull()
    expect(mediaMetricsFor({ mediaType: 'VIDEO', mediaProductType: 'AD' })).toBeNull()
  })

  it('nunca pede impressions', () => {
    expect([...MEDIA_METRICS.FEED, ...MEDIA_METRICS.REELS]).not.toContain('impressions')
  })
})

describe('parseInsights e toPostMetrics', () => {
  it('values[0] e total_value; ausente ou não numérico vira null', () => {
    const r = parseInsights(officialFixture('ig-insights-total-value'), ['views', 'reach', 'reels_skip_rate', 'saved'])
    expect(r).toEqual({ views: 5300, reach: 4100, reels_skip_rate: 38.5, saved: null })
    expect(parseInsights({ data: [{ name: 'views', values: [{ value: 'x' }] }] }, ['views'])).toEqual({ views: null })
    expect(parseInsights(null, ['views'])).toEqual({ views: null })
  })

  it('mapeia para as colunas do snapshot', () => {
    const m = toPostMetrics(parseInsights(officialFixture('ig-insights-reel'), MEDIA_METRICS.REELS))
    expect(m).toEqual({
      views: 48210,
      likes: 2311,
      comments: 87,
      shares: 95,
      reach: 31544,
      saves: 312,
      reposts: 14,
      follows: null,
      profileVisits: null,
      avgWatchMs: 7412,
      totalWatchMs: 233811230,
      skipRate: null,
    })
    expect(toPostMetrics({ reels_skip_rate: 12.5 }).skipRate).toBe(12.5)
  })
})

describe('parseUsage', () => {
  it('máximo de cada header; sem header → null; lixo → null no campo', () => {
    expect(parseUsage(new Headers({ 'x-business-use-case-usage': BUC(50) }))).toEqual({ appPct: null, bucPct: 50 })
    expect(parseUsage(new Headers({ 'x-app-usage': '{"call_count":12,"total_time":40,"total_cputime":3}' }))).toEqual({
      appPct: 40,
      bucPct: null,
    })
    expect(parseUsage(new Headers())).toBeNull()
    expect(parseUsage(new Headers({ 'x-business-use-case-usage': 'lixo', 'x-app-usage': '{"call_count":5}' }))).toEqual({
      appPct: 5,
      bucPct: null,
    })
  })
})

describe('createInstagramOfficial — insights (C2)', () => {
  it('getMediaInsights pede as métricas na ordem e lê os valores', async () => {
    const f = fakeFetch([['GET', { json: officialFixture('ig-insights-reel'), headers: { 'x-business-use-case-usage': BUC(50) } }]])
    const ig = createInstagramOfficial(TOKEN, { fetch: f.fetch })
    const r = await ig.getMediaInsights('1790', MEDIA_METRICS.REELS)
    const u = f.calls[0]!.url
    expect(u.origin + u.pathname).toBe(`${G}/1790/insights`)
    expect(u.searchParams.get('metric')).toBe(MEDIA_METRICS.REELS.join(','))
    expect(u.searchParams.get('access_token')).toBe(TOKEN)
    expect(r.ig_reels_avg_watch_time).toBe(7412)
    expect(r.reels_skip_rate).toBeNull()
    expect(ig.usage()).toEqual({ appPct: null, bucPct: 50 })
  })

  it('getProfileStats lê os contadores', async () => {
    const f = fakeFetch([['GET', { json: officialFixture('ig-profile-stats') }]])
    const ig = createInstagramOfficial(TOKEN, { fetch: f.fetch })
    expect(await ig.getProfileStats()).toEqual({
      userId: '17841400000000001',
      username: 'ogabarbosa',
      name: 'Gabriel Barbosa',
      followers: 12873,
      follows: 412,
      mediaCount: 318,
    })
    expect(f.calls[0]!.url.searchParams.get('fields')).toBe('user_id,username,name,followers_count,follows_count,media_count')
  })

  it('getProfileStats sem followers_count → null', async () => {
    const f = fakeFetch([['GET', { json: { user_id: '1', username: 'x' } }]])
    const s = await createInstagramOfficial(TOKEN, { fetch: f.fetch }).getProfileStats()
    expect(s.followers).toBeNull()
    expect(s.mediaCount).toBeNull()
  })

  it('erros: 80002 rate_limited, 100 invalid, 190 auth', async () => {
    const run = async (name: string) => {
      const f = fakeFetch([['GET', { status: 400, json: officialFixture(name) }]])
      return createInstagramOfficial(TOKEN, { fetch: f.fetch }).getMediaInsights('1', ['views']).catch((e) => e)
    }
    const rate = await run('ig-error-80002')
    expect(rate).toBeInstanceOf(OfficialApiError)
    expect(rate.kind).toBe('rate_limited')
    const inv = await run('ig-error-100-unsupported')
    expect([inv.kind, inv.code]).toEqual(['invalid', '100'])
    expect((await run('ig-error-190-463')).kind).toBe('auth')
  })

  it('usage() vem também da resposta de erro e não herda o anterior', async () => {
    let n = 0
    const f = fakeFetch([
      [
        'GET',
        () =>
          ++n === 1
            ? { status: 400, json: officialFixture('ig-error-80002'), headers: { 'x-business-use-case-usage': BUC(95) } }
            : { json: officialFixture('ig-insights-feed') },
      ],
    ])
    const ig = createInstagramOfficial(TOKEN, { fetch: f.fetch })
    expect(ig.usage()).toEqual({ appPct: null, bucPct: null })
    await expect(ig.getMediaInsights('1', ['views'])).rejects.toBeInstanceOf(OfficialApiError)
    expect(ig.usage()).toEqual({ appPct: null, bucPct: 95 })
    await ig.getMediaInsights('1', MEDIA_METRICS.FEED)
    expect(ig.usage()).toEqual({ appPct: null, bucPct: null })
  })
})

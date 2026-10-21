import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { createTrendsSource, normalizeTweet, parseGithubTrending } from '../src/trends/source.js'

const items: any[] = JSON.parse(
  readFileSync(new URL('../fixtures/tweets-search.json', import.meta.url), 'utf8'),
)
const html = readFileSync(new URL('../fixtures/github-trending.html', import.meta.url), 'utf8')

describe('normalizeTweet', () => {
  it('normaliza os 6 tweets; noResults e retweet viram null', () => {
    const all = items.map(normalizeTweet)
    expect(all.filter((t) => t !== null)).toHaveLength(6)
    expect(all.filter((t) => t === null)).toHaveLength(2)
  })

  it('mapeia campos, usa fullText e faz parse do createdAt', () => {
    const t = normalizeTweet(items[0])!
    expect(t).toEqual({
      externalId: items[0].id,
      url: items[0].url,
      text: items[0].fullText,
      author: 'devana',
      likes: 5400,
      retweets: 820,
      replies: 143,
      bookmarks: 2100,
      views: 310000,
      postedAt: new Date('2026-10-15T12:00:00Z'),
      searchTerm: 'claude code min_faves:200',
    })
  })

  it('sem fullText cai em text; sem viewCount → views null', () => {
    const t = normalizeTweet(items[2])!
    expect(t.text).toBe(items[2].text)
    expect(t.views).toBeNull()
  })

  it('sem id ou texto, ou lixo → null; createdAt inválido → postedAt null', () => {
    expect(normalizeTweet({ ...items[0], id: undefined })).toBeNull()
    expect(normalizeTweet({ ...items[0], fullText: '', text: '' })).toBeNull()
    expect(normalizeTweet(null)).toBeNull()
    expect(normalizeTweet({ ...items[0], createdAt: 'lixo' })!.postedAt).toBeNull()
  })
})

describe('createTrendsSource.searchTweets', () => {
  it('chama o actor com os parâmetros esperados e dedup por externalId', async () => {
    const runActor = vi.fn().mockResolvedValue([...items, items[0]])
    const src = createTrendsSource('tok', { runActor })
    const tweets = await src.searchTweets({
      queries: ['claude code', 'open source ai'],
      since: '2026-10-14',
      until: '2026-10-15',
      perQuery: 30,
    })
    expect(runActor).toHaveBeenCalledTimes(1)
    const [token, actor, input] = runActor.mock.calls[0]!
    expect(token).toBe('tok')
    expect(actor).toBe('apidojo/tweet-scraper')
    expect(input).toEqual({
      searchTerms: ['claude code', 'open source ai'],
      maxItems: 60,
      sort: 'Top',
      start: '2026-10-14',
      end: '2026-10-15',
      includeSearchTerms: true,
    })
    expect(tweets).toHaveLength(6)
  })

  it('sem queries não chama o actor', async () => {
    const runActor = vi.fn()
    const src = createTrendsSource('t', { runActor })
    expect(await src.searchTweets({ queries: [], since: 'a', until: 'b', perQuery: 30 })).toEqual([])
    expect(runActor).not.toHaveBeenCalled()
  })
})

describe('parseGithubTrending', () => {
  it('extrai os 4 repos, com nulos onde falta', () => {
    const repos = parseGithubTrending(html)
    expect(repos).toHaveLength(4)
    expect(repos[0]).toEqual({
      fullName: 'acme/agent-kit',
      url: 'https://github.com/acme/agent-kit',
      description: 'Build & ship AI agents fast, with batteries included.',
      language: 'Python',
      starsToday: 1234,
      stars: 23481,
    })
    expect(repos[2]).toMatchObject({ fullName: 'foo/no-description', description: null, language: 'Rust' })
    expect(repos[3]).toMatchObject({ fullName: 'bar/no-language', language: null, starsToday: 45, stars: 1502 })
  })

  it('HTML sem artigos → lista vazia', () => {
    expect(parseGithubTrending('<html></html>')).toEqual([])
  })
})

describe('createTrendsSource.fetchGithubTrending', () => {
  const ok = (body: string) => ({ ok: true, status: 200, text: async () => body })

  it('busca geral e por linguagem, com dedup por fullName', async () => {
    const fetch = vi.fn().mockResolvedValue(ok(html))
    const src = createTrendsSource('t', { fetch: fetch as any })
    const repos = await src.fetchGithubTrending(['', 'python'])
    expect(fetch.mock.calls.map((c) => c[0])).toEqual([
      'https://github.com/trending?since=daily',
      'https://github.com/trending/python?since=daily',
    ])
    expect(repos).toHaveLength(4)
  })

  it('resposta não-200 lança Error com o status', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: false, status: 429, text: async () => '' })
    const src = createTrendsSource('t', { fetch: fetch as any })
    await expect(src.fetchGithubTrending([''])).rejects.toThrow(/429/)
  })

  it('envia user-agent e signal de timeout', async () => {
    const fetch = vi.fn().mockResolvedValue(ok(html))
    await createTrendsSource('t', { fetch: fetch as any }).fetchGithubTrending([''])
    const init = fetch.mock.calls[0]![1]
    expect(init.headers['user-agent']).toBe('autor-ai-research')
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })
})

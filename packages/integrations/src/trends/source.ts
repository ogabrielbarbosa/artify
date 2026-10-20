import { runActor as defaultRunActor, type RunActor } from '../apify/client.js'
import { parseGithubTrending, type TrendingRepo } from './github.js'
import { normalizeTweet, type Tweet } from './tweets.js'

export { parseGithubTrending } from './github.js'
export type { TrendingRepo } from './github.js'
export { normalizeTweet } from './tweets.js'
export type { Tweet } from './tweets.js'

export interface TrendsSource {
  searchTweets(a: { queries: string[]; since: string; until: string; perQuery: number }): Promise<Tweet[]>
  /** `''` = trending geral. Dedup por `fullName`. */
  fetchGithubTrending(languages: string[]): Promise<TrendingRepo[]>
}

const TWEET_ACTOR_ID = 'apidojo/tweet-scraper'

/** `opts.runActor` e `opts.fetch` existem para testes: injete fakes para nunca chamar Apify nem GitHub. */
export function createTrendsSource(
  token: string,
  opts: { runActor?: RunActor; fetch?: typeof fetch } = {},
): TrendsSource {
  const run = opts.runActor ?? defaultRunActor
  const doFetch = opts.fetch ?? fetch
  return {
    async searchTweets({ queries, since, until, perQuery }) {
      if (queries.length === 0) return []
      // Sem `tweetLanguage`: o actor cobra por tweet e o filtro de idioma vai nas queries.
      const items = await run(token, TWEET_ACTOR_ID, {
        searchTerms: queries,
        maxItems: queries.length * perQuery,
        sort: 'Top',
        start: since,
        end: until,
        includeSearchTerms: true,
      })
      const seen = new Map<string, Tweet>()
      for (const item of items) {
        const t = normalizeTweet(item)
        if (t && !seen.has(t.externalId)) seen.set(t.externalId, t)
      }
      return [...seen.values()]
    },
    async fetchGithubTrending(languages) {
      const seen = new Map<string, TrendingRepo>()
      for (const lang of languages) {
        const url = `https://github.com/trending${lang ? `/${encodeURIComponent(lang)}` : ''}?since=daily`
        const res = await doFetch(url, {
          headers: { accept: 'text/html', 'user-agent': 'autor-ai-research' },
          signal: AbortSignal.timeout(15_000),
        })
        if (!res.ok) throw new Error(`GitHub Trending respondeu ${res.status} (${url})`)
        for (const repo of parseGithubTrending(await res.text())) {
          if (!seen.has(repo.fullName)) seen.set(repo.fullName, repo)
        }
      }
      return [...seen.values()]
    },
  }
}

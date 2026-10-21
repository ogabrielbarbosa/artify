import type { RedditPost, TrendingRepo, Tweet } from '@repo/integrations'
import {
  RESEARCH_GITHUB_LANGUAGES,
  RESEARCH_MAX_ITEMS,
  RESEARCH_REDDIT_PER_SUBREDDIT,
  RESEARCH_TWEETS_PER_QUERY,
} from '../config.js'
import type { JobDeps } from '../deps.js'
import { addDays } from './dates.js'
import type { CollectedItem, ResearchPlan, ResearchSource, SourceStats } from './types.js'

type Collector = () => Promise<CollectedItem[]>

const BODY_MAX = 600

/** Maiores primeiro (sort estável), corta em `max` e numera `x1..`, `r1..`, `w1..`, `g1..`. */
function rank<T>(rows: T[], score: (r: T) => number, max: number): T[] {
  return [...rows].sort((a, b) => score(b) - score(a)).slice(0, max)
}

/** Só http(s): a URL vai para `<a href>`, então `javascript:` e caminho relativo ficam de fora. */
function isHttpUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

const withRefs = (prefix: string, items: Omit<CollectedItem, 'ref'>[]): CollectedItem[] =>
  items.filter((it) => isHttpUrl(it.url)).map((it, i) => ({ ...it, ref: `${prefix}${i + 1}` }))

async function collectX(deps: Pick<JobDeps, 'trends'>, plan: ResearchPlan, today: string): Promise<CollectedItem[]> {
  const queries = plan.x_queries.map((q) => q.query)
  if (queries.length === 0) throw new Error('no_queries')
  const tweets: Tweet[] = await deps.trends.searchTweets({
    queries,
    since: addDays(today, -1),
    until: today,
    perQuery: RESEARCH_TWEETS_PER_QUERY,
  })
  const top = rank(tweets, (t) => t.likes + t.retweets + t.bookmarks, RESEARCH_MAX_ITEMS.x)
  return withRefs(
    'x',
    top.map((t) => ({
      source: 'x' as const,
      url: t.url,
      title: null,
      body: t.text,
      author: t.author,
      metrics: {
        likes: t.likes,
        retweets: t.retweets,
        replies: t.replies,
        bookmarks: t.bookmarks,
        ...(t.views !== null ? { views: t.views } : {}),
      },
      publishedAt: t.postedAt,
    })),
  )
}

async function collectReddit(deps: Pick<JobDeps, 'reddit'>, plan: ResearchPlan): Promise<CollectedItem[]> {
  if (plan.subreddits.length === 0) throw new Error('no_subreddits')
  const posts: RedditPost[] = await deps.reddit.fetchTop(plan.subreddits, RESEARCH_REDDIT_PER_SUBREDDIT)
  const top = rank(posts, (p) => p.score, RESEARCH_MAX_ITEMS.reddit)
  return withRefs(
    'r',
    top.map((p) => ({
      source: 'reddit' as const,
      url: p.url,
      title: p.title,
      body: p.body,
      author: null,
      metrics: { score: p.score, comments: p.numComments },
      publishedAt: p.postedAt,
    })),
  )
}

async function collectWeb(deps: Pick<JobDeps, 'ai'>, plan: ResearchPlan): Promise<CollectedItem[]> {
  const settled = await Promise.allSettled(plan.web_queries.map((q) => deps.ai.searchWeb(q)))
  const ok = settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
  if (ok.length === 0) {
    const first = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    throw first ? first.reason : new Error('no_queries')
  }
  const byUrl = new Map<string, Omit<CollectedItem, 'ref'>>()
  for (const res of ok) {
    for (const s of res.sources) {
      if (byUrl.has(s.url) || !isHttpUrl(s.url)) continue
      byUrl.set(s.url, {
        source: 'web',
        url: s.url,
        title: s.title,
        body: s.snippet ?? (res.summary.slice(0, BODY_MAX) || null),
        author: null,
        metrics: {},
        publishedAt: null,
      })
    }
  }
  // Sem métrica de engajamento: vale a ordem em que as buscas devolveram.
  return withRefs('w', [...byUrl.values()].slice(0, RESEARCH_MAX_ITEMS.web))
}

async function collectGithub(deps: Pick<JobDeps, 'trends'>): Promise<CollectedItem[]> {
  const repos: TrendingRepo[] = await deps.trends.fetchGithubTrending(RESEARCH_GITHUB_LANGUAGES)
  const top = rank(repos, (r) => r.starsToday, RESEARCH_MAX_ITEMS.github)
  return withRefs(
    'g',
    top.map((r) => ({
      source: 'github' as const,
      url: r.url,
      title: r.fullName,
      body: r.description,
      author: r.fullName.split('/')[0] ?? null,
      metrics: { stars_today: r.starsToday, stars: r.stars },
      publishedAt: null,
    })),
  )
}

/**
 * Passo 2 da skill (coleta): as quatro fontes em paralelo. Uma que falha vira
 * `stats[fonte].error` e as outras seguem; quem decide se tudo falhou é o handler.
 */
export async function collectSources(
  deps: Pick<JobDeps, 'reddit' | 'trends' | 'ai'>,
  plan: ResearchPlan,
  today: string,
): Promise<{ items: CollectedItem[]; stats: SourceStats }> {
  const collectors: Record<ResearchSource, Collector> = {
    x: () => collectX(deps, plan, today),
    reddit: () => collectReddit(deps, plan),
    web: () => collectWeb(deps, plan),
    github: () => collectGithub(deps),
  }
  const sources = Object.keys(collectors) as ResearchSource[]
  const settled = await Promise.allSettled(sources.map((s) => collectors[s]()))
  const items: CollectedItem[] = []
  const stats = {} as SourceStats
  sources.forEach((s, i) => {
    const r = settled[i]!
    if (r.status === 'fulfilled') {
      items.push(...r.value)
      stats[s] = { count: r.value.length }
    } else {
      stats[s] = { count: 0, error: r.reason instanceof Error ? r.reason.message : String(r.reason) }
    }
  })
  return { items, stats }
}

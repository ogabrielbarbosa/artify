import { z } from 'zod'
import { runActor as defaultRunActor, type RunActor } from '../apify/client.js'

export type RedditPost = {
  externalId: string
  subreddit: string
  title: string
  body: string | null
  score: number
  numComments: number
  url: string
  postedAt: Date
}

export interface RedditSource {
  fetchTop(subreddits: string[], perSubreddit: number): Promise<RedditPost[]>
}

const ACTOR_ID = 'trudax/reddit-scraper-lite'

const rawPostSchema = z
  .object({
    id: z.string(),
    parsedId: z.string().nullish(),
    parsedCommunityName: z.string(),
    title: z.string(),
    body: z.string().nullish(),
    // Só vêm com includeMediaLinks: true. Ausente → 0 (documentado abaixo).
    upVotes: z.number().nullish(),
    numberOfComments: z.number().nullish(),
    url: z.string(),
    createdAt: z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'createdAt inválido'),
  })
  .passthrough()

/** `null` quando o item não é um post (comunidade, comentário, usuário). */
export function normalizeRedditPost(raw: unknown): RedditPost | null {
  if (raw == null || typeof raw !== 'object' || (raw as { dataType?: unknown }).dataType !== 'post') {
    return null
  }
  const parsed = rawPostSchema.safeParse(raw)
  if (!parsed.success) {
    const id = (raw as { id?: unknown }).id
    throw new Error(`Post do Reddit malformado (id=${String(id)}): ${parsed.error.message}`)
  }
  const r = parsed.data
  return {
    externalId: r.parsedId ?? r.id,
    subreddit: r.parsedCommunityName.toLowerCase(),
    title: r.title,
    body: r.body || null,
    // Score negativo é legítimo no Reddit; só a ausência vira 0.
    score: r.upVotes ?? 0,
    numComments: r.numberOfComments ?? 0,
    url: r.url,
    postedAt: new Date(r.createdAt),
  }
}

/** `opts.runActor` existe para testes: injete um fake para nunca chamar o Apify. */
export function createRedditSource(token: string, opts: { runActor?: RunActor } = {}): RedditSource {
  const run = opts.runActor ?? defaultRunActor
  return {
    async fetchTop(subreddits, perSubreddit) {
      if (subreddits.length === 0) return []
      const items = await run(token, ACTOR_ID, {
        startUrls: subreddits.map((s) => ({ url: `https://www.reddit.com/r/${s}/top/?t=day` })),
        maxItems: subreddits.length * perSubreddit,
        maxPostCount: perSubreddit,
        skipComments: true,
        skipUserPosts: true,
        skipCommunity: true,
        includeMediaLinks: true,
      })
      return items.map(normalizeRedditPost).filter((p): p is RedditPost => p !== null)
    },
  }
}

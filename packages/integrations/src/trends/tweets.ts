import { z } from 'zod'

export type Tweet = {
  externalId: string
  url: string
  text: string
  author: string | null
  likes: number
  retweets: number
  replies: number
  bookmarks: number
  views: number | null
  postedAt: Date | null
  searchTerm: string | null
}

const rawTweetSchema = z
  .object({
    id: z.string().min(1),
    url: z.string().nullish(),
    twitterUrl: z.string().nullish(),
    text: z.string().nullish(),
    fullText: z.string().nullish(),
    author: z.object({ userName: z.string().nullish() }).passthrough().nullish(),
    likeCount: z.number().nullish(),
    retweetCount: z.number().nullish(),
    replyCount: z.number().nullish(),
    bookmarkCount: z.number().nullish(),
    viewCount: z.number().nullish(),
    // Formato do Twitter: "Wed Oct 15 12:00:00 +0000 2026".
    createdAt: z.string().nullish(),
    isRetweet: z.boolean().nullish(),
    searchTerm: z.string().nullish(),
  })
  .passthrough()

/** `null` para placeholder `noResults`, retweet e item sem id ou texto. Nunca lança. */
export function normalizeTweet(raw: unknown): Tweet | null {
  if (raw == null || typeof raw !== 'object') return null
  if ((raw as { noResults?: unknown }).noResults) return null
  const parsed = rawTweetSchema.safeParse(raw)
  if (!parsed.success) return null
  const r = parsed.data
  if (r.isRetweet) return null
  const text = (r.fullText || r.text || '').trim()
  if (!text) return null
  const posted = r.createdAt ? new Date(r.createdAt) : null
  return {
    externalId: r.id,
    url: r.url ?? r.twitterUrl ?? `https://x.com/i/status/${r.id}`,
    text,
    author: r.author?.userName ?? null,
    likes: r.likeCount ?? 0,
    retweets: r.retweetCount ?? 0,
    replies: r.replyCount ?? 0,
    bookmarks: r.bookmarkCount ?? 0,
    views: r.viewCount ?? null,
    postedAt: posted && !Number.isNaN(posted.getTime()) ? posted : null,
    searchTerm: r.searchTerm ?? null,
  }
}

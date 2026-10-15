import { z } from 'zod'
import { runActor as defaultRunActor, type RunActor } from './client.js'

export type IgProfile = {
  handle: string
  externalId: string
  displayName: string | null
  avatarUrl: string | null
  followers: number | null
  following: number | null
  postCount: number | null
  isPrivate: boolean
}

export type IgPost = {
  externalId: string
  ownerHandle: string
  format: 'reel' | 'carousel' | 'image'
  url: string
  thumbnailUrl: string | null
  caption: string | null
  postedAt: Date
  durationSeconds: number | null
  isPinned: boolean
  views: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  media: { videoUrl: string | null; slideUrls: string[] } // transitório
}

export interface InstagramSource {
  /** null = inexistente ou privado */
  fetchProfile(handle: string): Promise<IgProfile | null>
  fetchPosts(handle: string, opts: { limit: number; newerThan?: Date }): Promise<IgPost[]>
  /** null = apagado, privado ou inválido */
  fetchPost(url: string): Promise<IgPost | null>
}

const ACTOR_ID = 'apify/instagram-scraper'

const num = z.number().nullish()
const str = z.string().nullish()

const rawPostSchema = z
  .object({
    shortCode: z.string(),
    type: z.enum(['Video', 'Sidecar', 'Image']),
    url: z.string(),
    timestamp: z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'timestamp inválido'),
    ownerUsername: z.string(),
    caption: str,
    displayUrl: str,
    images: z.array(z.string()).nullish(),
    childPosts: z.array(z.object({ displayUrl: str }).passthrough()).nullish(),
    videoUrl: str,
    videoDuration: num,
    videoPlayCount: num,
    igPlayCount: num,
    videoViewCount: num,
    likesCount: num,
    commentsCount: num,
    isPinned: z.boolean().nullish(),
  })
  .passthrough()

const rawProfileSchema = z
  .object({
    username: z.string(),
    id: z.string(),
    fullName: str,
    profilePicUrl: str,
    profilePicUrlHD: str,
    followersCount: num,
    followsCount: num,
    postsCount: num,
    private: z.boolean().nullish(),
  })
  .passthrough()

/** Métrica ausente ou negativa (ex.: curtidas ocultas = -1) vira null, nunca 0. */
const metric = (v: number | null | undefined): number | null =>
  typeof v === 'number' && v >= 0 ? v : null

const FORMATS = { Video: 'reel', Sidecar: 'carousel', Image: 'image' } as const

export function normalizeIgPost(raw: unknown): IgPost {
  const parsed = rawPostSchema.safeParse(raw)
  if (!parsed.success) {
    const code = (raw as { shortCode?: unknown } | null)?.shortCode
    throw new Error(
      `Post do Instagram malformado (shortCode=${String(code)}): ${parsed.error.message}`,
    )
  }
  const r = parsed.data
  const fromChildren = (r.childPosts ?? []).map((c) => c.displayUrl).filter((u): u is string => !!u)
  const slideUrls =
    r.type === 'Image'
      ? r.displayUrl
        ? [r.displayUrl]
        : []
      : fromChildren.length > 0
        ? fromChildren
        : (r.images ?? [])

  return {
    externalId: r.shortCode,
    ownerHandle: r.ownerUsername.toLowerCase(),
    format: FORMATS[r.type],
    url: r.url,
    thumbnailUrl: r.displayUrl ?? null,
    caption: r.caption ?? null,
    postedAt: new Date(r.timestamp),
    durationSeconds: metric(r.videoDuration),
    isPinned: r.isPinned ?? false,
    views: metric(r.videoPlayCount) ?? metric(r.igPlayCount) ?? metric(r.videoViewCount),
    likes: metric(r.likesCount),
    comments: metric(r.commentsCount),
    shares: null,
    media: { videoUrl: r.videoUrl ?? null, slideUrls },
  }
}

/** Item de erro do actor (`error`/`errorDescription`) ou sem `username` → null. */
export function normalizeIgProfile(raw: unknown): IgProfile | null {
  if (raw == null || typeof raw !== 'object' || (raw as { error?: unknown }).error != null) return null
  const parsed = rawProfileSchema.safeParse(raw)
  if (!parsed.success) return null
  const r = parsed.data
  return {
    handle: r.username.toLowerCase(),
    externalId: r.id,
    displayName: r.fullName || null,
    avatarUrl: r.profilePicUrlHD ?? r.profilePicUrl ?? null,
    followers: metric(r.followersCount),
    following: metric(r.followsCount),
    postCount: metric(r.postsCount),
    isPrivate: r.private ?? false,
  }
}

const isErrorItem = (raw: unknown) => raw != null && typeof raw === 'object' && (raw as { error?: unknown }).error != null

/**
 * `opts.runActor` existe para testes: injete um fake para nunca chamar o Apify.
 */
export function createInstagramSource(
  token: string,
  opts: { runActor?: RunActor } = {},
): InstagramSource {
  const run = opts.runActor ?? defaultRunActor
  const profileUrl = (handle: string) => `https://www.instagram.com/${handle}/`

  return {
    async fetchProfile(handle) {
      const items = await run(token, ACTOR_ID, {
        directUrls: [profileUrl(handle)],
        resultsType: 'details',
        resultsLimit: 1,
      })
      const profile = normalizeIgProfile(items[0])
      return profile && !profile.isPrivate ? profile : null
    },

    async fetchPosts(handle, { limit, newerThan }) {
      const items = await run(token, ACTOR_ID, {
        directUrls: [profileUrl(handle)],
        resultsType: 'posts',
        resultsLimit: limit,
        ...(newerThan ? { onlyPostsNewerThan: newerThan.toISOString() } : {}),
      })
      return items.filter((i) => !isErrorItem(i)).map(normalizeIgPost)
    },

    async fetchPost(url) {
      const items = await run(token, ACTOR_ID, {
        directUrls: [url],
        resultsType: 'posts',
        resultsLimit: 1,
      })
      const item = items[0]
      return item == null || isErrorItem(item) ? null : normalizeIgPost(item)
    },
  }
}

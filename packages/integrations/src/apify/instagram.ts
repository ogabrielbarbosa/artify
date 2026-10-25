import { z } from 'zod'
import { runActor as defaultRunActor, type RunActor } from './client.js'

import type { Post, PlatformSource, Profile } from '../platform.js'

const ACTOR_ID = 'apify/instagram-scraper'
const PROFILE_ACTOR_ID = 'apify/instagram-profile-scraper'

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
    biography: str,
    externalUrl: str,
    externalUrls: z.array(z.object({ url: str }).passthrough()).nullish(),
    verified: z.boolean().nullish(),
    isBusinessAccount: z.boolean().nullish(),
    businessCategoryName: str,
  })
  .passthrough()

/** Métrica ausente ou negativa (ex.: curtidas ocultas = -1) vira null, nunca 0. */
const metric = (v: number | null | undefined): number | null =>
  typeof v === 'number' && v >= 0 ? v : null

const FORMATS = { Video: 'reel', Sidecar: 'carousel', Image: 'image' } as const

export function normalizeIgPost(raw: unknown): Post {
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
    platformData: {},
    media: { videoUrl: r.videoUrl ?? null, slideUrls },
    raw,
  }
}

/** Último segmento do pathname da URL da foto, sem extensão; null se inválida ou fora de `[A-Za-z0-9_-]` (entra em caminho do Storage). */
export function avatarSourceId(url: string | null): string | null {
  if (!url) return null
  try {
    const last = new URL(url).pathname.split('/').filter(Boolean).pop()
    if (!last) return null
    const dot = last.lastIndexOf('.')
    const id = dot > 0 ? last.slice(0, dot) : last
    return /^[A-Za-z0-9_-]+$/.test(id) ? id : null
  } catch {
    return null
  }
}

/** Item de erro do actor (`error`/`errorDescription`) ou sem `username` → null. */
export function normalizeIgProfile(raw: unknown): Profile | null {
  if (raw == null || typeof raw !== 'object' || (raw as { error?: unknown }).error != null) return null
  const parsed = rawProfileSchema.safeParse(raw)
  if (!parsed.success) return null
  const r = parsed.data
  const avatarUrl = r.profilePicUrlHD ?? r.profilePicUrl ?? null
  return {
    handle: r.username.toLowerCase(),
    externalId: r.id,
    displayName: r.fullName || null,
    avatarUrl,
    avatarSourceId: avatarSourceId(avatarUrl),
    bio: r.biography || null,
    externalUrl: r.externalUrl || r.externalUrls?.[0]?.url || null,
    isVerified: r.verified ?? false,
    isBusiness: r.isBusinessAccount ?? false,
    category: r.businessCategoryName || null,
    followers: metric(r.followersCount),
    following: metric(r.followsCount),
    postCount: metric(r.postsCount),
    isPrivate: r.private ?? false,
    platformData: {},
  }
}

const isErrorItem = (raw: unknown) => raw != null && typeof raw === 'object' && (raw as { error?: unknown }).error != null

/**
 * `opts.runActor` existe para testes: injete um fake para nunca chamar o Apify.
 */
export function createInstagramSource(
  token: string,
  opts: { runActor?: RunActor } = {},
): PlatformSource {
  const run = opts.runActor ?? defaultRunActor
  const profileUrl = (handle: string) => `https://www.instagram.com/${handle}/`

  return {
    platform: 'instagram',
    async fetchProfile(handle) {
      const items = await run(token, PROFILE_ACTOR_ID, { usernames: [handle] })
      const profile = normalizeIgProfile(items[0])
      return profile && !profile.isPrivate ? profile : null
    },

    /**
     * `resultsType: 'posts'` só lê o grid do perfil: reel publicado sem
     * "compartilhar no feed" fica só na aba Reels. Busca as duas, junta por
     * shortCode e corta no `limit` do mais novo ao mais antigo.
     */
    async fetchPosts(handle, { limit, newerThan }) {
      const input = (resultsType: 'posts' | 'reels') => ({
        directUrls: [profileUrl(handle)],
        resultsType,
        resultsLimit: limit,
        ...(newerThan ? { onlyPostsNewerThan: newerThan.toISOString() } : {}),
      })
      const [grid, reels] = await Promise.all([
        run(token, ACTOR_ID, input('posts')),
        run(token, ACTOR_ID, input('reels')),
      ])
      const byId = new Map<string, Post>()
      for (const item of [...grid, ...reels]) {
        if (isErrorItem(item)) continue
        const post = normalizeIgPost(item)
        if (!byId.has(post.externalId)) byId.set(post.externalId, post)
      }
      return [...byId.values()]
        .sort((a, b) => b.postedAt.getTime() - a.postedAt.getTime())
        .slice(0, limit)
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

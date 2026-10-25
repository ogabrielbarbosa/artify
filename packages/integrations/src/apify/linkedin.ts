import { z } from 'zod'
import { runActor as defaultRunActor, type RunActor } from './client.js'
import type { PlatformSource, Post, Profile } from '../platform.js'

const PROFILE_ACTOR_ID = 'harvestapi/linkedin-profile-scraper'
const POSTS_ACTOR_ID = 'harvestapi/linkedin-profile-posts'
const PROFILE_MODE = 'Profile details no email ($4 per 1k)'
const MAX_DOCUMENT_PAGES = 20

const num = z.number().nullish()
const str = z.string().nullish()
// Campos aninhados do perfil são tolerantes: forma estranha vira null/[] em vez de derrubar o perfil.
const lstr = z.string().nullish().catch(null)
const lnum = z.number().nullish().catch(null)
const dateText = z.object({ text: lstr }).passthrough().nullish().catch(null)

const rawProfileSchema = z
  .object({
    id: z.string(),
    publicIdentifier: z.string(),
    firstName: lstr,
    lastName: lstr,
    headline: lstr,
    about: lstr,
    verified: z.boolean().nullish().catch(null),
    creator: z.boolean().nullish().catch(null),
    influencer: z.boolean().nullish().catch(null),
    followerCount: lnum,
    connectionsCount: lnum,
    photo: lstr,
    profilePicture: z.object({ url: lstr }).passthrough().nullish().catch(null),
    location: z.object({ linkedinText: lstr }).passthrough().nullish().catch(null),
    experience: z
      .array(
        z
          .object({
            position: lstr,
            companyName: lstr,
            duration: lstr,
            startDate: dateText,
            endDate: dateText,
            description: lstr,
          })
          .passthrough()
          .catch({}),
      )
      .nullish()
      .catch([]),
    education: z.array(z.unknown()).nullish().catch([]),
    skills: z.array(z.object({ name: lstr }).passthrough().catch({})).nullish().catch([]),
    topSkills: z.array(z.string().catch('')).nullish().catch([]),
    featured: z.unknown().nullish(),
    companyWebsites: z.array(z.object({ url: lstr }).passthrough().catch({})).nullish().catch([]),
  })
  .passthrough()

const videoObj = z
  .object({ videoUrl: str, url: str, streamUrl: str })
  .passthrough()

const rawPostSchema = z
  .object({
    id: str,
    entityId: str,
    shareUrn: str,
    linkedinUrl: str,
    type: str,
    content: str,
    author: z.object({ publicIdentifier: z.string() }).passthrough(),
    postedAt: z.object({ timestamp: z.number() }).passthrough(),
    engagement: z
      .object({
        likes: num,
        comments: num,
        shares: num,
        reactions: z.array(z.object({ type: z.string(), count: z.number() }).passthrough()).nullish(),
      })
      .passthrough()
      .nullish(),
    postImages: z.array(z.object({ url: z.string() }).passthrough()).nullish(),
    article: z.unknown().nullish(),
    document: z
      .object({
        title: str,
        totalPageCount: num,
        manifestUrl: str,
        coverPages: z.array(z.object({ imageUrls: z.array(z.string()).nullish() }).passthrough()).nullish(),
      })
      .passthrough()
      .nullish(),
    postVideo: videoObj.nullish(),
    video: videoObj.nullish(),
  })
  .passthrough()

const metric = (v: number | null | undefined): number | null =>
  typeof v === 'number' && v >= 0 ? v : null

/** Último segmento do caminho da URL sem extensão, só `[A-Za-z0-9_-]` (vira nome de arquivo no Storage). */
function liAvatarSourceId(url: string | null): string | null {
  if (!url) return null
  try {
    const last = new URL(url).pathname.split('/').filter(Boolean).pop()
    if (!last) return null
    const dot = last.lastIndexOf('.')
    const base = (dot > 0 ? last.slice(0, dot) : last).replace(/[^A-Za-z0-9_-]/g, '')
    return base || null
  } catch {
    return null
  }
}

const isErrorItem = (raw: unknown) =>
  raw == null || typeof raw !== 'object' || (raw as { error?: unknown }).error != null

export function normalizeLiProfile(raw: unknown): Profile | null {
  if (isErrorItem(raw)) return null
  const parsed = rawProfileSchema.safeParse(raw)
  if (!parsed.success) return null
  const r = parsed.data
  const avatarUrl = r.profilePicture?.url || r.photo || null
  const displayName = [r.firstName, r.lastName].filter(Boolean).join(' ')
  return {
    handle: r.publicIdentifier.toLowerCase(),
    externalId: r.id,
    displayName: displayName || null,
    avatarUrl,
    avatarSourceId: liAvatarSourceId(avatarUrl),
    bio: r.about || null,
    externalUrl: r.companyWebsites?.find((w) => w.url)?.url || null,
    isVerified: r.verified ?? false,
    isBusiness: false,
    category: r.headline || null,
    followers: metric(r.followerCount),
    following: null,
    postCount: null,
    isPrivate: false,
    platformData: {
      experience: (r.experience ?? []).map((e) => ({
        position: e.position ?? null,
        companyName: e.companyName ?? null,
        duration: e.duration ?? null,
        startDate: e.startDate?.text ?? null,
        endDate: e.endDate?.text ?? null,
        description: e.description ?? null,
      })),
      education: r.education ?? [],
      topSkills: (r.topSkills ?? []).filter(Boolean),
      skills: (r.skills ?? []).map((s) => s.name).filter((n): n is string => Boolean(n)),
      featured: r.featured ?? null,
      connectionsCount: r.connectionsCount ?? null,
      location: r.location?.linkedinText ?? null,
      creator: r.creator ?? false,
      influencer: r.influencer ?? false,
    },
  }
}

/** Mesma regra do `detectPost` do core (integrations não importa o core). */
const canonicalUrl = (digits: string, type = 'activity') =>
  `https://www.linkedin.com/feed/update/urn:li:${type}:${digits}/`

type LiId = { digits: string; type: string }

/**
 * Id do post: um `activity:<n>` explícito (shareUrn/entityId/id/linkedinUrl) tem prioridade;
 * só depois vale o `share`/`ugcPost` ou o número solto no fim do id, guardando o tipo real.
 */
const resolveLiId = (...ids: (string | null | undefined)[]): LiId | null => {
  for (const id of ids) {
    const m = id?.match(/activity[:-](\d+)/)
    if (m) return { digits: m[1]!, type: 'activity' }
  }
  for (const id of ids) {
    const m = id?.match(/urn:li:(share|ugcPost):(\d+)/i)
    if (m) return { digits: m[2]!, type: m[1]!.toLowerCase() === 'share' ? 'share' : 'ugcPost' }
  }
  for (const id of ids) {
    const m = id?.match(/(\d{6,})\s*$/)
    if (m) return { digits: m[1]!, type: 'activity' }
  }
  return null
}

/** URLs de página de um manifest de documento; tolera formas diferentes. `null` = não achou. */
function pagesFromManifest(json: unknown): string[] | null {
  const strs = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((u): u is string => typeof u === 'string' && u.length > 0) : []
  const fromPages = (v: unknown): string[] =>
    Array.isArray(v)
      ? v.flatMap((p) => (typeof p === 'string' ? [p] : (strs((p as { imageUrls?: unknown })?.imageUrls)[0] ?? [])))
      : []
  if (Array.isArray(json)) return fromPages(json).length ? fromPages(json) : null
  if (json == null || typeof json !== 'object') return null
  const o = json as { pages?: unknown; imageUrls?: unknown; perResolutions?: unknown }
  const direct = fromPages(o.pages)
  if (direct.length) return direct
  if (strs(o.imageUrls).length) return strs(o.imageUrls)
  if (Array.isArray(o.perResolutions)) {
    const best = [...o.perResolutions]
      .filter((x) => x && typeof x === 'object')
      .sort((a, b) => ((b as { width?: number }).width ?? 0) - ((a as { width?: number }).width ?? 0))
    for (const res of best) {
      const urls = strs((res as { imageUrls?: unknown }).imageUrls)
      if (urls.length) return urls
    }
  }
  return null
}

/** Post cru → Post. `pages`: URLs das páginas do documento, já resolvidas. null para repost/quote. */
export function normalizeLiPost(raw: unknown, pages?: string[]): Post | null {
  if (raw != null && typeof raw === 'object') {
    const o = raw as Record<string, unknown>
    if (o.repostId != null || o.repostedBy != null || o.repost != null) return null
  }
  const parsed = rawPostSchema.safeParse(raw)
  const resolved = parsed.success
    ? resolveLiId(parsed.data.shareUrn, parsed.data.entityId, parsed.data.id, parsed.data.linkedinUrl)
    : null
  if (!parsed.success || !resolved) {
    const id = (raw as { id?: unknown } | null)?.id
    throw new Error(
      `Post do LinkedIn malformado (id=${String(id)}): ${parsed.success ? 'sem id de atividade' : parsed.error.message}`,
    )
  }
  const r = parsed.data
  const digits = resolved.digits
  const images = (r.postImages ?? []).map((i) => i.url)
  const cover = r.document?.coverPages?.[0]?.imageUrls?.[0] ?? null
  const videoObject = r.postVideo ?? r.video ?? null
  const videoUrl = videoObject?.videoUrl || videoObject?.url || videoObject?.streamUrl || null
  const isVideo = !r.document && images.length === 0 && (videoObject != null || /video/i.test(r.type ?? ''))
  const format = r.document ? 'document' : images.length ? 'image' : isVideo ? 'video' : 'text'
  const e = r.engagement

  return {
    externalId: digits,
    ownerHandle: r.author.publicIdentifier.toLowerCase(),
    format,
    url: canonicalUrl(digits, resolved.type),
    thumbnailUrl: images[0] ?? cover ?? null,
    caption: r.content ?? null,
    postedAt: new Date(r.postedAt.timestamp),
    durationSeconds: null,
    isPinned: false,
    views: null,
    likes: metric(e?.likes),
    comments: metric(e?.comments),
    shares: metric(e?.shares),
    platformData: {
      reactions: Object.fromEntries((e?.reactions ?? []).map((x) => [x.type, x.count])),
      article: r.article ?? null,
      document_title: r.document?.title ?? null,
      page_count: r.document?.totalPageCount ?? null,
      ...(format === 'video' && !videoUrl ? { video_unavailable: true } : {}),
    },
    media: {
      videoUrl: format === 'video' ? videoUrl : null,
      slideUrls: format === 'image' ? images : format === 'document' ? (pages ?? (cover ? [cover] : [])) : [],
    },
    raw,
  }
}

/**
 * `opts.runActor` e `opts.fetch` existem para testes: injete fakes para nunca chamar Apify nem rede.
 */
export function createLinkedInSource(
  token: string,
  opts: { runActor?: RunActor; fetch?: typeof fetch } = {},
): PlatformSource {
  const run = opts.runActor ?? defaultRunActor
  const doFetch = opts.fetch ?? fetch
  const profileUrl = (handle: string) => `https://www.linkedin.com/in/${handle}`

  async function documentPages(raw: unknown): Promise<string[] | undefined> {
    const doc = (raw as { document?: { manifestUrl?: unknown; coverPages?: unknown } } | null)?.document
    if (!doc || typeof doc.manifestUrl !== 'string') return undefined
    try {
      const res = await doFetch(doc.manifestUrl)
      if (!res.ok) return undefined
      return pagesFromManifest(await res.json())?.slice(0, MAX_DOCUMENT_PAGES)
    } catch {
      return undefined
    }
  }

  async function toPost(raw: unknown): Promise<Post | null> {
    if (isErrorItem(raw)) return null
    const pages = await documentPages(raw)
    return normalizeLiPost(raw, pages)
  }

  return {
    platform: 'linkedin',
    async fetchProfile(handle) {
      const items = await run(token, PROFILE_ACTOR_ID, {
        profileScraperMode: PROFILE_MODE,
        queries: [profileUrl(handle)],
      })
      return normalizeLiProfile(items[0])
    },

    async fetchPosts(handle, { limit, newerThan }) {
      const items = await run(token, POSTS_ACTOR_ID, {
        targetUrls: [profileUrl(handle)],
        maxPosts: limit,
        includeReposts: false,
        includeQuotePosts: false,
        ...(newerThan ? { postedLimitDate: newerThan.toISOString() } : {}),
      })
      const out: Post[] = []
      let failures = 0
      let lastError: unknown
      for (const item of items) {
        try {
          const p = await toPost(item)
          if (p) out.push(p)
        } catch (err) {
          failures++
          lastError = err
          console.warn(`[linkedin] post ignorado em ${handle}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
      if (items.length > 0 && failures === items.length) throw lastError
      return out
    },

    async fetchPost(url) {
      const items = await run(token, POSTS_ACTOR_ID, { targetUrls: [url], maxPosts: 1 })
      // O actor devolve posts do perfil: só vale o item cujo id é o do link pedido.
      const wanted = new Set(url.match(/\d{6,}/g) ?? [])
      if (wanted.size === 0) return null
      for (const item of items) {
        const o = item as { shareUrn?: unknown; entityId?: unknown; id?: unknown } | null
        const rawIds = [o?.shareUrn, o?.entityId, o?.id].flatMap((v) => (typeof v === 'string' ? (v.match(/\d{6,}/g) ?? []) : []))
        let post: Post | null
        try {
          post = await toPost(item)
        } catch {
          continue
        }
        if (post && (wanted.has(post.externalId) || rawIds.some((d) => wanted.has(d)))) return post
      }
      return null
    },
  }
}

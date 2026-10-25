import type { Post, PostFormat } from '../platform.js'
import type { IgMedia, InstagramOfficial } from './instagram.js'

/**
 * F — a conta própria conectada lida como fonte de posts (o oficial é a fonte;
 * o Apify só enriquece). Sem `fetchProfile`: o perfil junta oficial e Apify no
 * `refreshProfile` dos jobs.
 */
export type InstagramOfficialSource = {
  fetchPosts(opts: { limit: number; newerThan?: Date }): Promise<Post[]>
  /** Mídia pelo id do Instagram (`platform_data.ig_media_id`); story/anúncio → null. */
  fetchPost(mediaId: string): Promise<Post | null>
}

const SKIPPED_PRODUCTS = new Set(['STORY', 'AD'])

function formatOf(m: IgMedia): PostFormat | null {
  if (m.mediaType === 'CAROUSEL_ALBUM') return 'carousel'
  if (m.mediaType === 'IMAGE') return 'image'
  if (m.mediaType === 'VIDEO') return 'reel' // todo vídeo de feed virou reel no Instagram
  return null
}

/**
 * `IgMedia` → `Post` de sempre, com `externalId = shortcode` (o mesmo id do
 * Apify: trocar de fonte não duplica post). Views e shares vêm dos insights;
 * `media_url` some em vídeo com áudio licenciado (aí `videoUrl` nulo).
 */
export function igMediaToPost(m: IgMedia, ownerHandle: string): Post | null {
  if (m.mediaProductType && SKIPPED_PRODUCTS.has(m.mediaProductType)) return null
  const format = formatOf(m)
  if (!format || !m.shortcode) return null
  const children = m.children ?? []
  const slideUrls =
    format === 'image'
      ? m.mediaUrl
        ? [m.mediaUrl]
        : []
      : format === 'carousel'
        ? children.filter((c) => c.mediaType === 'IMAGE' && c.mediaUrl).map((c) => c.mediaUrl!)
        : []
  return {
    externalId: m.shortcode,
    ownerHandle: (m.username ?? ownerHandle).toLowerCase(),
    format,
    url: m.permalink,
    thumbnailUrl: format === 'reel' ? m.thumbnailUrl : (m.mediaUrl ?? m.thumbnailUrl),
    caption: m.caption,
    postedAt: m.timestamp,
    durationSeconds: null,
    isPinned: false,
    views: null,
    likes: m.likeCount ?? null,
    comments: m.commentsCount,
    shares: null,
    platformData: { source: 'official', ig_media_id: m.id },
    media: { videoUrl: format === 'reel' ? m.mediaUrl : null, slideUrls },
    raw: m,
  }
}

export function createInstagramOfficialSource(ig: InstagramOfficial, igUserId: string, handle = ''): InstagramOfficialSource {
  return {
    async fetchPosts(opts) {
      const items = await ig.listMedia(igUserId, { limit: opts.limit, ...(opts.newerThan ? { since: opts.newerThan } : {}) })
      return items.map((m) => igMediaToPost(m, handle)).filter((p): p is Post => p !== null)
    },
    async fetchPost(mediaId) {
      return igMediaToPost(await ig.getMedia(mediaId), handle)
    },
  }
}

export type Platform = 'instagram' | 'linkedin'
export type PostFormat = 'reel' | 'carousel' | 'image' | 'text' | 'document' | 'video'

export type Profile = {
  handle: string
  externalId: string
  displayName: string | null
  avatarUrl: string | null
  /** Nome do arquivo na URL da foto, sem extensão; null se não der para extrair. */
  avatarSourceId: string | null
  bio: string | null
  externalUrl: string | null
  isVerified: boolean
  isBusiness: boolean
  category: string | null
  followers: number | null
  following: number | null
  postCount: number | null
  isPrivate: boolean
  platformData: Record<string, unknown>
}

export type Post = {
  externalId: string
  ownerHandle: string
  format: PostFormat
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
  platformData: Record<string, unknown>
  media: { videoUrl: string | null; slideUrls: string[] } // transitório
  /** I — o item como a fonte devolveu, antes de normalizar; só vai para `job_item`. */
  raw?: unknown
}

export interface PlatformSource {
  platform: Platform
  /** null = inexistente ou privado */
  fetchProfile(handle: string): Promise<Profile | null>
  fetchPosts(handle: string, opts: { limit: number; newerThan?: Date }): Promise<Post[]>
  /** null = apagado, privado ou inválido */
  fetchPost(url: string): Promise<Post | null>
}

export type Platforms = Record<Platform, PlatformSource>

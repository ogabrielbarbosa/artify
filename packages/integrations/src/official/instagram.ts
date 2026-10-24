import { instagramError, networkError, OfficialApiError } from './errors.js'
import { parseInsights, parseUsage, type IgUsage } from './instagram-insights.js'

/**
 * Instagram API with Instagram Login (host graph.instagram.com, token de
 * usuário do Instagram, sem Página do Facebook). O token vai por
 * `access_token`, como na doc. Nunca chamado em teste: `opts.fetch` injetável.
 */
export const IG_GRAPH_VERSION = 'v24.0'
export const INSTAGRAM_SCOPES = [
  'instagram_business_basic',
  'instagram_business_content_publish',
  'instagram_business_manage_insights',
  'instagram_business_manage_comments',
] as const
export const INSTAGRAM_PUBLISH_SCOPE = 'instagram_business_content_publish'

const GRAPH = 'https://graph.instagram.com'
const MEDIA_FIELDS =
  'id,shortcode,permalink,timestamp,caption,media_type,media_product_type,thumbnail_url,media_url,comments_count' +
  // F — curtidas, dono e os filhos do carrossel (a conta conectada como fonte de posts).
  ',like_count,username,children{id,media_type,media_url,thumbnail_url}'
/** F — teto por página do `/media` (a Graph aceita até 50). */
const MEDIA_PAGE_MAX = 50

export type InstagramOAuth = {
  /** https://www.instagram.com/oauth/authorize?client_id&redirect_uri&response_type=code&scope&state&enable_fb_login=false */
  authorizeUrl(state: string): string
  /** POST https://api.instagram.com/oauth/access_token (tira o "#_" do code). */
  exchangeCode(code: string): Promise<{ shortLivedToken: string; appScopedUserId: string; permissions: string[] }>
  /** GET graph.instagram.com/access_token?grant_type=ig_exchange_token → 60 dias. */
  exchangeLongLived(shortLivedToken: string): Promise<{ accessToken: string; expiresIn: number }>
  /** GET graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token (token com 24 h+ e válido). */
  refresh(longLivedToken: string): Promise<{ accessToken: string; expiresIn: number }>
}

export type IgIdentity = {
  userId: string
  username: string
  name: string | null
  accountType: 'BUSINESS' | 'MEDIA_CREATOR' | 'PERSONAL' | string
  profilePictureUrl: string | null
}
export type IgContainerStatus = 'IN_PROGRESS' | 'FINISHED' | 'ERROR' | 'EXPIRED' | 'PUBLISHED'
export type IgContainerInput =
  | { kind: 'reel'; videoUrl: string; caption: string; coverUrl?: string; shareToFeed?: boolean }
  | { kind: 'carousel_image'; imageUrl: string }
  | { kind: 'carousel'; children: string[]; caption: string }
export type IgMedia = {
  id: string
  shortcode: string
  permalink: string
  timestamp: Date
  caption: string | null
  mediaType: string
  mediaProductType: string | null
  thumbnailUrl: string | null
  mediaUrl: string | null
  /** E — `comments_count` (incremental da leitura de comentários); ausente = `null`. */
  commentsCount: number | null
  // F — a conta conectada como fonte de posts (opcionais: fakes antigos não precisam).
  /** `like_count`; omitido quando o dono oculta as curtidas. */
  likeCount?: number | null
  /** `username` do dono. */
  username?: string | null
  /** Filhos do carrossel. */
  children?: IgMediaChild[]
}
export type IgMediaChild = { id: string; mediaType: string; mediaUrl: string | null; thumbnailUrl: string | null }

/** E — comentário (respostas achatadas com `parentId`). `fromId`/`username` só filtram e geram o hash; nunca gravados. */
export type IgComment = {
  id: string
  text: string
  timestamp: Date
  likeCount: number
  hidden: boolean
  fromId: string | null
  username: string | null
  parentId: string | null
}
/** Teto de comentários lidos por mídia. */
export const IG_COMMENTS_MAX_PER_MEDIA = 500
const COMMENT_FIELDS = 'id,text,timestamp,like_count,hidden,from{id,username},username'

export type InstagramOfficial = {
  me(): Promise<IgIdentity>
  createContainer(igUserId: string, input: IgContainerInput): Promise<{ containerId: string }>
  getContainer(containerId: string): Promise<{ status: IgContainerStatus; detail: string | null }>
  publishContainer(igUserId: string, containerId: string): Promise<{ mediaId: string }>
  getMedia(mediaId: string): Promise<IgMedia>
  listRecentMedia(igUserId: string, limit: number): Promise<IgMedia[]>
  getPublishingLimit(igUserId: string): Promise<{ used: number; total: number }>
  /** E — comentários da mídia (segue a paginação; teto `IG_COMMENTS_MAX_PER_MEDIA`). */
  listComments(mediaId: string): Promise<IgComment[]>
  /** F — mídias da conta, mais recentes primeiro, paginando pelo `after` até `limit` ou o primeiro item mais antigo que `since` (que fica de fora). */
  listMedia(igUserId: string, opts: { limit: number; since?: Date }): Promise<IgMedia[]>
  /** Chamada crua autenticada para C2 (insights) e E (comentários); mesmo mapa de erro. */
  request<T>(method: 'GET' | 'POST' | 'DELETE', path: string, params?: Record<string, string | number | boolean>): Promise<T>
  // C2 — insights
  /** Contadores do perfil (`/me`): seguidores, seguindo e posts. */
  getProfileStats(): Promise<IgProfileStats>
  /** `/{mediaId}/insights?metric=…` → `{ métrica: valor }` (ausente → `null`). */
  getMediaInsights(mediaId: string, metrics: readonly string[]): Promise<Record<string, number | null>>
  /** Uso da cota da última resposta (sucesso ou erro); sem header → nulos. */
  usage(): IgUsage
}

export type IgProfileStats = {
  userId: string
  username: string
  name: string | null
  followers: number | null
  follows: number | null
  mediaCount: number | null
}

type Fetch = typeof fetch

async function call(f: Fetch, url: URL, init: RequestInit, onHeaders?: (h: Headers) => void): Promise<unknown> {
  let res: Response
  try {
    res = await f(url, init)
  } catch (err) {
    throw networkError('instagram', err)
  }
  // C2: o uso da cota vem nos headers, também nas respostas de erro.
  onHeaders?.(res.headers)
  const text = await res.text().catch(() => '')
  let body: unknown = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = null
  }
  if (!res.ok || (body && typeof body === 'object' && 'error' in body && (body as { error: unknown }).error)) {
    throw instagramError(res.ok ? 400 : res.status, body)
  }
  return body
}

const str = (v: unknown): string | null => (v === undefined || v === null || v === '' ? null : String(v))

export function createInstagramOAuth(o: {
  appId: string
  appSecret: string
  redirectUri: string
  fetch?: Fetch
}): InstagramOAuth {
  const f = o.fetch ?? fetch
  const tokenOf = (b: unknown) => {
    const r = b as { access_token?: unknown; expires_in?: unknown }
    if (typeof r?.access_token !== 'string') throw new OfficialApiError({ platform: 'instagram', status: 200, kind: 'invalid', code: 'no_token' })
    return { accessToken: r.access_token, expiresIn: Number(r.expires_in ?? 0) }
  }
  return {
    authorizeUrl(state) {
      const u = new URL('https://www.instagram.com/oauth/authorize')
      u.searchParams.set('client_id', o.appId)
      u.searchParams.set('redirect_uri', o.redirectUri)
      u.searchParams.set('response_type', 'code')
      u.searchParams.set('scope', INSTAGRAM_SCOPES.join(','))
      u.searchParams.set('state', state)
      u.searchParams.set('enable_fb_login', 'false')
      return u.href
    },
    async exchangeCode(code) {
      const body = new URLSearchParams({
        client_id: o.appId,
        client_secret: o.appSecret,
        grant_type: 'authorization_code',
        redirect_uri: o.redirectUri,
        code: code.replace(/#_$/, ''),
      })
      const raw = (await call(f, new URL('https://api.instagram.com/oauth/access_token'), {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
      })) as Record<string, unknown>
      const d = (Array.isArray(raw?.data) ? raw.data[0] : raw) as Record<string, unknown> | undefined
      if (!d || typeof d.access_token !== 'string') {
        throw new OfficialApiError({ platform: 'instagram', status: 200, kind: 'invalid', code: 'no_token' })
      }
      const perms = d.permissions
      const permissions = Array.isArray(perms)
        ? perms.map(String)
        : typeof perms === 'string'
          ? perms.split(',').map((s) => s.trim()).filter(Boolean)
          : []
      return { shortLivedToken: d.access_token, appScopedUserId: String(d.user_id), permissions }
    },
    async exchangeLongLived(shortLivedToken) {
      const u = new URL(`${GRAPH}/access_token`)
      u.searchParams.set('grant_type', 'ig_exchange_token')
      u.searchParams.set('client_secret', o.appSecret)
      u.searchParams.set('access_token', shortLivedToken)
      return tokenOf(await call(f, u, { method: 'GET' }))
    },
    async refresh(longLivedToken) {
      const u = new URL(`${GRAPH}/refresh_access_token`)
      u.searchParams.set('grant_type', 'ig_refresh_token')
      u.searchParams.set('access_token', longLivedToken)
      return tokenOf(await call(f, u, { method: 'GET' }))
    },
  }
}

function toMedia(m: Record<string, unknown>): IgMedia {
  return {
    id: String(m.id),
    shortcode: String(m.shortcode ?? ''),
    permalink: String(m.permalink ?? ''),
    timestamp: new Date(String(m.timestamp).replace(/\+0000$/, 'Z')),
    caption: str(m.caption),
    mediaType: String(m.media_type ?? ''),
    mediaProductType: str(m.media_product_type),
    thumbnailUrl: str(m.thumbnail_url),
    mediaUrl: str(m.media_url),
    commentsCount: m.comments_count === undefined || m.comments_count === null ? null : Number(m.comments_count),
    likeCount: m.like_count === undefined || m.like_count === null ? null : Number(m.like_count),
    username: str(m.username),
    children: (((m.children as { data?: Record<string, unknown>[] } | undefined)?.data ?? []) as Record<string, unknown>[]).map((c) => ({
      id: String(c.id),
      mediaType: String(c.media_type ?? ''),
      mediaUrl: str(c.media_url),
      thumbnailUrl: str(c.thumbnail_url),
    })),
  }
}

const igDate = (v: unknown) => new Date(String(v).replace(/\+0000$/, 'Z'))

function toComment(c: Record<string, unknown>, parentId: string | null): IgComment {
  const from = (c.from ?? null) as { id?: unknown; username?: unknown } | null
  return {
    id: String(c.id),
    text: String(c.text ?? ''),
    timestamp: igDate(c.timestamp),
    likeCount: Number(c.like_count ?? 0),
    hidden: c.hidden === true,
    fromId: str(from?.id),
    username: str(from?.username) ?? str(c.username),
    parentId,
  }
}

export function createInstagramOfficial(token: string, opts: { fetch?: Fetch; baseUrl?: string } = {}): InstagramOfficial {
  const f = opts.fetch ?? fetch
  const base = (opts.baseUrl ?? `${GRAPH}/${IG_GRAPH_VERSION}`).replace(/\/+$/, '')
  // C2: uso da cota da última resposta.
  let lastUsage: IgUsage = { appPct: null, bucPct: null }
  const onHeaders = (h: Headers) => {
    lastUsage = parseUsage(h) ?? { appPct: null, bucPct: null }
  }

  async function request<T>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    params: Record<string, string | number | boolean> = {},
  ): Promise<T> {
    const u = new URL(`${base}${path.startsWith('/') ? path : `/${path}`}`)
    const entries = Object.entries(params).map(([k, v]) => [k, String(v)] as [string, string])
    if (method === 'POST') {
      const body = new URLSearchParams([...entries, ['access_token', token]])
      return (await call(
        f,
        u,
        {
          method,
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body,
        },
        onHeaders,
      )) as T
    }
    for (const [k, v] of entries) u.searchParams.set(k, v)
    u.searchParams.set('access_token', token)
    return (await call(f, u, { method }, onHeaders)) as T
  }

  return {
    request,
    async me() {
      const m = await request<Record<string, unknown>>('GET', '/me', {
        fields: 'user_id,username,name,account_type,profile_picture_url',
      })
      return {
        userId: String(m.user_id ?? m.id),
        username: String(m.username ?? ''),
        name: str(m.name),
        accountType: String(m.account_type ?? ''),
        profilePictureUrl: str(m.profile_picture_url),
      }
    },
    async createContainer(igUserId, input) {
      let params: Record<string, string>
      if (input.kind === 'reel') {
        params = {
          media_type: 'REELS',
          video_url: input.videoUrl,
          caption: input.caption,
          share_to_feed: String(input.shareToFeed ?? true),
          ...(input.coverUrl ? { cover_url: input.coverUrl } : {}),
        }
      } else if (input.kind === 'carousel_image') {
        params = { is_carousel_item: 'true', image_url: input.imageUrl }
      } else {
        params = { media_type: 'CAROUSEL', children: input.children.join(','), caption: input.caption }
      }
      const r = await request<{ id: string }>('POST', `/${igUserId}/media`, params)
      return { containerId: String(r.id) }
    },
    async getContainer(containerId) {
      const r = await request<{ status_code?: string; status?: string }>('GET', `/${containerId}`, {
        fields: 'status_code,status',
      })
      return { status: String(r.status_code) as IgContainerStatus, detail: str(r.status) }
    },
    async publishContainer(igUserId, containerId) {
      const r = await request<{ id: string }>('POST', `/${igUserId}/media_publish`, { creation_id: containerId })
      return { mediaId: String(r.id) }
    },
    async getMedia(mediaId) {
      return toMedia(await request<Record<string, unknown>>('GET', `/${mediaId}`, { fields: MEDIA_FIELDS }))
    },
    async listRecentMedia(igUserId, limit) {
      const r = await request<{ data?: Record<string, unknown>[] }>('GET', `/${igUserId}/media`, {
        fields: MEDIA_FIELDS,
        limit,
      })
      return (r.data ?? []).map(toMedia)
    },
    async listMedia(igUserId, opts) {
      const out: IgMedia[] = []
      let after: string | null = null
      while (out.length < opts.limit) {
        const r: { data?: Record<string, unknown>[]; paging?: { cursors?: { after?: string }; next?: string } } = await request(
          'GET',
          `/${igUserId}/media`,
          { fields: MEDIA_FIELDS, limit: Math.min(opts.limit, MEDIA_PAGE_MAX), ...(after ? { after } : {}) },
        )
        for (const raw of r.data ?? []) {
          const m = toMedia(raw)
          if (opts.since && m.timestamp < opts.since) return out
          out.push(m)
          if (out.length >= opts.limit) return out
        }
        after = r.paging?.next ? (r.paging.cursors?.after ?? null) : null
        if (!after) break
      }
      return out
    },
    async getPublishingLimit(igUserId) {
      const r = await request<{ data?: { quota_usage?: number; config?: { quota_total?: number } }[] }>(
        'GET',
        `/${igUserId}/content_publishing_limit`,
        { fields: 'quota_usage,config' },
      )
      const d = r.data?.[0]
      return { used: Number(d?.quota_usage ?? 0), total: Number(d?.config?.quota_total ?? 0) }
    },

    // C2 — insights (acrescentar aqui, em cima do `request`)
    async getProfileStats() {
      const m = await request<Record<string, unknown>>('GET', '/me', {
        fields: 'user_id,username,name,followers_count,follows_count,media_count',
      })
      const n = (v: unknown) => (typeof v === 'number' ? v : null)
      return {
        userId: String(m.user_id ?? m.id),
        username: String(m.username ?? ''),
        name: str(m.name),
        followers: n(m.followers_count),
        follows: n(m.follows_count),
        mediaCount: n(m.media_count),
      }
    },
    async getMediaInsights(mediaId, metrics) {
      const body = await request<unknown>('GET', `/${mediaId}/insights`, { metric: metrics.join(',') })
      return parseInsights(body, metrics)
    },
    usage() {
      return { ...lastUsage }
    },

    // E — comentários (acrescentar aqui, em cima do `request`)
    async listComments(mediaId) {
      type Page = { data?: Record<string, unknown>[]; paging?: { next?: string } }
      const out: IgComment[] = []
      let page = await request<Page>('GET', `/${mediaId}/comments`, {
        fields: `${COMMENT_FIELDS},replies{${COMMENT_FIELDS}}`,
        limit: 50,
      })
      for (;;) {
        for (const c of page.data ?? []) {
          const parent = toComment(c, null)
          out.push(parent)
          const replies = (c.replies as { data?: Record<string, unknown>[] } | undefined)?.data ?? []
          for (const r of replies) out.push(toComment(r, parent.id))
        }
        const next = page.paging?.next
        if (out.length >= IG_COMMENTS_MAX_PER_MEDIA || !next) break
        // `next` é absoluta e já leva o token: mesmo mapa de erro do `request`.
        page = (await call(f, new URL(next), { method: 'GET' }, onHeaders)) as Page
      }
      return out.slice(0, IG_COMMENTS_MAX_PER_MEDIA)
    },
  }
}

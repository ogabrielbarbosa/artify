import { linkedinError, networkError, OfficialApiError } from './errors.js'

/**
 * LinkedIn: OAuth 2.0 (authorization code) com OpenID Connect + `w_member_social`,
 * publicando pela Posts API versionada (`/rest/posts`). Se a `/rest/*` recusar o
 * app self-serve, `opts.api: 'ugc'` usa `/v2/ugcPosts` + `/v2/assets` (sem documento).
 * Token por `Authorization: Bearer`. Nunca chamado em teste.
 */
export const LINKEDIN_API_VERSION = '202610' // header LinkedIn-Version; revisar a cada 6 meses
export const LINKEDIN_SCOPES = ['openid', 'profile', 'email', 'w_member_social'] as const

export type LinkedInOAuth = {
  authorizeUrl(state: string): string
  exchangeCode(code: string): Promise<{
    accessToken: string
    expiresIn: number
    scopes: string[]
    refreshToken: string | null
    refreshTokenExpiresIn: number | null
  }>
  refresh(refreshToken: string): Promise<{
    accessToken: string
    expiresIn: number
    refreshToken: string | null
    refreshTokenExpiresIn: number | null
  }>
}

export type LiIdentity = { sub: string; personUrn: string; name: string | null; email: string | null; pictureUrl: string | null }
export type UploadSource = {
  bytes: number
  mime: string
  open(range?: { start: number; end: number }): Promise<ReadableStream<Uint8Array>>
}
export type LiAssetStatus = 'WAITING_UPLOAD' | 'PROCESSING' | 'AVAILABLE' | 'PROCESSING_FAILED'
export type LiPostInput = {
  authorUrn: string
  commentary: string
  content?: { media: { id: string; title?: string } } | { multiImage: { images: { id: string; altText?: string }[] } }
}

export type LinkedInOfficial = {
  me(): Promise<LiIdentity>
  uploadImage(ownerUrn: string, file: UploadSource): Promise<{ urn: string }>
  uploadVideo(ownerUrn: string, file: UploadSource): Promise<{ urn: string }>
  uploadDocument(ownerUrn: string, file: UploadSource): Promise<{ urn: string }>
  getAssetStatus(urn: string): Promise<LiAssetStatus>
  createPost(input: LiPostInput): Promise<{ postUrn: string }>
  request<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T>
}

type Fetch = typeof fetch

/** Escapa o "little text" do `commentary` (`#` fica, para virar hashtag). */
export function escapeLittleText(text: string): string {
  return text.replace(/[\\|{}@[\]()<>*_~]/g, (c) => `\\${c}`)
}

async function send(f: Fetch, url: string, init: RequestInit): Promise<Response> {
  let res: Response
  try {
    res = await f(url, init)
  } catch (err) {
    throw networkError('linkedin', err)
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    let body: unknown = null
    try {
      body = text ? JSON.parse(text) : null
    } catch {
      body = null
    }
    throw linkedinError(res.status, body)
  }
  return res
}

async function jsonOf<T>(res: Response): Promise<T> {
  const text = await res.text().catch(() => '')
  return (text ? JSON.parse(text) : null) as T
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export function createLinkedInOAuth(o: {
  clientId: string
  clientSecret: string
  redirectUri: string
  fetch?: Fetch
}): LinkedInOAuth {
  const f = o.fetch ?? fetch
  async function token(params: Record<string, string>) {
    const res = await send(f, 'https://www.linkedin.com/oauth/v2/accessToken', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...params, client_id: o.clientId, client_secret: o.clientSecret }),
    })
    const b = await jsonOf<Record<string, unknown>>(res)
    if (typeof b?.access_token !== 'string') {
      throw new OfficialApiError({ platform: 'linkedin', status: 200, kind: 'invalid', code: 'no_token' })
    }
    return {
      accessToken: b.access_token,
      expiresIn: Number(b.expires_in ?? 0),
      scopes: String(b.scope ?? '')
        .split(/[,\s]+/)
        .filter(Boolean),
      refreshToken: typeof b.refresh_token === 'string' ? b.refresh_token : null,
      refreshTokenExpiresIn: b.refresh_token_expires_in == null ? null : Number(b.refresh_token_expires_in),
    }
  }
  return {
    authorizeUrl(state) {
      const u = new URL('https://www.linkedin.com/oauth/v2/authorization')
      u.searchParams.set('response_type', 'code')
      u.searchParams.set('client_id', o.clientId)
      u.searchParams.set('redirect_uri', o.redirectUri)
      u.searchParams.set('state', state)
      u.searchParams.set('scope', LINKEDIN_SCOPES.join(' '))
      return u.href
    },
    exchangeCode: (code) => token({ grant_type: 'authorization_code', code, redirect_uri: o.redirectUri }),
    async refresh(refreshToken) {
      const { scopes: _s, ...rest } = await token({ grant_type: 'refresh_token', refresh_token: refreshToken })
      return rest
    },
  }
}

export function createLinkedInOfficial(
  token: string,
  opts: { fetch?: Fetch; baseUrl?: string; api?: 'rest' | 'ugc' } = {},
): LinkedInOfficial {
  const f = opts.fetch ?? fetch
  const base = (opts.baseUrl ?? 'https://api.linkedin.com').replace(/\/+$/, '')
  const api = opts.api ?? 'rest'
  const auth = { authorization: `Bearer ${token}` }
  const restHeaders = {
    ...auth,
    'LinkedIn-Version': LINKEDIN_API_VERSION,
    'X-Restli-Protocol-Version': '2.0.0',
    'content-type': 'application/json',
  }
  const headersFor = (path: string) =>
    path.startsWith('/rest/') ? restHeaders : { ...auth, 'X-Restli-Protocol-Version': '2.0.0', 'content-type': 'application/json' }

  async function raw(method: string, path: string, body?: unknown): Promise<Response> {
    return send(f, `${base}${path}`, {
      method,
      headers: headersFor(path),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  }

  async function request<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
    return jsonOf<T>(await raw(method, path, body))
  }

  async function put(url: string, bytes: Uint8Array<ArrayBuffer>, mime: string): Promise<Response> {
    return send(f, url, { method: 'PUT', headers: { ...auth, 'content-type': mime }, body: bytes })
  }

  async function initSimple(kind: 'images' | 'documents', owner: string, file: UploadSource): Promise<{ urn: string }> {
    const r = await request<{ value: { uploadUrl: string; image?: string; document?: string } }>(
      'POST',
      `/rest/${kind}?action=initializeUpload`,
      { initializeUploadRequest: { owner } },
    )
    await put(r.value.uploadUrl, await readAll(await file.open()), file.mime)
    return { urn: String(kind === 'images' ? r.value.image : r.value.document) }
  }

  async function ugcRegister(recipe: 'feedshare-image' | 'feedshare-video', owner: string, file: UploadSource) {
    const r = await request<{
      value: {
        uploadMechanism: Record<string, { uploadUrl: string }>
        asset: string
      }
    }>('POST', '/v2/assets?action=registerUpload', {
      registerUploadRequest: {
        recipes: [`urn:li:digitalmediaRecipe:${recipe}`],
        owner,
        serviceRelationships: [{ relationshipType: 'OWNER', identifier: 'urn:li:userGeneratedContent' }],
      },
    })
    const mech = r.value.uploadMechanism['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest']!
    await put(mech.uploadUrl, await readAll(await file.open()), file.mime)
    return { urn: r.value.asset }
  }

  const assetPath = (urn: string) => {
    const type = urn.split(':')[2]
    const coll = type === 'image' ? 'images' : type === 'video' ? 'videos' : 'documents'
    return `/rest/${coll}/${encodeURIComponent(urn)}`
  }

  return {
    request,
    async me() {
      const u = await request<Record<string, unknown>>('GET', '/v2/userinfo')
      const sub = String(u.sub)
      return {
        sub,
        personUrn: `urn:li:person:${sub}`,
        name: typeof u.name === 'string' ? u.name : null,
        email: typeof u.email === 'string' ? u.email : null,
        pictureUrl: typeof u.picture === 'string' ? u.picture : null,
      }
    },
    uploadImage: (owner, file) => (api === 'ugc' ? ugcRegister('feedshare-image', owner, file) : initSimple('images', owner, file)),
    async uploadDocument(owner, file) {
      if (api === 'ugc') {
        throw new OfficialApiError({ platform: 'linkedin', status: 0, kind: 'invalid', code: 'document_unavailable' })
      }
      return initSimple('documents', owner, file)
    },
    async uploadVideo(owner, file) {
      if (api === 'ugc') return ugcRegister('feedshare-video', owner, file)
      const r = await request<{
        value: { video: string; uploadToken?: string; uploadInstructions: { uploadUrl: string; firstByte: number; lastByte: number }[] }
      }>('POST', '/rest/videos?action=initializeUpload', {
        initializeUploadRequest: { owner, fileSizeBytes: file.bytes, uploadCaptions: false, uploadThumbnail: false },
      })
      const etags: string[] = []
      for (const part of r.value.uploadInstructions) {
        const bytes = await readAll(await file.open({ start: part.firstByte, end: part.lastByte }))
        const res = await put(part.uploadUrl, bytes, 'application/octet-stream')
        etags.push(res.headers.get('etag') ?? '')
      }
      await raw('POST', '/rest/videos?action=finalizeUpload', {
        finalizeUploadRequest: { video: r.value.video, uploadToken: r.value.uploadToken ?? '', uploadedPartIds: etags },
      })
      return { urn: r.value.video }
    },
    async getAssetStatus(urn) {
      if (api === 'ugc') {
        const id = urn.split(':').pop()
        const r = await request<{ recipes?: { status?: string }[] }>('GET', `/v2/assets/${id}`)
        const s = r.recipes?.[0]?.status
        return s === 'AVAILABLE' ? 'AVAILABLE' : s === 'PROCESSING' ? 'PROCESSING' : s === 'WAITING_UPLOAD' ? 'WAITING_UPLOAD' : s ? 'PROCESSING_FAILED' : 'PROCESSING'
      }
      const r = await request<{ status?: string }>('GET', assetPath(urn))
      return String(r.status) as LiAssetStatus
    },
    async createPost(input) {
      if (api === 'ugc') {
        const media =
          input.content && 'media' in input.content
            ? [input.content.media.id]
            : input.content && 'multiImage' in input.content
              ? input.content.multiImage.images.map((i) => i.id)
              : []
        const category = media.length === 0 ? 'NONE' : media[0]!.includes('video') ? 'VIDEO' : 'IMAGE'
        const res = await raw('POST', '/v2/ugcPosts', {
          author: input.authorUrn,
          lifecycleState: 'PUBLISHED',
          specificContent: {
            'com.linkedin.ugc.ShareContent': {
              shareCommentary: { text: input.commentary },
              shareMediaCategory: category,
              ...(media.length ? { media: media.map((m) => ({ status: 'READY', media: m })) } : {}),
            },
          },
          visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' },
        })
        return { postUrn: String(res.headers.get('x-restli-id') ?? '') }
      }
      const res = await raw('POST', '/rest/posts', {
        author: input.authorUrn,
        commentary: escapeLittleText(input.commentary),
        visibility: 'PUBLIC',
        distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
        ...(input.content ? { content: input.content } : {}),
        lifecycleState: 'PUBLISHED',
        isReshareDisabledByAuthor: false,
      })
      return { postUrn: String(res.headers.get('x-restli-id') ?? '') }
    },

    // E — comentários do LinkedIn, se um dia houver (acrescentar aqui, em cima do `request`)
  }
}

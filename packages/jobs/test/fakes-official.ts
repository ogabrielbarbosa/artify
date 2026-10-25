import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseInsights } from '@repo/integrations'
import type {
  IgMedia,
  InstagramOAuth,
  InstagramOfficial,
  LinkedInOAuth,
  LinkedInOfficial,
} from '@repo/integrations'
import type { ConnectionDeps } from '../src/connections/complete.js'
import { configureConnectionKeys } from '../src/connections/crypto.js'
import { testSql } from './fakes.js'

export const official = (name: string): any =>
  JSON.parse(readFileSync(new URL(`../../integrations/fixtures/official/${name}.json`, import.meta.url), 'utf8'))

/** Chave de teste fixa por processo. */
export const TEST_KEY = randomBytes(32).toString('base64')
export const useTestKeys = () => configureConnectionKeys({ current: TEST_KEY })

export type Call = { method: string; args: unknown[] }

/** Embrulha um objeto de métodos async gravando cada chamada. */
function recorded<T extends object>(impl: T): T & { calls: Call[] } {
  const calls: Call[] = []
  const out: Record<string, unknown> = { calls }
  for (const [k, v] of Object.entries(impl)) {
    out[k] = (...args: unknown[]) => {
      calls.push({ method: k, args })
      return (v as (...a: unknown[]) => unknown)(...args)
    }
  }
  return out as T & { calls: Call[] }
}

export const callsTo = (f: { calls: Call[] }, method: string) => f.calls.filter((c) => c.method === method)

export const IG_TOKEN = 'IGQ-fixture-token'
export const LI_TOKEN = 'AQV-li-fixture-token'

const igMedia = (m: any): IgMedia => ({
  id: m.id,
  shortcode: m.shortcode,
  permalink: m.permalink,
  timestamp: new Date(String(m.timestamp).replace(/\+0000$/, 'Z')),
  caption: m.caption ?? null,
  mediaType: m.media_type,
  mediaProductType: m.media_product_type ?? null,
  thumbnailUrl: m.thumbnail_url ?? null,
  mediaUrl: m.media_url ?? null,
  commentsCount: m.comments_count ?? null,
  likeCount: m.like_count ?? null,
  username: m.username ?? null,
  children: (m.children?.data ?? []).map((c: any) => ({
    id: c.id,
    mediaType: c.media_type,
    mediaUrl: c.media_url ?? null,
    thumbnailUrl: c.thumbnail_url ?? null,
  })),
})
export const fixtureIgMediaNamed = (name: string) => igMedia(official(name))
export const fixtureIgMedia = () => igMedia(official('ig-media'))

export function fakeInstagramOAuth(over: Partial<InstagramOAuth> = {}) {
  return recorded<InstagramOAuth>({
    authorizeUrl: (state) => `https://www.instagram.com/oauth/authorize?state=${state}`,
    exchangeCode: async () => ({
      shortLivedToken: 'IGQ-short-fixture-token',
      appScopedUserId: '9001001001',
      permissions: official('ig-oauth-token').data[0].permissions.split(','),
    }),
    exchangeLongLived: async () => ({ accessToken: IG_TOKEN, expiresIn: 5183944 }),
    refresh: async () => ({ accessToken: 'IGQ-refreshed-token', expiresIn: 5183944 }),
    ...over,
  })
}

let containerSeq = 0
export function fakeInstagramOfficial(over: Partial<InstagramOfficial> = {}) {
  const me = official('ig-me')
  return recorded<InstagramOfficial>({
    me: async () => ({
      userId: me.user_id,
      username: me.username,
      name: me.name,
      accountType: me.account_type,
      profilePictureUrl: me.profile_picture_url,
    }),
    createContainer: async () => ({ containerId: `cont-${++containerSeq}` }),
    getContainer: async () => ({ status: 'FINISHED', detail: null }),
    publishContainer: async () => ({ mediaId: official('ig-media-publish').id }),
    getMedia: async () => fixtureIgMedia(),
    listRecentMedia: async () => official('ig-media-list').data.map(igMedia),
    // F — a conta conectada como fonte de posts
    listMedia: async () => official('ig-media-page-1').data.map(igMedia),
    getPublishingLimit: async () => ({ used: 3, total: 100 }),
    listComments: async () => [],
    request: async () => ({}) as never,
    // C2 — insights
    getProfileStats: async () => {
      const st = official('ig-profile-stats')
      return {
        userId: st.user_id,
        username: st.username,
        name: st.name,
        followers: st.followers_count,
        follows: st.follows_count,
        mediaCount: st.media_count,
      }
    },
    getMediaInsights: async (_id: string, metrics: readonly string[]) =>
      parseInsights(official(metrics.includes('ig_reels_avg_watch_time') ? 'ig-insights-reel' : 'ig-insights-feed'), metrics),
    usage: () => ({ appPct: null, bucPct: null }),
    ...over,
  })
}

export function fakeLinkedInOAuth(over: Partial<LinkedInOAuth> = {}) {
  return recorded<LinkedInOAuth>({
    authorizeUrl: (state) => `https://www.linkedin.com/oauth/v2/authorization?state=${state}`,
    exchangeCode: async () => ({
      accessToken: LI_TOKEN,
      expiresIn: 5183999,
      scopes: ['email', 'openid', 'profile', 'w_member_social'],
      refreshToken: null,
      refreshTokenExpiresIn: null,
    }),
    refresh: async () => ({
      accessToken: 'AQV-refreshed',
      expiresIn: 5183999,
      refreshToken: 'rt-new',
      refreshTokenExpiresIn: 31536000,
    }),
    ...over,
  })
}

let assetSeq = 0
export function fakeLinkedInOfficial(over: Partial<LinkedInOfficial> = {}) {
  const u = official('li-userinfo')
  return recorded<LinkedInOfficial>({
    me: async () => ({ sub: u.sub, personUrn: `urn:li:person:${u.sub}`, name: u.name, email: u.email, pictureUrl: u.picture }),
    uploadImage: async () => ({ urn: `urn:li:image:img-${++assetSeq}` }),
    uploadVideo: async () => ({ urn: `urn:li:video:vid-${++assetSeq}` }),
    uploadDocument: async () => ({ urn: `urn:li:document:doc-${++assetSeq}` }),
    getAssetStatus: async () => 'AVAILABLE',
    createPost: async () => ({ postUrn: 'urn:li:share:7001' }),
    request: async () => ({}) as never,
    ...over,
  })
}

/**
 * `ConnectionDeps` com fakes. `ig`/`li` são os clientes devolvidos por
 * `client(token)`; `tokens` grava com qual token cada cliente foi criado.
 */
export function fakeConnections(o: {
  igOAuth?: ReturnType<typeof fakeInstagramOAuth>
  ig?: ReturnType<typeof fakeInstagramOfficial>
  liOAuth?: ReturnType<typeof fakeLinkedInOAuth>
  li?: ReturnType<typeof fakeLinkedInOfficial>
  now?: () => Date
} = {}) {
  const igOAuth = o.igOAuth ?? fakeInstagramOAuth()
  // Cada instância é uma conta do Instagram diferente (a mesma conta em duas companies vira `account_in_use`).
  const igUserId = `1784${Math.floor(Math.random() * 1e11)}`
  const ig =
    o.ig ??
    fakeInstagramOfficial({
      me: async () => ({ userId: igUserId, username: 'ogabarbosa', name: 'Gabriel Barbosa', accountType: 'MEDIA_CREATOR', profilePictureUrl: null }),
    })
  const liOAuth = o.liOAuth ?? fakeLinkedInOAuth()
  const liSub = `sub-${Math.floor(Math.random() * 1e11)}`
  const li =
    o.li ??
    fakeLinkedInOfficial({
      me: async () => ({ sub: liSub, personUrn: `urn:li:person:${liSub}`, name: 'Gabriel Barbosa', email: null, pictureUrl: 'https://media.licdn.com/dms/image/v2/FAKE/profile-displayphoto-shrink_100_100/0/1' }),
    })
  const tokens: string[] = []
  const deps: ConnectionDeps = {
    sql: testSql(),
    now: o.now ?? (() => new Date()),
    instagram: { oauth: igOAuth, client: (t) => (tokens.push(t), ig) },
    linkedin: { oauth: liOAuth, client: (t) => (tokens.push(t), li) },
  }
  return { deps, igOAuth, ig, liOAuth, li, tokens }
}

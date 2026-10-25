import { randomUUID } from 'node:crypto'
import type { InstagramOAuth, InstagramOfficial, LinkedInOAuth, LinkedInOfficial } from '@repo/integrations'
import type { ConnectionDeps } from '@repo/jobs'
import type { Sql } from '@repo/db'

export const IG_TOKEN = 'IGQ-api-fixture-token'
export const LI_TOKEN = 'AQV-api-fixture-token'

/** OAuth e clientes falsos (nada de Meta/LinkedIn em teste); `state.igUsername` muda o @ devolvido. */
export function fakeOAuthDeps(sql: Sql) {
  const state = { igUsername: 'ogabarbosa', igUserId: null as string | null, exchanges: 0, lastCode: '' as string }
  const igOAuth: InstagramOAuth = {
    authorizeUrl: (s) => `https://www.instagram.com/oauth/authorize?client_id=app&state=${encodeURIComponent(s)}`,
    exchangeCode: async (code) => {
      state.exchanges++
      state.lastCode = code
      return {
        shortLivedToken: 'IGQ-short',
        appScopedUserId: `asid-${state.igUsername}`,
        permissions: ['instagram_business_basic', 'instagram_business_content_publish'],
      }
    },
    exchangeLongLived: async () => ({ accessToken: IG_TOKEN, expiresIn: 5184000 }),
    refresh: async () => ({ accessToken: IG_TOKEN, expiresIn: 5184000 }),
  }
  const ig = {
    // Cada troca é uma conta nova, salvo `state.igUserId` (a mesma conta em duas companies vira `account_in_use`).
    me: async () => ({
      userId: state.igUserId ?? `ig-${Math.random().toString(36).slice(2)}`,
      username: state.igUsername,
      name: 'Gabriel',
      accountType: 'BUSINESS',
      profilePictureUrl: null,
    }),
  } as unknown as InstagramOfficial
  const liOAuth: LinkedInOAuth = {
    authorizeUrl: (s) => `https://www.linkedin.com/oauth/v2/authorization?state=${encodeURIComponent(s)}`,
    exchangeCode: async () => ({
      accessToken: LI_TOKEN,
      expiresIn: 5184000,
      scopes: ['openid', 'w_member_social'],
      refreshToken: null,
      refreshTokenExpiresIn: null,
    }),
    refresh: async () => ({ accessToken: LI_TOKEN, expiresIn: 1, refreshToken: null, refreshTokenExpiresIn: null }),
  }
  const li = {
    // Cada OAuth é uma conta diferente do LinkedIn (a mesma em duas companies vira `account_in_use`).
    me: async () => {
      const sub = `li-sub-${randomUUID()}`
      return { sub, personUrn: `urn:li:person:${sub}`, name: 'Gabriel', email: null, pictureUrl: null }
    },
  } as unknown as LinkedInOfficial
  const connections: ConnectionDeps = {
    sql,
    now: () => new Date(),
    instagram: { oauth: igOAuth, client: () => ig },
    linkedin: { oauth: liOAuth, client: () => li },
  }
  return { state, connections }
}

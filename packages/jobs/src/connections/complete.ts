import type { Platform, Sql } from '@repo/db'
import {
  INSTAGRAM_PUBLISH_SCOPE,
  OfficialApiError,
  type InstagramOAuth,
  type InstagramOfficial,
  type LinkedInOAuth,
  type LinkedInOfficial,
} from '@repo/integrations'
import { encryptToken } from './crypto.js'

export type ConnectionIdentity = {
  platform: Platform
  externalUserId: string
  appScopedUserId: string | null
  username: string | null
  displayName: string | null
  accountType: string | null
  /** Foto do OAuth (LinkedIn): o worker acha o perfil por ela; nulo no Instagram. */
  pictureUrl: string | null
}

/** O que os jobs e a api precisam para falar com as redes oficiais (só redes configuradas). */
export type ConnectionDeps = {
  sql: Sql
  now: () => Date
  instagram?: { oauth: InstagramOAuth; client: (token: string) => InstagramOfficial }
  linkedin?: { oauth: LinkedInOAuth; client: (token: string) => LinkedInOfficial }
}

export type ConnectionFlowCode = 'not_configured' | 'exchange_failed' | 'not_professional' | 'missing_scopes' | 'account_in_use'
export class ConnectionFlowError extends Error {
  readonly code: ConnectionFlowCode
  constructor(code: ConnectionFlowCode) {
    super(code)
    this.name = 'ConnectionFlowError'
    this.code = code
  }
}

const PROFESSIONAL = new Set(['BUSINESS', 'MEDIA_CREATOR'])

type Exchanged = {
  identity: ConnectionIdentity
  accessToken: string
  expiresIn: number
  scopes: string[]
  refreshToken: string | null
  refreshExpiresIn: number | null
}

async function exchange<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof OfficialApiError || err instanceof Error) throw new ConnectionFlowError('exchange_failed')
    throw err
  }
}

async function exchangeInstagram(deps: ConnectionDeps, code: string): Promise<Exchanged> {
  const ig = deps.instagram
  if (!ig) throw new ConnectionFlowError('not_configured')
  const short = await exchange(() => ig.oauth.exchangeCode(code))
  const long = await exchange(() => ig.oauth.exchangeLongLived(short.shortLivedToken))
  const me = await exchange(() => ig.client(long.accessToken).me())
  if (!PROFESSIONAL.has(me.accountType)) throw new ConnectionFlowError('not_professional')
  return {
    identity: {
      platform: 'instagram',
      externalUserId: me.userId,
      appScopedUserId: short.appScopedUserId,
      username: me.username || null,
      displayName: me.name,
      accountType: me.accountType,
      pictureUrl: null,
    },
    accessToken: long.accessToken,
    expiresIn: long.expiresIn,
    scopes: short.permissions,
    refreshToken: null,
    refreshExpiresIn: null,
  }
}

async function exchangeLinkedIn(deps: ConnectionDeps, code: string): Promise<Exchanged> {
  const li = deps.linkedin
  if (!li) throw new ConnectionFlowError('not_configured')
  const tok = await exchange(() => li.oauth.exchangeCode(code))
  const me = await exchange(() => li.client(tok.accessToken).me())
  return {
    identity: {
      platform: 'linkedin',
      externalUserId: me.sub,
      appScopedUserId: null,
      username: null,
      displayName: me.name,
      accountType: null,
      pictureUrl: me.pictureUrl,
    },
    accessToken: tok.accessToken,
    expiresIn: tok.expiresIn,
    scopes: tok.scopes,
    refreshToken: tok.refreshToken,
    refreshExpiresIn: tok.refreshTokenExpiresIn,
  }
}

/**
 * A mesma conta da rede só pode estar conectada em outra company se quem
 * conecta é membro dela (mentoria: a company do cliente e a de teste) ou
 * superadmin. Senão `account_in_use`: sem isso, alguém que entra com a conta de
 * outra pessoa ligaria a conta dela à própria company.
 */
async function assertAccountFree(deps: ConnectionDeps, platform: Platform, externalUserId: string, companyId: string, userId: string) {
  const [taken] = await deps.sql<{ company_id: string }[]>`
    select pc.company_id from public.platform_connection pc
    where pc.platform = ${platform} and pc.external_user_id = ${externalUserId}
      and pc.company_id <> ${companyId} and pc.status = 'active' and pc.token_ciphertext is not null
      and not exists (select 1 from public.company_user cu where cu.company_id = pc.company_id and cu.profile_id = ${userId})
      and not exists (select 1 from public.profile p where p.id = ${userId} and p.is_platform_admin)
    limit 1`
  if (taken) throw new ConnectionFlowError('account_in_use')
}

/** A conexão permite publicar? (o web avisa "você desmarcou a permissão de publicar"). */
export const canPublishWith = (platform: Platform, scopes: string[]) =>
  scopes.includes(platform === 'instagram' ? INSTAGRAM_PUBLISH_SCOPE : 'w_member_social')

/**
 * Troca o code, busca a identidade, chama `resolveAccount` (regra do core, como
 * o usuário), cifra e faz upsert em `(company_id, platform)`. O token nunca
 * sai desta função. LinkedIn sem conta própria (`accountId: null`): a conexão
 * fica `searching` e quem chama enfileira `match_linkedin_profile`.
 */
export async function completeConnection(
  deps: ConnectionDeps,
  a: {
    platform: Platform
    companyId: string
    userId: string
    code: string
    resolveAccount: (identity: ConnectionIdentity) => Promise<{ accountId: string | null }>
  },
): Promise<{ connectionId: string; accountId: string | null; username: string | null; displayName: string | null }> {
  const ex = a.platform === 'instagram' ? await exchangeInstagram(deps, a.code) : await exchangeLinkedIn(deps, a.code)
  await assertAccountFree(deps, a.platform, ex.identity.externalUserId, a.companyId, a.userId)
  const { accountId } = await a.resolveAccount(ex.identity)
  if (!accountId && a.platform !== 'linkedin') throw new Error('account_required: só o LinkedIn conecta sem conta')
  const profileStatus = accountId ? 'matched' : 'searching'
  const now = deps.now()
  const access = encryptToken(ex.accessToken, { companyId: a.companyId, platform: a.platform, slot: 'access' })
  const refresh = ex.refreshToken
    ? encryptToken(ex.refreshToken, { companyId: a.companyId, platform: a.platform, slot: 'refresh' }).ciphertext
    : null
  const expiresAt = ex.expiresIn > 0 ? new Date(now.getTime() + ex.expiresIn * 1000) : null
  const refreshExpiresAt = ex.refreshExpiresIn ? new Date(now.getTime() + ex.refreshExpiresIn * 1000) : null
  const iso = (d: Date | null) => (d ? d.toISOString() : null)
  const detail = `${a.platform}_oauth`
  const [row] = await deps.sql<{ id: string }[]>`
    insert into public.platform_connection (
      company_id, platform, account_id, external_user_id, app_scoped_user_id, username, display_name, scopes,
      token_ciphertext, token_key_id, refresh_token_ciphertext, expires_at, refresh_expires_at, last_refreshed_at,
      status, revoked_reason, revoked_at, last_error, last_error_at, connected_by, connected_at,
      origin, origin_detail, created_by, picture_url, profile_status, profile_candidates)
    values (
      ${a.companyId}, ${a.platform}, ${accountId}, ${ex.identity.externalUserId}, ${ex.identity.appScopedUserId},
      ${ex.identity.username}, ${ex.identity.displayName}, ${ex.scopes},
      ${access.ciphertext}, ${access.keyId}, ${refresh}, ${iso(expiresAt)}, ${iso(refreshExpiresAt)}, ${now.toISOString()},
      'active', null, null, null, null, ${a.userId}, ${now.toISOString()},
      'web', ${detail}, ${a.userId}, ${ex.identity.pictureUrl}, ${profileStatus}, null)
    on conflict (company_id, platform) do update set
      account_id = excluded.account_id, external_user_id = excluded.external_user_id,
      app_scoped_user_id = excluded.app_scoped_user_id, username = excluded.username,
      display_name = excluded.display_name, scopes = excluded.scopes,
      token_ciphertext = excluded.token_ciphertext, token_key_id = excluded.token_key_id,
      refresh_token_ciphertext = excluded.refresh_token_ciphertext, expires_at = excluded.expires_at,
      refresh_expires_at = excluded.refresh_expires_at, last_refreshed_at = excluded.last_refreshed_at,
      status = 'active', revoked_reason = null, revoked_at = null, last_error = null, last_error_at = null,
      connected_by = excluded.connected_by, connected_at = excluded.connected_at,
      origin_detail = excluded.origin_detail, picture_url = excluded.picture_url,
      profile_status = excluded.profile_status, profile_candidates = null
    returning id`
  return {
    connectionId: row!.id,
    accountId,
    username: ex.identity.username,
    displayName: ex.identity.displayName,
  }
}

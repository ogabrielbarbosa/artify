import { randomUUID } from 'node:crypto'
import type { Platform, Sql } from '@repo/db'
import { OfficialApiError, redactSecrets } from '@repo/integrations'
import { ConnectionKeyError, decryptToken } from './crypto.js'

/** Token decifrado de uma conexão ativa. Existe só em memória, dentro de `packages/jobs`. */
export type ConnectionToken = {
  connectionId: string
  companyId: string
  /** Nulo só no LinkedIn conectado antes de achar o perfil. */
  accountId: string | null
  platform: Platform
  externalUserId: string
  username: string | null
  scopes: string[]
  accessToken: string
  expiresAt: Date | null
}

type Row = {
  id: string
  company_id: string
  account_id: string | null
  platform: Platform
  external_user_id: string
  username: string | null
  scopes: string[]
  token_ciphertext: string | null
  expires_at: string | Date | null
  status: string
}

const asDate = (v: string | Date | null): Date | null => (v === null ? null : new Date(v))

/** Texto curto e sem segredo para `last_error`/`publish_error`. */
export function safeErrorText(err: unknown): string {
  const raw =
    err instanceof OfficialApiError
      ? `${err.message}${err.userMessage ? `: ${err.userMessage}` : ''}`
      : err instanceof Error
        ? err.message
        : String(err)
  return redactSecrets(raw).slice(0, 500)
}

/**
 * Token decifrado da conexão ativa da conta; `null` se não há conexão, se não
 * está ativa ou se venceu (aí marca `expired`). Chave perdida (ciphertext que
 * não decifra) marca `error` e devolve `null`; chave não configurada lança.
 */
export async function getConnectionToken(sql: Sql, accountId: string, platform: Platform): Promise<ConnectionToken | null> {
  const [row] = await sql<Row[]>`
    select id, company_id, account_id, platform, external_user_id, username, scopes, token_ciphertext, expires_at, status
    from public.platform_connection
    where account_id = ${accountId} and platform = ${platform}`
  return tokenOf(sql, row)
}

/** Igual a `getConnectionToken`, pela company (a conexão é única por company e rede; vale sem conta ligada). */
export async function getConnectionTokenByCompany(sql: Sql, companyId: string, platform: Platform): Promise<ConnectionToken | null> {
  const [row] = await sql<Row[]>`
    select id, company_id, account_id, platform, external_user_id, username, scopes, token_ciphertext, expires_at, status
    from public.platform_connection
    where company_id = ${companyId} and platform = ${platform}`
  return tokenOf(sql, row)
}

async function tokenOf(sql: Sql, row: Row | undefined): Promise<ConnectionToken | null> {
  if (!row || row.status !== 'active' || !row.token_ciphertext) return null
  const expiresAt = asDate(row.expires_at)
  if (expiresAt && expiresAt.getTime() <= Date.now()) {
    await sql`update public.platform_connection set status = 'expired' where id = ${row.id} and status = 'active'`
    return null
  }
  let accessToken: string
  try {
    accessToken = decryptToken(row.token_ciphertext, { companyId: row.company_id, platform: row.platform, slot: 'access' })
  } catch (err) {
    if (err instanceof ConnectionKeyError && err.code === 'decrypt_failed') {
      await sql`
        update public.platform_connection
        set status = 'error', last_error = 'decrypt_failed', last_error_at = now()
        where id = ${row.id}`
      return null
    }
    throw err
  }
  return {
    connectionId: row.id,
    companyId: row.company_id,
    accountId: row.account_id,
    platform: row.platform,
    externalUserId: row.external_user_id,
    username: row.username,
    scopes: row.scopes,
    accessToken,
    expiresAt,
  }
}

/** Liga a conexão à conta própria achada (ou escolhida no app): `matched`, sem candidatos. */
export async function attachConnectionAccount(
  sql: Sql,
  a: { companyId: string; platform: Platform; accountId: string },
): Promise<void> {
  await sql`
    update public.platform_connection
    set account_id = ${a.accountId}, profile_status = 'matched', profile_candidates = null
    where company_id = ${a.companyId} and platform = ${a.platform}`
}

/** A busca não teve certeza: a pessoa escolhe entre estes (até 3) ou cola o link. */
export async function markProfileCandidates(
  sql: Sql,
  a: { connectionId: string; candidates: { handle: string; name: string; headline: string | null; location: string | null; photo: string | null }[] },
): Promise<void> {
  await sql`
    update public.platform_connection
    set profile_status = 'needs_confirmation', profile_candidates = ${JSON.stringify(a.candidates)}::jsonb
    where id = ${a.connectionId} and account_id is null`
}

const REVOKED_SUBCODES = new Set(['458', '460'])

/**
 * Uma chamada à rede falhou. `auth` vira `revoked` (Instagram: removeu o app ou
 * trocou a senha) ou `expired` (o resto); qualquer outro erro só grava
 * `last_error`. Nunca lança.
 */
export async function reportConnectionFailure(sql: Sql, connectionId: string, err: unknown): Promise<void> {
  try {
    const text = safeErrorText(err)
    if (err instanceof OfficialApiError && err.kind === 'auth') {
      const revoked = err.platform === 'instagram' && err.subcode !== null && REVOKED_SUBCODES.has(err.subcode)
      await sql`
        update public.platform_connection
        set status = ${revoked ? 'revoked' : 'expired'},
            revoked_reason = ${revoked ? 'provider' : null},
            revoked_at = ${revoked ? sql`now()` : null},
            last_error = ${text}, last_error_at = now()
        where id = ${connectionId}`
      return
    }
    await sql`
      update public.platform_connection set last_error = ${text}, last_error_at = now()
      where id = ${connectionId}`
  } catch (e) {
    console.error('reportConnectionFailure:', safeErrorText(e))
  }
}

/** Desconecta: apaga os segredos e marca `revoked`. Sem conexão ativa → `{ disconnected: false }`. */
export async function disconnectConnection(
  sql: Sql,
  a: { companyId: string; platform: Platform; by: string | null; reason: 'user' | 'provider' | 'data_deletion' },
): Promise<{ disconnected: boolean }> {
  const rows = await sql`
    update public.platform_connection
    set status = 'revoked', revoked_reason = ${a.reason}, revoked_at = now(),
        token_ciphertext = null, refresh_token_ciphertext = null, token_key_id = null
    where company_id = ${a.companyId} and platform = ${a.platform} and token_ciphertext is not null
    returning id`
  return { disconnected: rows.length > 0 }
}

/**
 * Deauthorize / exclusão de dados da Meta: revoga toda conexão com aquele
 * `app_scoped_user_id` (pode estar em mais de uma company). `data_deletion`
 * também anonimiza: tira @, nome, escopos, o app-scoped id e o id da conta.
 */
export async function disconnectByAppScopedUser(
  sql: Sql,
  a: { appScopedUserId: string; reason: 'provider' | 'data_deletion' },
): Promise<{ disconnected: number }> {
  const wipe = a.reason === 'data_deletion'
  const rows = await sql`
    update public.platform_connection
    set status = 'revoked', revoked_reason = ${a.reason}, revoked_at = coalesce(revoked_at, now()),
        token_ciphertext = null, refresh_token_ciphertext = null, token_key_id = null,
        username = case when ${wipe} then null else username end,
        display_name = case when ${wipe} then null else display_name end,
        scopes = case when ${wipe} then '{}'::text[] else scopes end,
        external_user_id = case when ${wipe} then 'deleted:' || id::text else external_user_id end,
        last_error = case when ${wipe} then null else last_error end,
        app_scoped_user_id = case when ${wipe} then null else app_scoped_user_id end
    where platform = 'instagram' and app_scoped_user_id = ${a.appScopedUserId}
    returning id`
  return { disconnected: rows.length }
}

export type DataDeletion = { confirmationCode: string; status: 'pending' | 'completed'; connections: number; requestedAt: Date; completedAt: Date | null }

/** Pedido de exclusão de dados da Meta: anonimiza as conexões e guarda o código e o status (a URL de status lê). */
export async function recordDataDeletion(sql: Sql, a: { appScopedUserId: string }): Promise<DataDeletion> {
  const { disconnected } = await disconnectByAppScopedUser(sql, { appScopedUserId: a.appScopedUserId, reason: 'data_deletion' })
  const code = randomUUID()
  await sql`
    insert into public.data_deletion_request (confirmation_code, platform, connections, status, completed_at)
    values (${code}, 'instagram', ${disconnected}, 'completed', now())`
  return (await getDataDeletion(sql, code))!
}

export async function getDataDeletion(sql: Sql, confirmationCode: string): Promise<DataDeletion | null> {
  const [r] = await sql<{ confirmation_code: string; status: 'pending' | 'completed'; connections: number; requested_at: string; completed_at: string | null }[]>`
    select confirmation_code, status, connections, requested_at, completed_at
    from public.data_deletion_request where confirmation_code = ${confirmationCode}`
  if (!r) return null
  return {
    confirmationCode: r.confirmation_code,
    status: r.status,
    connections: r.connections,
    requestedAt: new Date(r.requested_at),
    completedAt: r.completed_at ? new Date(r.completed_at) : null,
  }
}

import type { Platform } from '@repo/db'
import { OfficialApiError } from '@repo/integrations'
import { IG_REFRESH_BEFORE_DAYS } from '../config.js'
import type { JobDeps } from '../deps.js'
import { currentKeyId, decryptToken, encryptToken, keyIdOf } from './crypto.js'
import { reportConnectionFailure, safeErrorText } from './store.js'

type Row = {
  id: string
  company_id: string
  platform: Platform
  token_ciphertext: string | null
  refresh_token_ciphertext: string | null
  token_key_id: string | null
  expires_at: string | null
  refresh_expires_at: string | null
  last_refreshed_at: string | null
  connected_at: string
}

export type RefreshResult = {
  refreshed: Record<Platform, number>
  expired: number
  failed: number
  reencrypted: number
  oldKeyLeft: number
}

const DAY = 86_400_000
const date = (v: string | null) => (v === null ? null : new Date(v))

/**
 * Rotina diária (03:00): renova o token do Instagram 15 dias antes de vencer
 * (só com 24 h+ desde a última renovação, exigência da Meta), o do LinkedIn
 * quando há refresh token válido, marca vencidos como `expired` e recifra as
 * linhas com a chave anterior. Loga só contagens. `scope` limita às companies
 * dadas (testes no banco compartilhado).
 */
export async function refreshConnections(
  deps: Pick<JobDeps, 'sql' | 'now' | 'connections'>,
  scope: { companyIds?: string[] } = {},
): Promise<RefreshResult> {
  const { sql } = deps
  const now = deps.now()
  const out: RefreshResult = { refreshed: { instagram: 0, linkedin: 0 }, expired: 0, failed: 0, reencrypted: 0, oldKeyLeft: 0 }
  const inScope = scope.companyIds ? sql`and company_id in ${sql(scope.companyIds)}` : sql``
  const rows = await sql<Row[]>`
    select id, company_id, platform, token_ciphertext, refresh_token_ciphertext, token_key_id, expires_at,
      refresh_expires_at, last_refreshed_at, connected_at
    from public.platform_connection
    where status = 'active' and token_ciphertext is not null ${inScope}`

  const keyId = currentKeyId()
  for (const r of rows) {
    const aad = { companyId: r.company_id, platform: r.platform }
    try {
      const expiresAt = date(r.expires_at)
      if (expiresAt && expiresAt.getTime() <= now.getTime()) {
        await sql`update public.platform_connection set status = 'expired' where id = ${r.id}`
        out.expired++
        continue
      }
      const soon = expiresAt !== null && expiresAt.getTime() < now.getTime() + IG_REFRESH_BEFORE_DAYS * DAY
      const lastRefresh = date(r.last_refreshed_at) ?? new Date(r.connected_at)

      if (r.platform === 'instagram' && soon && deps.connections?.instagram && now.getTime() - lastRefresh.getTime() > DAY) {
        const token = decryptToken(r.token_ciphertext!, { ...aad, slot: 'access' })
        try {
          const t = await deps.connections.instagram.oauth.refresh(token)
          const enc = encryptToken(t.accessToken, { ...aad, slot: 'access' })
          await sql`
            update public.platform_connection
            set token_ciphertext = ${enc.ciphertext}, token_key_id = ${enc.keyId},
                expires_at = ${new Date(now.getTime() + t.expiresIn * 1000).toISOString()},
                last_refreshed_at = ${now.toISOString()}, last_error = null, last_error_at = null
            where id = ${r.id}`
          out.refreshed.instagram++
          continue
        } catch (err) {
          out.failed++
          await reportConnectionFailure(sql, r.id, err)
          continue
        }
      }

      const refreshValid =
        r.refresh_token_ciphertext !== null &&
        (r.refresh_expires_at === null || new Date(r.refresh_expires_at).getTime() > now.getTime())
      if (r.platform === 'linkedin' && soon && refreshValid && deps.connections?.linkedin) {
        const refreshToken = decryptToken(r.refresh_token_ciphertext!, { ...aad, slot: 'refresh' })
        try {
          const t = await deps.connections.linkedin.oauth.refresh(refreshToken)
          const enc = encryptToken(t.accessToken, { ...aad, slot: 'access' })
          const rt = t.refreshToken ? encryptToken(t.refreshToken, { ...aad, slot: 'refresh' }).ciphertext : r.refresh_token_ciphertext
          const rtExp = t.refreshTokenExpiresIn
            ? new Date(now.getTime() + t.refreshTokenExpiresIn * 1000).toISOString()
            : r.refresh_expires_at
          await sql`
            update public.platform_connection
            set token_ciphertext = ${enc.ciphertext}, token_key_id = ${enc.keyId}, refresh_token_ciphertext = ${rt},
                expires_at = ${new Date(now.getTime() + t.expiresIn * 1000).toISOString()},
                refresh_expires_at = ${rtExp}, last_refreshed_at = ${now.toISOString()},
                last_error = null, last_error_at = null
            where id = ${r.id}`
          out.refreshed.linkedin++
          continue
        } catch (err) {
          out.failed++
          await reportConnectionFailure(sql, r.id, err)
          continue
        }
      }

      // Rotação: recifra com a chave atual o que ainda está com a anterior.
      const accessKey = keyIdOf(r.token_ciphertext!)
      const refreshKey = r.refresh_token_ciphertext ? keyIdOf(r.refresh_token_ciphertext) : keyId
      if (accessKey !== keyId || refreshKey !== keyId) {
        const access = encryptToken(decryptToken(r.token_ciphertext!, { ...aad, slot: 'access' }), { ...aad, slot: 'access' })
        const refresh = r.refresh_token_ciphertext
          ? encryptToken(decryptToken(r.refresh_token_ciphertext, { ...aad, slot: 'refresh' }), { ...aad, slot: 'refresh' })
              .ciphertext
          : null
        await sql`
          update public.platform_connection
          set token_ciphertext = ${access.ciphertext}, token_key_id = ${access.keyId}, refresh_token_ciphertext = ${refresh}
          where id = ${r.id}`
        out.reencrypted++
      }
    } catch (err) {
      out.failed++
      if (!(err instanceof OfficialApiError)) {
        await sql`
          update public.platform_connection set last_error = ${safeErrorText(err)}, last_error_at = now()
          where id = ${r.id}`.catch(() => {})
      }
    }
  }

  const [left] = await sql<{ n: number }[]>`
    select count(*)::int as n from public.platform_connection
    where token_ciphertext is not null and token_key_id is distinct from ${keyId} ${inScope}`
  out.oldKeyLeft = left!.n
  console.log(
    `refresh_connections: instagram ${out.refreshed.instagram}, linkedin ${out.refreshed.linkedin} renovados; ` +
      `${out.expired} vencidos; ${out.failed} com erro; ${out.reencrypted} recifrados; ${out.oldKeyLeft} com chave antiga`,
  )
  return out
}

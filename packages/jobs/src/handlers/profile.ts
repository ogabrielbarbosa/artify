import { and, eq, sql as dsql } from 'drizzle-orm'
import { createServiceDb, schema } from '@repo/db'
import type { Profile } from '@repo/integrations'
import type { JobDeps } from '../deps.js'
import { insertAccountSnapshot } from '../store/posts.js'
import { catalogProfile } from '../store/social-profiles.js'

type Avatar = { path: string | null; sourceId: string | null }

/**
 * Foto atual da conta (spec §4): mesmo `avatar_source_id` reaproveita o
 * caminho; id novo baixa e sobe em `{company}/{account}/{id}.jpg`. Sem foto ou
 * com falha no download/upload, mantém a anterior (e loga): a próxima coleta
 * tenta de novo, porque o id continua diferente.
 */
async function resolveAvatar(
  deps: JobDeps,
  a: { companyId: string; accountId: string },
  current: Avatar,
  profile: Profile,
): Promise<Avatar> {
  const { avatarUrl, avatarSourceId } = profile
  if (!avatarUrl || !avatarSourceId) return current
  if (avatarSourceId === current.sourceId && current.path) return current
  const path = `${a.companyId}/${a.accountId}/${avatarSourceId}.jpg`
  try {
    const { bytes, contentType } = await deps.avatars.download(avatarUrl)
    await deps.avatars.put(path, bytes, contentType)
    return { path, sourceId: avatarSourceId }
  } catch (err) {
    console.error(`foto de perfil da conta ${a.accountId}:`, err)
    return current
  }
}

/**
 * Coleta o perfil de uma conta (spec §3): snapshot completo novo e estado
 * atual do `account`. Erros do Apify lançam (o pg-boss faz o retry); falha da
 * foto não lança.
 */
export async function refreshProfile(
  deps: JobDeps,
  a: { companyId: string; accountId: string },
): Promise<'ok' | 'not_found' | 'account_deleted'> {
  const db = createServiceDb(deps.sql)
  const where = and(eq(schema.account.id, a.accountId), eq(schema.account.companyId, a.companyId))
  const [account] = await db
    .select({
      handle: schema.account.handle,
      platform: schema.account.platform,
      avatarPath: schema.account.avatarPath,
      avatarSourceId: schema.account.avatarSourceId,
    })
    .from(schema.account)
    .where(where)
  if (!account) return 'account_deleted'

  const profile = await deps.platforms[account.platform].fetchProfile(account.handle)
  if (!profile) {
    await db.update(schema.account).set({ status: 'not_found' }).where(where)
    return 'not_found'
  }

  const avatar = await resolveAvatar(deps, a, { path: account.avatarPath, sourceId: account.avatarSourceId }, profile)

  const capturedAt = deps.now()
  await insertAccountSnapshot(deps.sql, a.companyId, a.accountId, profile, avatar.path, capturedAt)
  await db
    .update(schema.account)
    .set({
      externalId: profile.externalId,
      displayName: profile.displayName,
      bio: profile.bio,
      externalUrl: profile.externalUrl,
      isVerified: profile.isVerified,
      isBusiness: profile.isBusiness,
      category: profile.category,
      platformData: profile.platformData,
      avatarPath: avatar.path,
      avatarSourceId: avatar.sourceId,
      lastSyncedAt: capturedAt,
      // Perfil reapareceu: not_found volta a active; paused continua pausada.
      status: dsql`case when ${schema.account.status} = 'not_found' then 'active'::account_status else ${schema.account.status} end`,
    })
    .where(where)
  await catalogProfile(deps.sql, {
    accountId: a.accountId,
    platform: account.platform,
    handle: account.handle,
    profile,
    avatarPath: avatar.path,
    seenAt: capturedAt,
  })
  return 'ok'
}

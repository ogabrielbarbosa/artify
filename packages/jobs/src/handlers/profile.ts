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
  await nameCreatorFromProfile(db, a.accountId, account.handle, profile.displayName)
  await catalogSafely(deps, {
    accountId: a.accountId,
    platform: account.platform,
    handle: account.handle,
    profile,
    avatarPath: avatar.path,
    seenAt: capturedAt,
  })
  return 'ok'
}

/**
 * A pessoa nasce com o @ como nome (o drawer não pede nome): com o nome do
 * perfil em mãos, troca. Só quando o nome atual ainda é o @, para nunca
 * sobrescrever um nome dado à mão. Conta `reference` não tem pessoa.
 */
async function nameCreatorFromProfile(
  db: ReturnType<typeof createServiceDb>,
  accountId: string,
  handle: string,
  displayName: string | null,
) {
  const name = displayName?.trim()
  if (!name) return
  const creatorId = db
    .select({ id: schema.account.creatorId })
    .from(schema.account)
    .where(eq(schema.account.id, accountId))
  await db
    .update(schema.creator)
    .set({ displayName: name })
    .where(and(eq(schema.creator.id, creatorId), eq(schema.creator.displayName, handle)))
}

/** Conflito de concorrência entre refreshes (mesmo @ ou mesmo external_id): vale uma nova tentativa. */
const RETRYABLE = new Set(['23505', '40P01'])
function pgCode(err: unknown): string | undefined {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null
  const code = e?.code ?? e?.cause?.code
  return typeof code === 'string' ? code : undefined
}

/**
 * O catálogo é um efeito colateral da coleta: conflito tenta de novo uma vez;
 * se ainda falhar, loga e segue (a conta e o snapshot já foram gravados, e a
 * próxima coleta completa o catálogo).
 */
async function catalogSafely(deps: JobDeps, input: Parameters<typeof catalogProfile>[1]) {
  try {
    await catalogProfile(deps.sql, input)
  } catch (err) {
    if (RETRYABLE.has(pgCode(err) ?? '')) {
      try {
        await catalogProfile(deps.sql, input)
        return
      } catch (again) {
        console.error(`catálogo de perfis da conta ${input.accountId}:`, again)
        return
      }
    }
    console.error(`catálogo de perfis da conta ${input.accountId}:`, err)
  }
}

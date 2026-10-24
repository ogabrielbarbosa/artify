import { and, eq, sql as dsql } from 'drizzle-orm'
import { createServiceDb, schema } from '@repo/db'
import { avatarSourceId, OfficialApiError, type Profile } from '@repo/integrations'
import { ownSourceFor, type OwnSource } from '../connections/own-source.js'
import { reportConnectionFailure } from '../connections/store.js'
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
      kind: schema.account.kind,
      externalId: schema.account.externalId,
      platformData: schema.account.platformData,
      bio: schema.account.bio,
      externalUrl: schema.account.externalUrl,
      isVerified: schema.account.isVerified,
      category: schema.account.category,
    })
    .from(schema.account)
    .where(where)
  if (!account) return 'account_deleted'

  // F — conta própria conectada: o oficial traz contadores, nome e foto; o Apify completa bio, link e catálogo.
  const own = await ownSourceFor(deps, { id: a.accountId, ...account })
  const official = own.kind === 'official' ? await officialProfileOf(deps, own, a.accountId) : null
  // Troca de @ que colide com outra conta da company: o @ antigo pode já ser de outra pessoa, então o
  // Apify não enriquece até resolver; `platform_data.handle_conflict` marca (e o log sai uma vez só).
  const previousConflict = (account.platformData as { handle_conflict?: unknown } | null)?.handle_conflict ?? null
  let handleConflict: string | null = null
  if (official && official.username.toLowerCase() !== account.handle.toLowerCase()) {
    const next = official.username.toLowerCase()
    try {
      await db.update(schema.account).set({ handle: next }).where(where)
      account.handle = next
    } catch (err) {
      // O @ novo já é de outra conta da company (ex.: um rival): fica o antigo; a conexão segue pelo id.
      if (pgCode(err) !== '23505') throw err
      handleConflict = next
      if (previousConflict !== next) {
        console.warn(
          `perfil: conta ${a.accountId} virou @${next} no Instagram, mas esse @ já existe na company; mantido @${account.handle} e o Apify fica de fora até resolver`,
        )
      }
    }
  }
  // Conexão caída (caminho do Apify) com a marca ainda ativa: o @ antigo segue suspeito; nada a
  // enriquecer até o oficial resolver. Fica tudo como está (bio inclusive), sem snapshot nem `not_found`.
  if (!official && previousConflict) {
    console.log(`perfil: conta ${a.accountId} com @ em conflito (${String(previousConflict)}); Apify pulado até reconectar`)
    return 'ok'
  }
  const fromApify = official
    ? handleConflict
      ? null
      : await apifyProfileSafely(deps, account.handle)
    : await deps.platforms[account.platform].fetchProfile(account.handle)
  const merged = official ? mergeOfficial(official, fromApify, account) : fromApify
  const profile =
    merged && handleConflict ? { ...merged, platformData: { ...merged.platformData, handle_conflict: handleConflict } } : merged
  if (!profile) {
    await db.update(schema.account).set({ status: 'not_found' }).where(where)
    return 'not_found'
  }

  const avatar = await resolveAvatar(deps, a, { path: account.avatarPath, sourceId: account.avatarSourceId }, profile)

  const capturedAt = deps.now()
  await insertAccountSnapshot(deps.sql, a.companyId, a.accountId, profile, avatar.path, capturedAt, official ? 'official' : 'apify')
  await db
    .update(schema.account)
    .set({
      externalId: profile.externalId || account.externalId,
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
  // Sem o Apify não há o id do catálogo (pk): o catálogo espera a próxima coleta.
  if (official && !fromApify) return 'ok'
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

type OfficialProfile = {
  username: string
  name: string | null
  followers: number | null
  follows: number | null
  mediaCount: number | null
  pictureUrl: string | null
}

/** Contadores, nome e foto pelo oficial; erro que não é transitório → null (Apify), marcando a conexão em auth/permissão. */
async function officialProfileOf(
  deps: JobDeps,
  own: Extract<OwnSource, { kind: 'official' }>,
  accountId: string,
): Promise<OfficialProfile | null> {
  try {
    const stats = await own.ig.getProfileStats()
    const me = await own.ig.me()
    return {
      username: stats.username || me.username,
      name: stats.name ?? me.name,
      followers: stats.followers,
      follows: stats.follows,
      mediaCount: stats.mediaCount,
      pictureUrl: me.profilePictureUrl,
    }
  } catch (err) {
    if (!(err instanceof OfficialApiError) || err.kind === 'transient') throw err
    if (err.kind === 'auth' || err.kind === 'permission') await reportConnectionFailure(deps.sql, own.connectionId, err)
    console.log(`perfil: conta ${accountId} volta ao Apify (${err.kind})`)
    return null
  }
}

/** Com a conexão ativa, o Apify só enriquece: falha ou nulo não derrubam a coleta. */
async function apifyProfileSafely(deps: JobDeps, handle: string): Promise<Profile | null> {
  try {
    return await deps.platforms.instagram.fetchProfile(handle)
  } catch (err) {
    console.error(`perfil: enriquecimento do Apify de @${handle}:`, err instanceof Error ? err.message : err)
    return null
  }
}

/** O oficial vence nos campos que tem; o resto vem do Apify (ou do que a conta já guarda). */
function mergeOfficial(
  o: OfficialProfile,
  apify: Profile | null,
  account: {
    handle: string
    externalId: string | null
    bio: string | null
    externalUrl: string | null
    isVerified: boolean
    category: string | null
  },
): Profile {
  const avatarUrl = o.pictureUrl ?? apify?.avatarUrl ?? null
  return {
    handle: account.handle,
    externalId: apify?.externalId ?? account.externalId ?? '',
    displayName: o.name ?? apify?.displayName ?? null,
    avatarUrl,
    avatarSourceId: o.pictureUrl ? avatarSourceId(o.pictureUrl) : (apify?.avatarSourceId ?? null),
    // Sem o Apify nesta rodada (falhou, nulo ou @ em conflito), fica o que a conta já tinha.
    bio: apify ? apify.bio : account.bio,
    externalUrl: apify ? apify.externalUrl : account.externalUrl,
    isVerified: apify ? apify.isVerified : account.isVerified,
    isBusiness: true,
    category: apify ? apify.category : account.category,
    followers: o.followers ?? apify?.followers ?? null,
    following: o.follows ?? apify?.following ?? null,
    postCount: o.mediaCount ?? apify?.postCount ?? null,
    isPrivate: false,
    platformData: { ...(apify?.platformData ?? {}), source: 'official' },
  }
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

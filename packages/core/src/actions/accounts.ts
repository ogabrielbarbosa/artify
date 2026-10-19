import { and, count, eq, inArray } from 'drizzle-orm'
import { schema, withUser } from '@repo/db'
import type { RequestContext } from '../context.js'
import { detectPost, detectProfile, isLinkedInProfileUrl, isLinkedInUrl } from '../normalize.js'
import { dropRivalIfEmpty, findCreator, getOrCreateOwnCreator, type CreatorRow } from './creators.js'
import { ActionError, isUniqueViolation, isUuid, originOf, uniqueConstraintName, type ActionDeps } from './deps.js'

export type AccountRow = typeof schema.account.$inferSelect

const NETWORK_PT = { instagram: 'Instagram', linkedin: 'LinkedIn' } as const

/**
 * Cadastra conta própria ou rival e dispara a ingestão completa. Sem
 * `creatorId`: `own` usa a pessoa própria da company (criada com o nome da
 * company se faltar) e `rival` ganha uma pessoa nova (`displayName ?? handle`).
 * Com `creatorId`: a pessoa tem de ser da company e do mesmo `kind`.
 * Um handle que já existe como `reference` (veio de um post avulso) é promovido
 * ao `kind` pedido e ligado à pessoa. Segunda conta própria na rede é
 * `own_exists`; mesmo handle já `own`/`rival` (ou pessoa que já tem a rede) é
 * `account_exists`.
 * A conta é gravada (commit) antes de enfileirar; se a fila falhar, a ação
 * lança e a conta fica, recuperável com `syncAccountNow`.
 */
export async function addAccount(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { input: string; kind: 'own' | 'rival'; creatorId?: string; displayName?: string },
): Promise<{ account: AccountRow; creator: CreatorRow; jobId: string }> {
  const detected = detectProfile(a.input)
  if (!detected) throw new ActionError(isLinkedInUrl(a.input) && !isLinkedInProfileUrl(a.input) ? 'unsupported_platform' : 'invalid_handle')
  const { platform, handle } = detected
  const origin = originOf(ctx)

  const { account, creator } = await withUser(deps.sql, ctx.userId, async (tx) => {
    let creator: CreatorRow | undefined
    if (a.creatorId !== undefined) {
      creator = await findCreator(tx, ctx.companyId, a.creatorId)
      if (creator.kind !== a.kind) throw new ActionError('invalid_body', 'a pessoa é de outro tipo (própria ou perfil de inspiração)')
    }
    const [existing] = await tx
      .select()
      .from(schema.account)
      .where(
        and(
          eq(schema.account.companyId, ctx.companyId),
          eq(schema.account.platform, platform),
          eq(schema.account.handle, handle),
        ),
      )
    if (existing && existing.kind !== 'reference') throw new ActionError('account_exists')

    try {
      if (!creator && a.kind === 'own') {
        const [co] = await tx.select({ name: schema.company.name }).from(schema.company).where(eq(schema.company.id, ctx.companyId))
        creator = await getOrCreateOwnCreator(tx, ctx.companyId, a.displayName?.trim() || co?.name || handle, origin)
      }
      if (!creator) {
        const [created] = await tx
          .insert(schema.creator)
          .values({ companyId: ctx.companyId, kind: a.kind, displayName: a.displayName?.trim() || handle, ...origin })
          .returning()
        creator = created!
      }
      if (existing) {
        const [promoted] = await tx
          .update(schema.account)
          .set({ kind: a.kind, creatorId: creator.id })
          .where(and(eq(schema.account.id, existing.id), eq(schema.account.companyId, ctx.companyId)))
          .returning()
        return { account: promoted!, creator }
      }
      const [row] = await tx
        .insert(schema.account)
        .values({ companyId: ctx.companyId, platform, handle, kind: a.kind, creatorId: creator.id, ...origin })
        .returning()
      return { account: row!, creator }
    } catch (err) {
      // Segunda `own` na rede, ou o mesmo handle / rede da pessoa gravados em paralelo.
      if (uniqueConstraintName(err) === 'account_one_own_per_platform') {
        throw new ActionError('own_exists', `já existe uma conta própria no ${NETWORK_PT[platform]}; remova-a antes`)
      }
      if (isUniqueViolation(err)) throw new ActionError('account_exists')
      throw err
    }
  })

  const { jobId } = await deps.jobs.enqueueIngest({ companyId: ctx.companyId, accountId: account.id, ...origin })
  return { account, creator, jobId }
}

/**
 * Remove a conta da company do contexto; posts, snapshots e análises vão junto
 * (cascata). Devolve quantos posts saíram, contados na mesma transação, antes do delete.
 */
export async function removeAccount(
  deps: ActionDeps,
  ctx: RequestContext,
  accountId: string,
): Promise<{ deletedPosts: number }> {
  if (!isUuid(accountId)) throw new ActionError('not_found')
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const [posts] = await tx
      .select({ n: count() })
      .from(schema.post)
      .where(and(eq(schema.post.accountId, accountId), eq(schema.post.companyId, ctx.companyId)))
    const deleted = await tx
      .delete(schema.account)
      .where(and(eq(schema.account.id, accountId), eq(schema.account.companyId, ctx.companyId)))
      .returning({ id: schema.account.id, creatorId: schema.account.creatorId })
    if (deleted.length === 0) throw new ActionError('not_found')
    // Rival sem nenhuma conta sobrando não tem mais o que mostrar.
    if (deleted[0]!.creatorId) await dropRivalIfEmpty(tx, ctx.companyId, deleted[0]!.creatorId)
    return { deletedPosts: posts?.n ?? 0 }
  })
}

type AccountJobKind = 'ingest_account' | 'sync_profile'

/**
 * Confere que a conta é da company do contexto e devolve o job `kind` dela que
 * ainda está na fila ou rodando, se houver. Lança `not_found` para conta alheia.
 */
async function findAccountWithActiveJob(
  deps: ActionDeps,
  ctx: RequestContext,
  accountId: string,
  kind: AccountJobKind,
): Promise<{ lastSyncedAt: Date | null; activeJobId: string | null }> {
  if (!isUuid(accountId)) throw new ActionError('not_found')
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const [account] = await tx
      .select({ id: schema.account.id, lastSyncedAt: schema.account.lastSyncedAt })
      .from(schema.account)
      .where(and(eq(schema.account.id, accountId), eq(schema.account.companyId, ctx.companyId)))
    if (!account) throw new ActionError('not_found')
    const [job] = await tx
      .select({ id: schema.job.id })
      .from(schema.job)
      .where(
        and(
          eq(schema.job.companyId, ctx.companyId),
          eq(schema.job.accountId, accountId),
          eq(schema.job.kind, kind),
          inArray(schema.job.status, ['queued', 'running']),
        ),
      )
      .limit(1)
    return { lastSyncedAt: account.lastSyncedAt, activeJobId: job?.id ?? null }
  })
}

/**
 * Sincroniza agora (janela de dias recentes) uma conta da company do contexto.
 * Conta nunca coletada (`last_synced_at` nulo, ex.: o enfileiramento do
 * `addAccount` falhou ou a ingestão terminou em erro) recebe a ingestão completa,
 * ou o job da ingestão que já está na fila ou rodando.
 */
export async function syncAccountNow(
  deps: ActionDeps,
  ctx: RequestContext,
  accountId: string,
): Promise<{ jobId: string }> {
  const { lastSyncedAt, activeJobId } = await findAccountWithActiveJob(deps, ctx, accountId, 'ingest_account')
  const job = { companyId: ctx.companyId, accountId, ...originOf(ctx) }
  if (lastSyncedAt !== null) return deps.jobs.enqueueSync(job)
  if (activeJobId) return { jobId: activeJobId }
  return deps.jobs.enqueueIngest(job)
}

/**
 * Coleta completa agora (`ingest_account`), mesmo de conta já coletada: busca de
 * novo os posts mais antigos, fora da janela do `sync_account` (ex.: depois de
 * a coleta passar a trazer mais coisa). Se já há uma ingestão na fila ou rodando
 * para a conta, devolve o job dela em vez de enfileirar outra.
 */
export async function ingestAccountNow(
  deps: ActionDeps,
  ctx: RequestContext,
  accountId: string,
): Promise<{ jobId: string }> {
  const { activeJobId } = await findAccountWithActiveJob(deps, ctx, accountId, 'ingest_account')
  if (activeJobId) return { jobId: activeJobId }
  return deps.jobs.enqueueIngest({ companyId: ctx.companyId, accountId, ...originOf(ctx) })
}

/**
 * Atualiza só o perfil da conta (bio, foto, seguidores), inclusive conta pausada.
 * Se já há um `sync_profile` na fila ou rodando para a conta, devolve o job dele
 * em vez de enfileirar outro.
 */
export async function syncProfileNow(
  deps: ActionDeps,
  ctx: RequestContext,
  accountId: string,
): Promise<{ jobId: string }> {
  const { activeJobId } = await findAccountWithActiveJob(deps, ctx, accountId, 'sync_profile')
  if (activeJobId) return { jobId: activeJobId }
  return deps.jobs.enqueueSyncProfile({ companyId: ctx.companyId, accountId, ...originOf(ctx) })
}

/** Analisa um post avulso por link; a conta do autor é resolvida pelo worker. */
export async function analyzePostUrl(deps: ActionDeps, ctx: RequestContext, url: string): Promise<{ jobId: string }> {
  const post = detectPost(url)
  if (!post) throw new ActionError('invalid_url')
  return deps.jobs.enqueueAnalyzeUrl({ companyId: ctx.companyId, platform: post.platform, url: post.url, ...originOf(ctx) })
}

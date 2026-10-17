import { and, count, eq, inArray } from 'drizzle-orm'
import { schema, withUser, type Tx } from '@repo/db'
import type { RequestContext } from '../context.js'
import { normalizeHandle, normalizePostUrl } from '../normalize.js'
import { ActionError, isUniqueViolation, isUuid, originOf, type ActionDeps } from './deps.js'

export type AccountRow = typeof schema.account.$inferSelect

/**
 * Creator da conta nova (provisório até o addAccount multiplataforma): a conta
 * própria reaproveita o creator próprio da company (cria se faltar); o rival
 * ganha um creator novo. O nome é o handle.
 */
async function creatorFor(
  tx: Tx,
  companyId: string,
  kind: 'own' | 'rival',
  handle: string,
  origin: ReturnType<typeof originOf>,
): Promise<string> {
  if (kind === 'own') {
    const [own] = await tx
      .select({ id: schema.creator.id })
      .from(schema.creator)
      .where(and(eq(schema.creator.companyId, companyId), eq(schema.creator.kind, 'own')))
    if (own) return own.id
  }
  const [row] = await tx
    .insert(schema.creator)
    .values({ companyId, kind, displayName: handle, ...origin })
    .returning({ id: schema.creator.id })
  return row!.id
}

/**
 * Cadastra conta própria ou rival e dispara a ingestão completa. Um handle que
 * já existe como `reference` (veio de um post avulso) é promovido ao `kind`
 * pedido. Mesmo handle já `own`/`rival`, ou uma segunda conta própria, é
 * `account_exists`.
 * A conta é gravada (commit) antes de enfileirar; se a fila falhar, a ação
 * lança e a conta fica, recuperável com `syncAccountNow`.
 */
export async function addAccount(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { handle: string; kind: 'own' | 'rival' },
): Promise<{ account: AccountRow; jobId: string }> {
  const handle = normalizeHandle(a.handle)
  if (!handle) throw new ActionError('invalid_handle')
  const origin = originOf(ctx)

  const account = await withUser(deps.sql, ctx.userId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(schema.account)
      .where(
        and(
          eq(schema.account.companyId, ctx.companyId),
          eq(schema.account.platform, 'instagram'),
          eq(schema.account.handle, handle),
        ),
      )
    if (existing && existing.kind !== 'reference') throw new ActionError('account_exists')

    try {
      const creatorId = await creatorFor(tx, ctx.companyId, a.kind, handle, origin)
      if (existing) {
        const [promoted] = await tx
          .update(schema.account)
          .set({ kind: a.kind, creatorId })
          .where(and(eq(schema.account.id, existing.id), eq(schema.account.companyId, ctx.companyId)))
          .returning()
        return promoted!
      }
      const [row] = await tx
        .insert(schema.account)
        .values({ companyId: ctx.companyId, platform: 'instagram', handle, kind: a.kind, creatorId, ...origin })
        .returning()
      return row!
    } catch (err) {
      // Segunda `own` (índice único parcial) ou o mesmo handle gravado em paralelo.
      if (isUniqueViolation(err)) throw new ActionError('account_exists')
      throw err
    }
  })

  const { jobId } = await deps.jobs.enqueueIngest({ companyId: ctx.companyId, accountId: account.id, ...origin })
  return { account, jobId }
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
      .returning({ id: schema.account.id })
    if (deleted.length === 0) throw new ActionError('not_found')
    return { deletedPosts: posts?.n ?? 0 }
  })
}

/**
 * Sincroniza agora (janela de dias recentes) uma conta da company do contexto.
 * Conta nunca coletada (`last_synced_at` nulo, ex.: o enfileiramento do
 * `addAccount` falhou ou a ingestão terminou em erro) recebe a ingestão completa.
 */
export async function syncAccountNow(
  deps: ActionDeps,
  ctx: RequestContext,
  accountId: string,
): Promise<{ jobId: string }> {
  if (!isUuid(accountId)) throw new ActionError('not_found')
  const [account] = await withUser(deps.sql, ctx.userId, (tx) =>
    tx
      .select({ id: schema.account.id, lastSyncedAt: schema.account.lastSyncedAt })
      .from(schema.account)
      .where(and(eq(schema.account.id, accountId), eq(schema.account.companyId, ctx.companyId))),
  )
  if (!account) throw new ActionError('not_found')
  const job = { companyId: ctx.companyId, accountId, ...originOf(ctx) }
  return account.lastSyncedAt === null ? deps.jobs.enqueueIngest(job) : deps.jobs.enqueueSync(job)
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
  if (!isUuid(accountId)) throw new ActionError('not_found')
  const active = await withUser(deps.sql, ctx.userId, async (tx) => {
    const [account] = await tx
      .select({ id: schema.account.id })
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
          eq(schema.job.kind, 'sync_profile'),
          inArray(schema.job.status, ['queued', 'running']),
        ),
      )
      .limit(1)
    return job
  })
  if (active) return { jobId: active.id }
  return deps.jobs.enqueueSyncProfile({ companyId: ctx.companyId, accountId, ...originOf(ctx) })
}

/** Analisa um post avulso por link; a conta do autor é resolvida pelo worker. */
export async function analyzePostUrl(deps: ActionDeps, ctx: RequestContext, url: string): Promise<{ jobId: string }> {
  const normalized = normalizePostUrl(url)
  if (!normalized) throw new ActionError('invalid_url')
  return deps.jobs.enqueueAnalyzeUrl({ companyId: ctx.companyId, platform: 'instagram', url: normalized, ...originOf(ctx) })
}

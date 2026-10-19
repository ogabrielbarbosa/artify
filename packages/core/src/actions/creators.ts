import { and, count, eq, sql } from 'drizzle-orm'
import { schema, withUser, type Tx } from '@repo/db'
import type { RequestContext } from '../context.js'
import type { AccountRow } from './accounts.js'
import { ActionError, isUniqueViolation, isUuid, originOf, uniqueConstraintName, type ActionDeps, type JobOrigin } from './deps.js'

export type CreatorRow = typeof schema.creator.$inferSelect

const cleanName = (name: string) => {
  const n = name.trim()
  if (!n) throw new ActionError('invalid_body', 'displayName vazio')
  return n
}

/** Pessoa da company do contexto, ou `not_found` (id inválido ou de outra company). */
export async function findCreator(tx: Tx, companyId: string, creatorId: string): Promise<CreatorRow> {
  if (!isUuid(creatorId)) throw new ActionError('not_found')
  const [row] = await tx
    .select()
    .from(schema.creator)
    .where(and(eq(schema.creator.id, creatorId), eq(schema.creator.companyId, companyId)))
  if (!row) throw new ActionError('not_found')
  return row
}

/** Apaga a pessoa `rival` que ficou sem contas (a `own` nunca é apagada). */
export async function dropRivalIfEmpty(tx: Tx, companyId: string, creatorId: string): Promise<void> {
  const [left] = await tx
    .select({ n: count() })
    .from(schema.account)
    .where(and(eq(schema.account.creatorId, creatorId), eq(schema.account.companyId, companyId)))
  if ((left?.n ?? 0) > 0) return
  await tx
    .delete(schema.creator)
    .where(
      and(eq(schema.creator.id, creatorId), eq(schema.creator.companyId, companyId), eq(schema.creator.kind, 'rival')),
    )
}

/**
 * Pessoa `own` da company; cria com `displayName` se faltar. Race-safe: o insert
 * ignora o conflito no índice único parcial e relê, então chamadas concorrentes
 * acabam reaproveitando a mesma pessoa.
 */
export async function getOrCreateOwnCreator(
  tx: Tx,
  companyId: string,
  displayName: string,
  origin: JobOrigin,
): Promise<CreatorRow> {
  await tx
    .insert(schema.creator)
    .values({ companyId, kind: 'own', displayName, ...origin })
    .onConflictDoNothing({ target: schema.creator.companyId, where: sql`kind = 'own'` })
  const [own] = await tx
    .select()
    .from(schema.creator)
    .where(and(eq(schema.creator.companyId, companyId), eq(schema.creator.kind, 'own')))
  return own!
}

/** Cria uma pessoa. Só existe uma `own` por company (`own_exists`). */
export async function createCreator(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { displayName: string; kind: 'own' | 'rival'; notes?: string | null },
): Promise<CreatorRow> {
  const displayName = cleanName(a.displayName)
  try {
    return await withUser(deps.sql, ctx.userId, async (tx) => {
      const [row] = await tx
        .insert(schema.creator)
        .values({ companyId: ctx.companyId, kind: a.kind, displayName, notes: a.notes ?? null, ...originOf(ctx) })
        .returning()
      return row!
    })
  } catch (err) {
    if (uniqueConstraintName(err) === 'creator_one_own_per_company') {
      throw new ActionError('own_exists', 'já existe uma pessoa própria; remova-a antes')
    }
    throw err
  }
}

/** Renomeia a pessoa e/ou troca as notas. */
export async function updateCreator(
  deps: ActionDeps,
  ctx: RequestContext,
  creatorId: string,
  a: { displayName?: string; notes?: string | null },
): Promise<CreatorRow> {
  if (!isUuid(creatorId)) throw new ActionError('not_found')
  const set: Partial<typeof schema.creator.$inferInsert> = { updatedAt: new Date() }
  if (a.displayName !== undefined) set.displayName = cleanName(a.displayName)
  if (a.notes !== undefined) set.notes = a.notes
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const [row] = await tx
      .update(schema.creator)
      .set(set)
      .where(and(eq(schema.creator.id, creatorId), eq(schema.creator.companyId, ctx.companyId)))
      .returning()
    if (!row) throw new ActionError('not_found')
    return row
  })
}

/** Remove a pessoa e, em cascata, as contas e os posts dela. */
export async function removeCreator(
  deps: ActionDeps,
  ctx: RequestContext,
  creatorId: string,
): Promise<{ deletedAccounts: number }> {
  if (!isUuid(creatorId)) throw new ActionError('not_found')
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const [accounts] = await tx
      .select({ n: count() })
      .from(schema.account)
      .where(and(eq(schema.account.creatorId, creatorId), eq(schema.account.companyId, ctx.companyId)))
    const deleted = await tx
      .delete(schema.creator)
      .where(and(eq(schema.creator.id, creatorId), eq(schema.creator.companyId, ctx.companyId)))
      .returning({ id: schema.creator.id })
    if (deleted.length === 0) throw new ActionError('not_found')
    return { deletedAccounts: accounts?.n ?? 0 }
  })
}

/** Move uma conta own/rival para outra pessoa do mesmo kind; mesma rede já ligada → `account_exists`. */
export async function linkAccountToCreator(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { accountId: string; creatorId: string },
): Promise<AccountRow> {
  if (!isUuid(a.accountId)) throw new ActionError('not_found')
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const [account] = await tx
      .select()
      .from(schema.account)
      .where(and(eq(schema.account.id, a.accountId), eq(schema.account.companyId, ctx.companyId)))
    if (!account) throw new ActionError('not_found')
    const target = await findCreator(tx, ctx.companyId, a.creatorId)
    if (account.kind === 'reference' || account.kind !== target.kind) {
      throw new ActionError('invalid_body', 'a conta e a pessoa precisam ser do mesmo tipo (própria ou perfil de inspiração)')
    }
    if (account.creatorId === target.id) return account
    try {
      const [moved] = await tx
        .update(schema.account)
        .set({ creatorId: target.id })
        .where(and(eq(schema.account.id, account.id), eq(schema.account.companyId, ctx.companyId)))
        .returning()
      if (account.creatorId) await dropRivalIfEmpty(tx, ctx.companyId, account.creatorId)
      return moved!
    } catch (err) {
      if (isUniqueViolation(err)) throw new ActionError('account_exists', 'a pessoa já tem uma conta nessa rede')
      throw err
    }
  })
}

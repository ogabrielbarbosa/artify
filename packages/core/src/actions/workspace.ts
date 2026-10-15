import { and, eq } from 'drizzle-orm'
import { schema, withUser } from '@repo/db'
import type { RequestContext } from '../context.js'
import { ActionError, isUuid, type ActionDeps } from './deps.js'
import type { SubredditRow } from './reddit.js'

export type CompanyRow = typeof schema.company.$inferSelect
export type ProfileRow = typeof schema.profile.$inferSelect

/**
 * Edita nome e nicho da company do contexto. `name` vazio (ou patch sem
 * nenhum dos dois) → `invalid_body`; `niche` vazio vira nulo. Quem não é
 * owner/admin (nem superadmin) não passa pela RLS → `not_found`.
 */
export async function updateCompany(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { name?: string; niche?: string | null },
): Promise<CompanyRow> {
  const patch: { name?: string; niche?: string | null } = {}
  if (a.name !== undefined) {
    const name = a.name.trim()
    if (!name) throw new ActionError('invalid_body', 'name vazio')
    patch.name = name
  }
  if (a.niche !== undefined) patch.niche = a.niche?.trim() || null
  if (Object.keys(patch).length === 0) throw new ActionError('invalid_body', 'nada para alterar')

  const [row] = await withUser(deps.sql, ctx.userId, (tx) =>
    tx.update(schema.company).set(patch).where(eq(schema.company.id, ctx.companyId)).returning(),
  )
  if (!row) throw new ActionError('not_found')
  return row
}

/** Edita o nome do próprio perfil (vale em qualquer company). */
export async function updateProfile(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { name: string },
): Promise<ProfileRow> {
  const name = typeof a.name === 'string' ? a.name.trim() : ''
  if (!name) throw new ActionError('invalid_body', 'name vazio')
  const [row] = await withUser(deps.sql, ctx.userId, (tx) =>
    tx.update(schema.profile).set({ name }).where(eq(schema.profile.id, ctx.userId)).returning(),
  )
  if (!row) throw new ActionError('not_found')
  return row
}

/** Liga ou pausa a coleta de um subreddit da company do contexto. */
export async function setSubredditActive(
  deps: ActionDeps,
  ctx: RequestContext,
  subredditId: string,
  isActive: boolean,
): Promise<SubredditRow> {
  if (!isUuid(subredditId)) throw new ActionError('not_found')
  if (typeof isActive !== 'boolean') throw new ActionError('invalid_body', 'isActive tem de ser booleano')
  const [row] = await withUser(deps.sql, ctx.userId, (tx) =>
    tx
      .update(schema.subreddit)
      .set({ isActive })
      .where(and(eq(schema.subreddit.id, subredditId), eq(schema.subreddit.companyId, ctx.companyId)))
      .returning(),
  )
  if (!row) throw new ActionError('not_found')
  return row
}

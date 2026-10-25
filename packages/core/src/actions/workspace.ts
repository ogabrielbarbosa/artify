import { eq, sql as dsql } from 'drizzle-orm'
import { schema, withUser } from '@repo/db'
import type { RequestContext } from '../context.js'
import { ActionError, isUuid, type ActionDeps } from './deps.js'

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

/**
 * Apaga a company do contexto com tudo dela (`public.delete_company`, cascata
 * pelas FKs). Só o owner apaga; o superadmin numa company alheia também não.
 * Quem fica sem projeto ganha um novo e vazio; devolve o que sobra para a pessoa.
 */
export async function deleteCompany(deps: ActionDeps, ctx: RequestContext): Promise<{ nextCompanyId: string }> {
  const rows = await withUser(deps.sql, ctx.userId, (tx) =>
    tx.execute<{ next: string | null }>(dsql`select public.delete_company(${ctx.companyId}::uuid) as next`),
  )
  const next = rows[0]?.next
  if (!next) throw new ActionError('forbidden', 'só o owner apaga o projeto')
  return { nextCompanyId: next }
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

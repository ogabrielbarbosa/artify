import { and, eq } from 'drizzle-orm'
import { schema, type Tx } from '@repo/db'
import { ActionError, isUuid } from '../actions/deps.js'
import type { SubredditRow } from '../actions/reddit.js'
import type { AccountRow } from '../actions/accounts.js'
import type { RequestContext } from '../context.js'
import { detectProfile, normalizeSubreddit } from '../normalize.js'

/**
 * Conta por id (uuid) ou por @ (com ou sem `@`, qualquer caixa), sempre dentro
 * da company do contexto: conta de outra company é `not_found`, nunca o dado.
 */
export async function resolveAccountRef(tx: Tx, ctx: RequestContext, ref: string): Promise<AccountRow> {
  const key = ref.trim()
  let by
  if (isUuid(key)) by = eq(schema.account.id, key.toLowerCase())
  else {
    const found = detectProfile(key)
    if (!found) throw new ActionError('not_found')
    by = and(eq(schema.account.platform, found.platform), eq(schema.account.handle, found.handle))
  }
  const [row] = await tx
    .select()
    .from(schema.account)
    .where(and(eq(schema.account.companyId, ctx.companyId), by))
  if (!row) throw new ActionError('not_found')
  return row
}

/** Subreddit por id (uuid) ou nome (com ou sem `r/`), dentro da company do contexto. */
export async function resolveSubredditRef(tx: Tx, ctx: RequestContext, ref: string): Promise<SubredditRow> {
  const key = ref.trim()
  let by
  if (isUuid(key)) by = eq(schema.subreddit.id, key.toLowerCase())
  else {
    const name = normalizeSubreddit(key)
    if (!name) throw new ActionError('not_found')
    by = eq(schema.subreddit.name, name)
  }
  const [row] = await tx
    .select()
    .from(schema.subreddit)
    .where(and(eq(schema.subreddit.companyId, ctx.companyId), by))
  if (!row) throw new ActionError('not_found')
  return row
}

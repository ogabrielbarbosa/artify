import { and, eq } from 'drizzle-orm'
import { schema, withUser } from '@repo/db'
import type { RequestContext } from '../context.js'
import { normalizeSubreddit } from '../normalize.js'
import { ActionError, isUniqueViolation, isUuid, originOf, type ActionDeps } from './deps.js'

export type SubredditRow = typeof schema.subreddit.$inferSelect

/** Segue um subreddit na company do contexto. A coleta vem no próximo `dailyReddit` ou em `syncRedditNow`. */
export async function addSubreddit(deps: ActionDeps, ctx: RequestContext, name: string): Promise<SubredditRow> {
  const normalized = normalizeSubreddit(name)
  if (!normalized) throw new ActionError('invalid_subreddit')
  try {
    const [row] = await withUser(deps.sql, ctx.userId, (tx) =>
      tx
        .insert(schema.subreddit)
        .values({ companyId: ctx.companyId, name: normalized, ...originOf(ctx) })
        .returning(),
    )
    return row!
  } catch (err) {
    if (isUniqueViolation(err)) throw new ActionError('subreddit_exists')
    throw err
  }
}

/** Deixa de seguir; os posts já coletados vão junto (cascata). */
export async function removeSubreddit(deps: ActionDeps, ctx: RequestContext, id: string): Promise<void> {
  if (!isUuid(id)) throw new ActionError('not_found')
  const deleted = await withUser(deps.sql, ctx.userId, (tx) =>
    tx
      .delete(schema.subreddit)
      .where(and(eq(schema.subreddit.id, id), eq(schema.subreddit.companyId, ctx.companyId)))
      .returning({ id: schema.subreddit.id }),
  )
  if (deleted.length === 0) throw new ActionError('not_found')
}

/** Coleta agora o top dos subreddits ativos da company do contexto. */
export function syncRedditNow(deps: ActionDeps, ctx: RequestContext): Promise<{ jobId: string }> {
  return deps.jobs.enqueueRedditSync({ companyId: ctx.companyId, ...originOf(ctx) })
}

import { and, count, eq, gt, sql as dsql } from 'drizzle-orm'
import { schema, withUser, type Sql } from '@repo/db'
import { ActionError } from '../actions/deps.js'
import type { RequestContext } from '../context.js'

/** Ações de coleta por usuário por minuto; a seguinte é recusada. */
export const COLLECT_LIMIT_PER_MINUTE = 10

/**
 * Freio contra modelo em loop: conta os `job` criados pelo usuário no último
 * minuto, de qualquer origem (web, mcp, automação), em qualquer company. Com
 * 10 ou mais → `rate_limited`, antes de enfileirar.
 */
export async function checkCollectRate(sql: Sql, ctx: RequestContext): Promise<void> {
  const [row] = await withUser(sql, ctx.userId, (tx) =>
    tx
      .select({ n: count() })
      .from(schema.job)
      .where(
        and(eq(schema.job.createdBy, ctx.userId), gt(schema.job.createdAt, dsql`now() - interval '1 minute'`)),
      ),
  )
  if ((row?.n ?? 0) >= COLLECT_LIMIT_PER_MINUTE) throw new ActionError('rate_limited')
}

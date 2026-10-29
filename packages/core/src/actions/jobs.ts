import { and, eq } from 'drizzle-orm'
import { schema, withUser } from '@repo/db'
import type { RequestContext } from '../context.js'
import { ActionError, isUuid, type ActionDeps } from './deps.js'

/**
 * I — kinds que a pessoa pode cancelar (spec §4.1). Fora: `publish_card` (tem `cancel_publication` e a
 * regra de nunca republicar), `render_carousel`, `reanalyze_post` e `voice_guide` (curtos, não são coleta).
 */
export const CANCELABLE_JOB_KINDS = [
  'ingest_account',
  'sync_account',
  'analyze_url',
  'sync_profile',
  'collect_comments',
  'research_day',
  // Base de conhecimento: cancelar apaga o item que esperava a leitura.
  'collect_knowledge',
] as const

const cancelable = (kind: string) => (CANCELABLE_JOB_KINDS as readonly string[]).includes(kind)

/**
 * Cancela uma coleta na fila ou rodando. Lê o job como o usuário (RLS) e na company do contexto; o
 * cancelamento em si é privilegiado (`JobsPort.cancelJob`). O que já veio fica; os posts sem análise ficam
 * `pending`. Inexistente ou alheio → `not_found`; kind fora da lista ou já fechado → `not_cancelable`.
 */
export async function cancelJob(
  deps: ActionDeps,
  ctx: RequestContext,
  jobId: string,
): Promise<{ id: string; status: 'canceled' }> {
  if (!isUuid(jobId)) throw new ActionError('not_found')
  const id = jobId.toLowerCase()
  const [job] = await withUser(deps.sql, ctx.userId, (tx) =>
    tx
      .select({ kind: schema.job.kind, status: schema.job.status })
      .from(schema.job)
      .where(and(eq(schema.job.id, id), eq(schema.job.companyId, ctx.companyId))),
  )
  if (!job) throw new ActionError('not_found')
  if (!cancelable(job.kind)) throw new ActionError('not_cancelable', 'Este tipo de job não pode ser cancelado.')
  if (job.status !== 'queued' && job.status !== 'running') {
    throw new ActionError('not_cancelable', 'Este job já terminou.')
  }
  const { canceled } = await deps.jobs.cancelJob({ jobId: id, canceledBy: ctx.userId })
  if (!canceled) throw new ActionError('not_cancelable', 'Este job já terminou.')
  if (job.kind === 'collect_knowledge') {
    await withUser(deps.sql, ctx.userId, (tx) =>
      tx.delete(schema.knowledgeItem).where(and(eq(schema.knowledgeItem.jobId, id), eq(schema.knowledgeItem.status, 'processing'))),
    )
  }
  return { id, status: 'canceled' }
}

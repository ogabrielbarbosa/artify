import type { Sql } from '@repo/db'
import type { EnqueueDeps } from '../enqueue.js'
import type { JobOrigin } from '../deps.js'

/**
 * Máquina de estados da publicação no `pipeline_card`. Toda transição é um
 * `update` condicional na conexão privilegiada; zero linhas → `PublishStateError`
 * (o core traduz em `conflict`). O `app_user` não tem grant nessas colunas.
 */
export class PublishStateError extends Error {
  readonly reason: 'wrong_state' | 'unconfirmed'
  constructor(reason: 'wrong_state' | 'unconfirmed') {
    super(`publish state: ${reason}`)
    this.name = 'PublishStateError'
    this.reason = reason
  }
}

export type PublishErrorCode =
  | 'not_connected'
  | 'connection_expired'
  | 'not_publishable'
  | 'canvas_not_exported'
  | 'media_rejected'
  | 'container_error'
  | 'container_expired'
  | 'processing_timeout'
  | 'rate_limited'
  | 'missed_schedule'
  | 'publish_unconfirmed'
  | 'retries_exhausted'
  | 'not_configured'
  | 'internal'

/** Payload de `publish_card`: só ids. */
export type PublishCardData = { jobId: string; companyId: string; cardId: string }

/**
 * Checkpoints que sobrevivem a um "tentar de novo" sem `force`: o que prova que
 * a rede já pode ter criado o post (nunca republicar) e os uploads reaproveitáveis.
 */
const KEEP_ON_RETRY = ['v', 'publishCalledAt', 'mediaId', 'postCalledAt', 'postUrn', 'assets', 'textPrefix'] as const

type CardState = {
  publish_status: string
  publish_error_code: string | null
  published_external_id: string | null
  publish_state: Record<string, unknown> | string
}

const stateOf = (v: CardState['publish_state']): Record<string, unknown> =>
  typeof v === 'string' ? (JSON.parse(v) as Record<string, unknown>) : (v ?? {})

/**
 * `none|scheduled|failed → publishing`: cria o job `publish_card`, grava o dono
 * (`publish_job_id`) e envia à fila, na mesma transação. `failed` com
 * `publish_unconfirmed` exige `force` (e aí o `publish_state` zera).
 */
export async function requestPublish(
  deps: EnqueueDeps,
  a: { companyId: string; cardId: string; accountId: string; force: boolean } & JobOrigin,
): Promise<{ jobId: string }> {
  return deps.sql.begin(async (tx) => {
    const [card] = await tx<CardState[]>`
      select publish_status, publish_error_code, published_external_id, publish_state
      from public.pipeline_card where id = ${a.cardId} and company_id = ${a.companyId} for update`
    if (!card || !['none', 'scheduled', 'failed'].includes(card.publish_status)) throw new PublishStateError('wrong_state')
    if (card.publish_status === 'failed' && card.publish_error_code === 'publish_unconfirmed' && !a.force) {
      throw new PublishStateError('unconfirmed')
    }
    const prev = stateOf(card.publish_state)
    const state: Record<string, unknown> = a.force
      ? {}
      : Object.fromEntries(KEEP_ON_RETRY.filter((k) => k in prev).map((k) => [k, prev[k]]))

    const [job] = await tx<{ id: string }[]>`
      insert into public.job (company_id, kind, account_id, origin, origin_detail, created_by)
      values (${a.companyId}, 'publish_card', ${a.accountId}, ${a.origin}, ${a.originDetail}, ${a.createdBy})
      returning id`
    const jobId = job!.id
    await tx`
      update public.pipeline_card
      set publish_status = 'publishing', auto_publish = false, publish_job_id = ${jobId},
          publish_requested_by = ${a.createdBy}, publish_requested_at = now(),
          publish_error = null, publish_error_code = null, publish_lease_until = null,
          external_container_id = null, publish_state = ${JSON.stringify(state)}::jsonb
      where id = ${a.cardId} and company_id = ${a.companyId}`
    await deps.enqueue('publish_card', { jobId, companyId: a.companyId, cardId: a.cardId } satisfies PublishCardData, { tx })
    return { jobId }
  })
}

/** `none|scheduled|failed → scheduled` (`publish_unconfirmed` não: precisa da confirmação de "publicar agora"). */
export async function schedulePublish(
  sql: Sql,
  a: { companyId: string; cardId: string; plannedFor: Date } & JobOrigin,
): Promise<void> {
  const rows = await sql`
    update public.pipeline_card
    set publish_status = 'scheduled', auto_publish = true, planned_for = ${a.plannedFor.toISOString()},
        publish_requested_by = ${a.createdBy}, publish_requested_at = now(),
        publish_error = null, publish_error_code = null
    where id = ${a.cardId} and company_id = ${a.companyId}
      and publish_status in ('none', 'scheduled', 'failed')
      and publish_error_code is distinct from 'publish_unconfirmed'
    returning id`
  if (rows.length === 0) {
    const [c] = await sql<{ publish_error_code: string | null }[]>`
      select publish_error_code from public.pipeline_card where id = ${a.cardId} and company_id = ${a.companyId}`
    throw new PublishStateError(c?.publish_error_code === 'publish_unconfirmed' ? 'unconfirmed' : 'wrong_state')
  }
}

/** `scheduled|failed → none`. */
export async function cancelPublish(sql: Sql, a: { companyId: string; cardId: string }): Promise<void> {
  const rows = await sql`
    update public.pipeline_card
    set publish_status = 'none', auto_publish = false, publish_error = null, publish_error_code = null
    where id = ${a.cardId} and company_id = ${a.companyId} and publish_status in ('scheduled', 'failed')
    returning id`
  if (rows.length === 0) throw new PublishStateError('wrong_state')
}

/**
 * Falha definitiva: só grava se o card ainda está `publishing` (e, com `jobId`,
 * se é dele). Devolve se gravou.
 */
export async function markPublishFailed(
  sql: Sql,
  a: { cardId: string; jobId: string | null; code: PublishErrorCode; message: string },
): Promise<boolean> {
  const byJob = a.jobId ? sql`and publish_job_id = ${a.jobId}` : sql``
  const rows = await sql`
    update public.pipeline_card
    set publish_status = 'failed', auto_publish = false, publish_error_code = ${a.code},
        publish_error = ${a.message.slice(0, 1000)}, publish_lease_until = null
    where id = ${a.cardId} and publish_status = 'publishing' ${byJob}
    returning id`
  return rows.length > 0
}

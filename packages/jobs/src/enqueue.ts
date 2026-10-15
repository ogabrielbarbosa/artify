import type { JobDeps, JobOrigin } from './deps.js'
import type { AccountJobData } from './handlers/ingest-account.js'
import type { AnalyzeUrlData } from './handlers/analyze-url.js'
import type { QueueName } from './queues.js'
import type { JobKind } from './store/jobs.js'

export type EnqueueDeps = Pick<JobDeps, 'sql' | 'enqueue'>

/**
 * Conexão privilegiada: grava a linha de `job` (status `queued`) e envia para a
 * fila de mesmo nome numa transação só. Se o envio falha, o job não fica órfão.
 * SQL cru porque o drizzle não roda sobre a transação do postgres.js, que é a
 * que o pg-boss recebe; só o id volta, então não há ambiguidade de data.
 */
export async function enqueueJob(
  deps: EnqueueDeps,
  // Só kinds que já têm fila: um kind novo no banco não vira envio sem a fila.
  job: { companyId: string; kind: Extract<JobKind, QueueName>; accountId?: string } & JobOrigin,
  payload: (jobId: string) => object,
): Promise<{ jobId: string }> {
  return deps.sql.begin(async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      insert into public.job (company_id, kind, account_id, origin, origin_detail, created_by)
      values (${job.companyId}, ${job.kind}, ${job.accountId ?? null}, ${job.origin}, ${job.originDetail}, ${job.createdBy})
      returning id
    `
    const jobId = row!.id
    await deps.enqueue(job.kind, payload(jobId), { tx })
    return { jobId }
  })
}

export function enqueueIngest(
  deps: EnqueueDeps,
  a: { companyId: string; accountId: string } & JobOrigin,
): Promise<{ jobId: string }> {
  return enqueueJob(deps, { ...a, kind: 'ingest_account' }, (jobId): AccountJobData => ({
    accountId: a.accountId,
    companyId: a.companyId,
    jobId,
  }))
}

export function enqueueSync(
  deps: EnqueueDeps,
  a: { companyId: string; accountId: string } & JobOrigin,
): Promise<{ jobId: string }> {
  return enqueueJob(deps, { ...a, kind: 'sync_account' }, (jobId): AccountJobData => ({
    accountId: a.accountId,
    companyId: a.companyId,
    jobId,
  }))
}

export function enqueueAnalyzeUrl(
  deps: EnqueueDeps,
  a: { companyId: string; url: string } & JobOrigin,
): Promise<{ jobId: string }> {
  const { url, ...job } = a
  return enqueueJob(deps, { ...job, kind: 'analyze_url' }, (jobId): AnalyzeUrlData => ({
    companyId: a.companyId,
    jobId,
    url,
    origin: a.origin,
    originDetail: a.originDetail,
    createdBy: a.createdBy,
  }))
}

export function enqueueRedditSync(deps: EnqueueDeps, a: { companyId: string } & JobOrigin): Promise<{ jobId: string }> {
  return enqueueJob(deps, { ...a, kind: 'sync_reddit' }, (jobId) => ({ companyId: a.companyId, jobId }))
}

/**
 * As quatro `enqueue*` ligadas a uma conexão e a uma fila. Tem a forma do
 * `JobsPort` do `@repo/core`, que este pacote não importa: quem liga os dois
 * (`apps/api`, `apps/mcp`) passa o resultado onde o core pede `JobsPort`, e o
 * TypeScript confere a forma ali.
 */
export function createJobsPort(deps: EnqueueDeps) {
  return {
    enqueueIngest: (a: Parameters<typeof enqueueIngest>[1]) => enqueueIngest(deps, a),
    enqueueSync: (a: Parameters<typeof enqueueSync>[1]) => enqueueSync(deps, a),
    enqueueAnalyzeUrl: (a: Parameters<typeof enqueueAnalyzeUrl>[1]) => enqueueAnalyzeUrl(deps, a),
    enqueueRedditSync: (a: Parameters<typeof enqueueRedditSync>[1]) => enqueueRedditSync(deps, a),
  }
}

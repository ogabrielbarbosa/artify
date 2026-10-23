import type { Platform, TxSql } from '@repo/db'
import type { JobDeps, JobOrigin } from './deps.js'
import type { AccountJobData } from './handlers/ingest-account.js'
import type { AnalyzeUrlData } from './handlers/analyze-url.js'
import type { ResearchJobData } from './handlers/research.js'
import type { ReanalyzePostData } from './handlers/reanalyze-post.js'
import type { VoiceGuideJobData } from './handlers/voice-guide.js'
import type { QueueName } from './queues.js'
import type { JobKind } from './store/jobs.js'
import { disconnectConnection } from './connections/store.js'
import { cancelPublish, requestPublish, schedulePublish } from './publishing/transitions.js'

export type EnqueueDeps = Pick<JobDeps, 'sql' | 'enqueue'>

/**
 * Conexão privilegiada: grava a linha de `job` (status `queued`) e envia para a
 * fila de mesmo nome numa transação só. Se o envio falha, o job não fica órfão.
 * SQL cru porque o drizzle não roda sobre a transação do postgres.js, que é a
 * que o pg-boss recebe; só o id volta, então não há ambiguidade de data.
 */
export async function enqueueJob(
  deps: EnqueueDeps,
  job: QueuedJob,
  payload: (jobId: string) => object,
): Promise<{ jobId: string }> {
  return deps.sql.begin((tx) => insertAndSend(deps, tx, job, payload))
}

// Só kinds que já têm fila: um kind novo no banco não vira envio sem a fila.
type QueuedJob = { companyId: string; kind: Extract<JobKind, QueueName>; accountId?: string } & JobOrigin

async function insertAndSend(
  deps: EnqueueDeps,
  tx: TxSql,
  job: QueuedJob,
  payload: (jobId: string) => object,
): Promise<{ jobId: string }> {
  const [row] = await tx<{ id: string }[]>`
    insert into public.job (company_id, kind, account_id, origin, origin_detail, created_by)
    values (${job.companyId}, ${job.kind}, ${job.accountId ?? null}, ${job.origin}, ${job.originDetail}, ${job.createdBy})
    returning id
  `
  const jobId = row!.id
  await deps.enqueue(job.kind, payload(jobId), { tx })
  return { jobId }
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

export function enqueueSyncProfile(
  deps: EnqueueDeps,
  a: { companyId: string; accountId: string } & JobOrigin,
): Promise<{ jobId: string }> {
  return enqueueJob(deps, { ...a, kind: 'sync_profile' }, (jobId): AccountJobData => ({
    accountId: a.accountId,
    companyId: a.companyId,
    jobId,
  }))
}

export function enqueueAnalyzeUrl(
  deps: EnqueueDeps,
  a: { companyId: string; platform: Platform; url: string } & JobOrigin,
): Promise<{ jobId: string }> {
  const { url, platform, ...job } = a
  return enqueueJob(deps, { ...job, kind: 'analyze_url' }, (jobId): AnalyzeUrlData => ({
    companyId: a.companyId,
    jobId,
    url,
    platform,
    origin: a.origin,
    originDetail: a.originDetail,
    createdBy: a.createdBy,
  }))
}

export function enqueueResearch(deps: EnqueueDeps, a: { companyId: string } & JobOrigin): Promise<{ jobId: string }> {
  return enqueueJob(deps, { ...a, kind: 'research_day' }, (jobId): ResearchJobData => ({
    companyId: a.companyId,
    jobId,
    origin: a.origin,
    originDetail: a.originDetail,
    createdBy: a.createdBy,
  }))
}

/**
 * Reanálise de um post: marca `analysis_status = 'pending'` (zera o erro),
 * grava o job `reanalyze_post` com a conta do post e envia, tudo na mesma
 * transação. Post que não é da company lança (o `core` já conferiu pela RLS).
 */
export function enqueueReanalyze(
  deps: EnqueueDeps,
  a: { companyId: string; postId: string } & JobOrigin,
): Promise<{ jobId: string }> {
  const { postId, ...job } = a
  return deps.sql.begin(async (tx) => {
    const [post] = await tx<{ account_id: string }[]>`
      update public.post set analysis_status = 'pending', analysis_error = null
      where id = ${postId} and company_id = ${a.companyId}
      returning account_id
    `
    if (!post) throw new Error(`enqueueReanalyze: post ${postId} não existe na company ${a.companyId}`)
    return insertAndSend(deps, tx, { ...job, kind: 'reanalyze_post', accountId: post.account_id }, (jobId) => ({
      companyId: a.companyId,
      jobId,
      postId,
    }) satisfies ReanalyzePostData)
  })
}

/** B — "Gerar de novo" o guia de voz: job `voice_guide` com origem, forçado (sem espera nem gatilho). */
export function enqueueVoiceGuide(deps: EnqueueDeps, a: { companyId: string } & JobOrigin): Promise<{ jobId: string }> {
  return enqueueJob(deps, { ...a, kind: 'voice_guide' }, (jobId): VoiceGuideJobData => ({
    companyId: a.companyId,
    jobId,
    force: true,
  }))
}

/**
 * As `enqueue*` ligadas a uma conexão e a uma fila. Tem a forma do
 * `JobsPort` do `@repo/core`, que este pacote não importa: quem liga os dois
 * (`apps/api`, `apps/mcp`) passa o resultado onde o core pede `JobsPort`, e o
 * TypeScript confere a forma ali.
 */
export function createJobsPort(deps: EnqueueDeps) {
  return {
    enqueueIngest: (a: Parameters<typeof enqueueIngest>[1]) => enqueueIngest(deps, a),
    enqueueSync: (a: Parameters<typeof enqueueSync>[1]) => enqueueSync(deps, a),
    enqueueSyncProfile: (a: Parameters<typeof enqueueSyncProfile>[1]) => enqueueSyncProfile(deps, a),
    enqueueAnalyzeUrl: (a: Parameters<typeof enqueueAnalyzeUrl>[1]) => enqueueAnalyzeUrl(deps, a),
    enqueueResearch: (a: Parameters<typeof enqueueResearch>[1]) => enqueueResearch(deps, a),
    enqueueReanalyze: (a: Parameters<typeof enqueueReanalyze>[1]) => enqueueReanalyze(deps, a),
    enqueueVoiceGuide: (a: Parameters<typeof enqueueVoiceGuide>[1]) => enqueueVoiceGuide(deps, a),
    // D — conexão oficial e publicação
    disconnectPlatform: (a: { companyId: string; platform: Platform } & JobOrigin) =>
      disconnectConnection(deps.sql, { companyId: a.companyId, platform: a.platform, by: a.createdBy, reason: 'user' }),
    requestPublish: (a: Parameters<typeof requestPublish>[1]) => requestPublish(deps, a),
    schedulePublish: (a: Parameters<typeof schedulePublish>[1]) => schedulePublish(deps.sql, a),
    cancelPublish: (a: Parameters<typeof cancelPublish>[1]) => cancelPublish(deps.sql, a),
  }
}

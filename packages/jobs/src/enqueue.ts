import type { Platform, TxSql } from '@repo/db'
import type { JobDeps, JobOrigin } from './deps.js'
import type { AccountJobData } from './handlers/ingest-account.js'
import type { AnalyzeUrlData } from './handlers/analyze-url.js'
import type { ResearchJobData } from './handlers/research.js'
import type { ReanalyzePostData } from './handlers/reanalyze-post.js'
import type { VoiceGuideJobData } from './handlers/voice-guide.js'
import type { CollectCommentsData } from './handlers/collect-comments.js'
import type { CarouselDesign } from '@repo/render/hash'
import type { RenderCarouselData } from './handlers/render-carousel.js'
import type { CollectKnowledgeData } from './handlers/collect-knowledge.js'
import type { CanvasImageData } from './handlers/canvas-image.js'
import type { QueueName } from './queues.js'
import type { JobKind } from './store/jobs.js'
import { attachConnectionAccount, disconnectConnection } from './connections/store.js'
import { cancelPublish, requestPublish, schedulePublish } from './publishing/transitions.js'
import { cancelJob } from './cancel.js'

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
type QueuedJob = { companyId: string; kind: Extract<JobKind, QueueName>; accountId?: string; cardId?: string } & JobOrigin

async function insertAndSend(
  deps: EnqueueDeps,
  tx: TxSql,
  job: QueuedJob,
  payload: (jobId: string) => object,
): Promise<{ jobId: string }> {
  const [row] = await tx<{ id: string }[]>`
    insert into public.job (company_id, kind, account_id, card_id, origin, origin_detail, created_by)
    values (${job.companyId}, ${job.kind}, ${job.accountId ?? null}, ${job.cardId ?? null}, ${job.origin}, ${job.originDetail}, ${job.createdBy})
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

// E — comentários e carrossel

/**
 * Como `enqueueJob`, mas um índice único parcial garante um job ativo só
 * (`queued`/`running`) por conta ou card: na violação (clique duplo, duas
 * abas), devolve o job que já está na fila com `existing: true`.
 */
async function enqueueDeduped(
  deps: EnqueueDeps,
  job: QueuedJob,
  constraint: string,
  findActive: () => Promise<string | undefined>,
  payload: (jobId: string) => object,
): Promise<{ jobId: string; existing: boolean }> {
  const active = await findActive()
  if (active) return { jobId: active, existing: true }
  try {
    const { jobId } = await enqueueJob(deps, job, payload)
    return { jobId, existing: false }
  } catch (err) {
    if (uniqueConstraintOf(err) !== constraint) throw err
    const again = await findActive()
    if (!again) throw err
    return { jobId: again, existing: true }
  }
}

function uniqueConstraintOf(err: unknown): string | undefined {
  for (let e: unknown = err; e && typeof e === 'object'; e = (e as { cause?: unknown }).cause) {
    const o = e as { code?: unknown; constraint_name?: unknown }
    if (o.code === '23505') return typeof o.constraint_name === 'string' ? o.constraint_name : undefined
  }
  return undefined
}

/** `collect_comments` da conta (um ativo por conta). */
export function enqueueCollectComments(
  deps: EnqueueDeps,
  a: { companyId: string; accountId: string } & JobOrigin,
): Promise<{ jobId: string; existing: boolean }> {
  return enqueueDeduped(
    deps,
    { ...a, kind: 'collect_comments' },
    'job_collect_comments_active_key',
    async () => {
      const [r] = await deps.sql<{ id: string }[]>`
        select id from public.job where account_id = ${a.accountId} and kind = 'collect_comments'
          and status in ('queued', 'running') limit 1`
      return r?.id
    },
    (jobId): CollectCommentsData => ({ jobId, companyId: a.companyId, accountId: a.accountId }),
  )
}

/** `render_carousel` do card (um ativo por card; grava `job.card_id`). */
export function enqueueRenderCarousel(
  deps: EnqueueDeps,
  a: { companyId: string; cardId: string; design: CarouselDesign; replace?: boolean } & JobOrigin,
): Promise<{ jobId: string; existing: boolean }> {
  const { design, replace, ...rest } = a
  return enqueueDeduped(
    deps,
    { ...rest, kind: 'render_carousel' },
    'job_render_carousel_active_key',
    async () => {
      const [r] = await deps.sql<{ id: string }[]>`
        select id from public.job where card_id = ${a.cardId} and kind = 'render_carousel'
          and status in ('queued', 'running') limit 1`
      return r?.id
    },
    (jobId): RenderCarouselData => ({
      jobId,
      companyId: a.companyId,
      cardId: a.cardId,
      design,
      replace: replace ?? false,
    }),
  )
}

/**
 * As `enqueue*` ligadas a uma conexão e a uma fila. Tem a forma do
 * `JobsPort` do `@repo/core`, que este pacote não importa: quem liga os dois
 * (`apps/api`, `apps/mcp`) passa o resultado onde o core pede `JobsPort`, e o
 * TypeScript confere a forma ali.
 */
/** LinkedIn conectado sem conta: acha o perfil em segundo plano (sem linha em `job`; um por conexão). */
export async function enqueueMatchLinkedIn(deps: EnqueueDeps, a: { companyId: string; connectionId: string }): Promise<void> {
  await deps.enqueue('match_linkedin_profile', { companyId: a.companyId, connectionId: a.connectionId })
}

/**
 * Base de conhecimento: grava o job `collect_knowledge`, liga ao item (`job_id`; só item `processing`
 * da company) e envia, numa transação. Item que não está esperando lança (o `core` já conferiu).
 */
export function enqueueCollectKnowledge(
  deps: EnqueueDeps,
  a: { companyId: string; itemId: string } & JobOrigin,
): Promise<{ jobId: string }> {
  const { itemId, ...job } = a
  return deps.sql.begin(async (tx) => {
    const { jobId } = await insertAndSend(deps, tx, { ...job, kind: 'collect_knowledge' }, (id): CollectKnowledgeData => ({
      companyId: a.companyId,
      jobId: id,
      itemId,
    }))
    const linked = await tx`
      update public.knowledge_item set job_id = ${jobId}
      where id = ${itemId} and company_id = ${a.companyId} and status = 'processing' returning id`
    if (linked.length === 0) throw new Error(`enqueueCollectKnowledge: item ${itemId} não está esperando na company ${a.companyId}`)
    return { jobId }
  })
}

/** Canva com imagens: grava o job `canvas_image` (com `card_id`: a cota e o `get_job` contam por ele) e envia. */
export function enqueueCanvasImage(
  deps: EnqueueDeps,
  a: Omit<CanvasImageData, 'jobId'> & JobOrigin,
): Promise<{ jobId: string }> {
  const { origin, originDetail, createdBy, ...req } = a
  return enqueueJob(
    deps,
    { companyId: a.companyId, cardId: a.cardId, kind: 'canvas_image', origin, originDetail, createdBy },
    (jobId): CanvasImageData => ({
      companyId: req.companyId,
      jobId,
      cardId: req.cardId,
      pageId: req.pageId,
      elementId: req.elementId,
      target: req.target,
      pending: req.pending,
      mode: req.mode,
      ...(req.url !== undefined ? { url: req.url } : {}),
      ...(req.prompt !== undefined ? { prompt: req.prompt } : {}),
      aspect: req.aspect,
    }),
  )
}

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
    // E — comentários e carrossel
    enqueueCollectComments: (a: Parameters<typeof enqueueCollectComments>[1]) => enqueueCollectComments(deps, a),
    enqueueRenderCarousel: (a: Parameters<typeof enqueueRenderCarousel>[1]) => enqueueRenderCarousel(deps, a),
    // I — coletas
    cancelJob: (a: { jobId: string; canceledBy: string | null }) => cancelJob(deps.sql, a),
    // LinkedIn só com o botão
    enqueueMatchLinkedIn: (a: { companyId: string; connectionId: string }) => enqueueMatchLinkedIn(deps, a),
    attachConnectionAccount: (a: { companyId: string; platform: Platform; accountId: string }) =>
      attachConnectionAccount(deps.sql, a),
    // Base de conhecimento
    enqueueCollectKnowledge: (a: Parameters<typeof enqueueCollectKnowledge>[1]) => enqueueCollectKnowledge(deps, a),
    // Canva com imagens
    enqueueCanvasImage: (a: Parameters<typeof enqueueCanvasImage>[1]) => enqueueCanvasImage(deps, a),
  }
}

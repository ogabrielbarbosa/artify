import { PgBoss, type Db, type Job, type JobWithMetadata, type Queue, type SendOptions } from 'pg-boss'
import type { TxSql } from '@repo/db'
import {
  CANVAS_IMAGE_CONCURRENCY,
  CANVAS_IMAGE_EXPIRE_SECONDS,
  ANALYZE_CONCURRENCY,
  ANALYZE_EXPIRE_SECONDS,
  ANALYZE_HEARTBEAT_SECONDS,
  APIFY_QUEUE_EXPIRE_SECONDS,
  BRIEF_EXPIRE_SECONDS,
  CARD_MEDIA_CLEANUP_CRON,
  CAROUSEL_PHOTO_CLEANUP_CRON,
  CRON_TZ,
  DAILY_COMMENTS_CRON,
  DAILY_PROFILES_CRON,
  DAILY_RESEARCH_CRON,
  DAILY_SYNC_CRON,
  JOB_RETRY_LIMIT,
  PUBLISH_DUE_CRON,
  PUBLISH_EXPIRE_SECONDS,
  PUBLISH_HEARTBEAT_SECONDS,
  PUBLISH_RETRY_LIMIT,
  REFRESH_CONNECTIONS_CRON,
  RENDER_EXPIRE_SECONDS,
  RETRY_DELAY_MAX_SECONDS,
  RETRY_DELAY_SECONDS,
  WEEKLY_BRIEF_CRON,
  VOICE_GUIDE_DEBOUNCE_S,
  JOB_ITEM_CLEANUP_CRON,
} from './config.js'
import { cleanupJobItems } from './handlers/job-item-cleanup.js'
import { cleanupCarouselPhotos } from './handlers/carousel-photo-cleanup.js'
// C2 — métricas oficiais do Instagram
import {
  OFFICIAL_INSIGHTS_CONCURRENCY,
  OFFICIAL_INSIGHTS_CRON,
  OFFICIAL_INSIGHTS_EXPIRE_SECONDS,
} from './config.js'
import { dailyOfficialInsights } from './handlers/daily.js'
import { officialInsights, type OfficialInsightsData } from './handlers/official-insights.js'
import { refreshConnections } from './connections/refresh.js'
import { matchLinkedInProfile, type MatchLinkedInData } from './connections/match-linkedin.js'
import { runWithUsageContext } from './usage/context.js'
import { cleanupCardActivity, cleanupCardMedia } from './handlers/card-media-cleanup.js'
import { publishCard } from './publishing/publish-card.js'
import { publishDue } from './publishing/publish-due.js'
import { markPublishFailed, type PublishCardData } from './publishing/transitions.js'
import type { AnalyzePostData, Enqueue, JobDeps } from './deps.js'
import { analyzePost, markAnalysisFailed } from './handlers/analyze-post.js'
import { analyzeUrl, type AnalyzeUrlData } from './handlers/analyze-url.js'
import { dailyComments, dailyProfiles, dailySync } from './handlers/daily.js'
import { embedHookLibrary } from './handlers/hook-library.js'
import { ingestAccount, type AccountJobData } from './handlers/ingest-account.js'
import { reanalyzePost, type ReanalyzePostData } from './handlers/reanalyze-post.js'
import { dailyResearch, researchDay, type ResearchJobData } from './handlers/research.js'
import { syncAccount } from './handlers/sync-account.js'
import { syncProfile } from './handlers/sync-profile.js'
import { weeklyBrief, weeklyBriefCompany, type WeeklyBriefData } from './handlers/weekly-brief.js'
import { voiceGuide, type VoiceGuideJobData } from './handlers/voice-guide.js'
import { collectComments, type CollectCommentsData } from './handlers/collect-comments.js'
import { renderCarousel, type RenderCarouselData } from './handlers/render-carousel.js'
import { collectKnowledge, type CollectKnowledgeData } from './handlers/collect-knowledge.js'
import { canvasImage, clearCanvasImagePending, type CanvasImageData } from './handlers/canvas-image.js'
import { cleanupKnowledgeFiles } from './handlers/knowledge-cleanup.js'
import { QUEUES, type QueueName } from './queues.js'
import { failJob } from './store/jobs.js'

export { QUEUES, type QueueName }

/**
 * `max` é o tamanho do pool do pg-boss (env `BOSS_POOL_MAX` na api). A URL tem
 * de ser conexão direta ou session pooler: o pg-boss usa LISTEN/NOTIFY e
 * advisory locks, que o transaction pooler não mantém.
 * `sendOnly` é para quem só enfileira em função serverless (Vercel): sem
 * manutenção, sem agendamento e sem migração do schema, que ficam com o
 * processo dos workers.
 */
export function createBoss(
  databaseUrl: string,
  opts: { schema?: string; max?: number; sendOnly?: boolean } = {},
): PgBoss {
  return new PgBoss({
    connectionString: databaseUrl,
    schema: opts.schema ?? 'pgboss',
    ...(opts.max === undefined ? {} : { max: opts.max }),
    ...(opts.sendOnly ? { supervise: false, schedule: false, migrate: false } : {}),
  })
}

/** 3 tentativas no total, a 1ª retentativa após 1 min, dobrando até 15 min. */
const retries = {
  retryLimit: JOB_RETRY_LIMIT,
  retryBackoff: true,
  retryDelay: RETRY_DELAY_SECONDS,
  retryDelayMax: RETRY_DELAY_MAX_SECONDS,
} as const
const apify = { ...retries, expireInSeconds: APIFY_QUEUE_EXPIRE_SECONDS } as const

/** Filas que têm linha em `job`: esgotadas as tentativas, `job_failed` fecha o job como `failed`. */
const JOB_QUEUES = [
  'ingest_account',
  'sync_account',
  'analyze_url',
  'research_day',
  'reanalyze_post',
  'sync_profile',
  // E — comentários e carrossel
  'collect_comments',
  // Base de conhecimento
  'collect_knowledge',
] as const satisfies QueueName[]

/**
 * Configuração de cada fila. As dead letters vêm primeiro: o pg-boss exige que
 * existam antes da fila que aponta para elas. `analyze_post` é `exclusive`: com
 * o `singletonKey` `${jobId}:${postId}`, o retry de uma ingestão não enfileira
 * de novo um post que ainda está na fila ou rodando.
 */
const QUEUE_CONFIG: [QueueName, Omit<Queue, 'name'>][] = [
  ['analyze_post_failed', retries],
  ['job_failed', retries],
  ...JOB_QUEUES.map((name): [QueueName, Omit<Queue, 'name'>] => [name, { ...apify, deadLetter: 'job_failed' }]),
  [
    'analyze_post',
    {
      ...retries,
      policy: 'exclusive',
      deadLetter: 'analyze_post_failed',
      expireInSeconds: ANALYZE_EXPIRE_SECONDS,
      // O `work()` do pg-boss manda o heartbeat sozinho enquanto o handler roda.
      heartbeatSeconds: ANALYZE_HEARTBEAT_SECONDS,
    },
  ],
  ['daily_sync', retries],
  ['daily_research', retries],
  ['daily_profiles', retries],
  // Um só na fila ou rodando: cada subida dos workers enfileira, e o que já está lá basta.
  ['embed_hooks', { ...retries, policy: 'singleton' }],
  // A — ciclo de aprendizado: sem linha em `job` nem dead letter; com `exclusive`, um por company na fila ou rodando.
  ['weekly_brief', retries],
  ['weekly_brief_company', { ...retries, policy: 'exclusive', expireInSeconds: BRIEF_EXPIRE_SECONDS }],
  // B — guia de voz: um na fila e um rodando por company (`singletonKey`); esgotou, `job_failed` fecha o job manual.
  ['voice_guide', { ...retries, policy: 'stately', deadLetter: 'job_failed' }],
  // D — conexão oficial e publicação. `publish_card` é exclusiva por card (`singletonKey = cardId`).
  [
    'publish_card',
    {
      ...retries,
      retryLimit: PUBLISH_RETRY_LIMIT,
      policy: 'exclusive',
      deadLetter: 'job_failed',
      expireInSeconds: PUBLISH_EXPIRE_SECONDS,
      heartbeatSeconds: PUBLISH_HEARTBEAT_SECONDS,
    },
  ],
  ['publish_due', { ...retries, policy: 'singleton' }],
  ['refresh_connections', { ...retries, policy: 'singleton' }],
  ['card_media_cleanup', { ...retries, policy: 'singleton' }],
  // E — comentários e carrossel
  ['daily_comments', { ...retries, policy: 'singleton' }],
  // C2 — métricas oficiais: sem linha em `job` nem dead letter; um por conta na fila ou rodando (`singletonKey = accountId`).
  ['daily_official_insights', retries],
  ['official_insights', { ...retries, policy: 'exclusive', expireInSeconds: OFFICIAL_INSIGHTS_EXPIRE_SECONDS }],
  ['render_carousel', { ...retries, expireInSeconds: RENDER_EXPIRE_SECONDS, deadLetter: 'job_failed' }],
  // I — coletas: limpeza diária dos itens brutos.
  ['job_item_cleanup', { ...retries, policy: 'singleton' }],
  // I — carrossel: fotos de envio não concluído.
  ['carousel_photo_cleanup', { ...retries, policy: 'singleton' }],
  // LinkedIn só com o botão: sem linha em `job`; uma busca por conexão na fila ou rodando (`singletonKey`).
  ['match_linkedin_profile', { ...apify, policy: 'exclusive' }],
  // Canva com imagens: esgotou, `job_failed` fecha o job.
  ['canvas_image', { ...retries, retryLimit: 2, expireInSeconds: CANVAS_IMAGE_EXPIRE_SECONDS, deadLetter: 'job_failed' }],
]

/**
 * Cria todas as filas de `QUEUES` e aplica a configuração do código às que já
 * existiam (o `createQueue` não mexe em fila existente). A política não muda
 * depois de criada; fila sem dead letter ou heartbeat na config tem o dela
 * removido. A api chama mesmo sem workers, para poder enfileirar.
 */
export async function createQueues(boss: PgBoss): Promise<void> {
  for (const [name, config] of QUEUE_CONFIG) {
    await boss.createQueue(name, config)
    const { policy: _policy, ...update } = config
    await boss.updateQueue(name, {
      expireInSeconds: 900, // padrão do pg-boss: fila sem valor próprio volta a ele
      ...update,
      deadLetter: update.deadLetter ?? null,
      heartbeatSeconds: update.heartbeatSeconds ?? null,
    })
  }
}

/**
 * Adaptador do pg-boss sobre a transação crua do postgres.js: o envio commita
 * junto com ela. `Date` vira ISO 8601 antes de ir ao `unsafe`: sem tipo
 * declarado, o postgres.js não garante a serialização de `Date` em parâmetro
 * cru, e o ISO com fuso é lido igual por `timestamptz`. (O `send` do pg-boss
 * já serializa as opções do job em JSON; isto cobre o resto.)
 */
export function txDb(tx: TxSql): Db {
  return {
    async executeSql(text, values) {
      const params = (values ?? []).map((v) => (v instanceof Date ? v.toISOString() : v))
      const rows = await tx.unsafe(text, params as never[])
      return { rows: [...rows] }
    },
  }
}

/**
 * `Enqueue` de produção. `analyze_post` leva `singletonKey` `${jobId}:${postId}` (ou só `postId` sem job).
 * `voice_guide` automático leva `singletonKey = companyId` e espera `VOICE_GUIDE_DEBOUNCE_S` (a coleta de
 * 50 posts vira um job só); o forçado ("Gerar de novo") leva `manual:${companyId}` e não espera.
 */
export function bossEnqueue(boss: PgBoss): Enqueue {
  return async (queue, data, opts = {}) => {
    const options: SendOptions = {}
    if (opts.tx) options.db = txDb(opts.tx)
    if (queue === 'analyze_post') {
      const d = data as AnalyzePostData
      options.singletonKey = d.jobId ? `${d.jobId}:${d.postId}` : d.postId
    }
    // A — ciclo de aprendizado: um brief semanal por company.
    if (queue === 'weekly_brief_company') options.singletonKey = (data as WeeklyBriefData).companyId
    let startAfter = opts.startAfterSeconds
    if (queue === 'voice_guide') {
      const d = data as VoiceGuideJobData
      options.singletonKey = d.force ? `manual:${d.companyId}` : d.companyId
      startAfter ??= d.force ? undefined : VOICE_GUIDE_DEBOUNCE_S
    }
    if (startAfter) options.startAfter = startAfter
    // D: um card na fila ou publicando por vez (fila `exclusive`).
    if (queue === 'publish_card') options.singletonKey = (data as { cardId: string }).cardId
    // C2: um por conta na fila ou rodando (o "mesmo dia" o handler confere).
    if (queue === 'official_insights') options.singletonKey = (data as OfficialInsightsData).accountId
    if (queue === 'match_linkedin_profile') options.singletonKey = (data as MatchLinkedInData).connectionId
    await boss.send(queue, data, options)
  }
}

/** Mensagem do erro que esgotou as tentativas, como o pg-boss guardou no job original. */
function sourceError(job: JobWithMetadata<unknown>): string {
  const out = job.sourceOutput as { message?: unknown } | null
  return typeof out?.message === 'string' ? out.message : 'unknown'
}

/** Um por vez, cada um no contexto de custo do próprio job (o que o Gemini e o Apify cobrarem é dele). */
function each<T>(fn: (job: Job<T>) => Promise<void>) {
  return async (jobs: Job<T>[]) => {
    for (const job of jobs) await runWithUsageContext(job, () => fn(job))
  }
}

/** Cria as filas e liga cada uma ao seu handler, com o `JobDeps` de produção. */
export async function registerWorkers(boss: PgBoss, deps: JobDeps): Promise<void> {
  await createQueues(boss)

  // Coletas: pausadas, o job fecha como `collection_paused` sem rodar (e sem retry).
  const collect = <T>(fn: (job: Job<T>) => Promise<void>) =>
    each<T>(async (job) => {
      if (!deps.collectionPaused) return fn(job)
      const jobId = (job.data as { jobId?: string } | null)?.jobId
      if (jobId) await failJob(deps.sql, jobId, 'collection_paused')
    })

  await boss.work<AccountJobData>('ingest_account', collect((j) => ingestAccount(deps, j.data)))
  await boss.work<AccountJobData>('sync_account', collect((j) => syncAccount(deps, j.data)))
  await boss.work<AnalyzeUrlData>('analyze_url', collect((j) => analyzeUrl(deps, j.data)))
  await boss.work<ResearchJobData>('research_day', collect((j) => researchDay(deps, j.data)))
  await boss.work<ReanalyzePostData>('reanalyze_post', each((j) => reanalyzePost(deps, j.data)))
  await boss.work<AccountJobData>('sync_profile', collect((j) => syncProfile(deps, j.data)))
  await boss.work<AnalyzePostData>(
    'analyze_post',
    { localConcurrency: ANALYZE_CONCURRENCY },
    each((j) => analyzePost(deps, j.data)),
  )
  await boss.work('daily_sync', collect(() => dailySync(deps)))
  await boss.work('daily_research', collect(() => dailyResearch(deps)))
  await boss.work('daily_profiles', collect(() => dailyProfiles(deps)))
  await boss.work('embed_hooks', each(async () => void (await embedHookLibrary(deps))))
  // A — ciclo de aprendizado
  await boss.work('weekly_brief', each(() => weeklyBrief(deps)))
  await boss.work<WeeklyBriefData>('weekly_brief_company', each((j) => weeklyBriefCompany(deps, j.data)))
  await boss.work<VoiceGuideJobData>('voice_guide', each(async (j) => void (await voiceGuide(deps, j.data))))
  // D — conexão oficial e publicação. `publish_card` sobe sempre (sem config, o handler falha `not_configured`).
  await boss.work<PublishCardData>('publish_card', each((j) => publishCard(deps, j.data)))
  await boss.work('publish_due', each(async () => void (await publishDue(deps))))
  await boss.work('refresh_connections', each(async () => void (await refreshConnections(deps))))
  await boss.work(
    'card_media_cleanup',
    each(async () => {
      await cleanupCardMedia(deps)
      await cleanupCardActivity(deps)
      await cleanupKnowledgeFiles(deps)
    }),
  )
  // C2 — métricas oficiais do Instagram
  await boss.work('daily_official_insights', collect(async () => void (await dailyOfficialInsights(deps))))
  await boss.work<OfficialInsightsData>(
    'official_insights',
    { localConcurrency: OFFICIAL_INSIGHTS_CONCURRENCY },
    collect(async (j) => void (await officialInsights(deps, j.data))),
  )
  // E — comentários e carrossel
  await boss.work<CollectCommentsData>('collect_comments', collect((j) => collectComments(deps, j.data)))
  await boss.work('daily_comments', collect(async () => void (await dailyComments(deps))))
  await boss.work<RenderCarouselData>('render_carousel', { localConcurrency: 1 }, each((j) => renderCarousel(deps, j.data)))
  // I — coletas
  await boss.work('job_item_cleanup', each(async () => void (await cleanupJobItems(deps))))
  await boss.work('carousel_photo_cleanup', each(async () => void (await cleanupCarouselPhotos(deps))))
  // LinkedIn só com o botão
  await boss.work<MatchLinkedInData>('match_linkedin_profile', each((j) => matchLinkedInProfile(deps, j.data)))
  // Base de conhecimento
  // Um por vez: um PDF de 50 MB passa de 300 MB em memória na máquina de 1 GB que divide com a api.
  await boss.work<CollectKnowledgeData>('collect_knowledge', { localConcurrency: 1 }, each((j) => collectKnowledge(deps, j.data)))
  // Canva com imagens
  await boss.work<CanvasImageData>(
    'canvas_image',
    { localConcurrency: CANVAS_IMAGE_CONCURRENCY },
    each((j) => canvasImage(deps, j.data)),
  )

  await boss.work<AnalyzePostData, void, { includeMetadata: true }>(
    'analyze_post_failed',
    { includeMetadata: true },
    async (jobs) => {
      for (const j of jobs) await markAnalysisFailed(deps, j.data, `retries_exhausted: ${sourceError(j)}`)
    },
  )
  // Reanálise que esgotou as tentativas (o payload traz `postId`): o post sai do `pending`.
  await boss.work<JobFailedData, void, { includeMetadata: true }>(
    'job_failed',
    { includeMetadata: true },
    async (jobs) => {
      for (const j of jobs) await onJobFailed(deps, j.data, `retries_exhausted: ${sourceError(j)}`, sourceError(j))
    },
  )
}

/**
 * Dead letter `job_failed`: fecha o job como `failed`. Reanálise (o payload traz `postId`) também tira o
 * post do `pending`; publicação (traz `cardId`, D) marca o card `failed` se ainda é dele. Sem `jobId`
 * (o `voice_guide` automático não tem linha de job) não há o que fechar.
 */
type JobFailedData = { jobId?: string; companyId?: string; postId?: string; cardId?: string; itemId?: string; pageId?: string; pending?: string }

export async function onJobFailed(deps: JobDeps, data: JobFailedData, error: string, source = error): Promise<void> {
  const { jobId, companyId, postId, cardId, itemId, pageId, pending } = data
  // Canva com imagens (o payload traz `pending`): o espaço não fica "buscando imagem…" para sempre.
  if (pending && pageId && cardId && companyId && jobId) {
    const [job] = await deps.sql<{ created_by: string | null }[]>`
      select created_by from public.job where id = ${jobId} and company_id = ${companyId}`
    await clearCanvasImagePending(deps, { companyId, cardId, pageId, pending }, job?.created_by ?? null)
  }
  // Base de conhecimento: o item não fica "lendo…" para sempre.
  if (itemId && companyId) {
    await deps.sql`
      update public.knowledge_item set status = 'failed', error = 'download_failed', processed_at = now()
      where id = ${itemId} and company_id = ${companyId} and status = 'processing'`
  }
  if (postId && companyId) await markAnalysisFailed(deps, { postId, companyId, jobId: null }, error)
  if (cardId && jobId) await markPublishFailedFromJob(deps, cardId, jobId, source)
  if (jobId) await failJob(deps.sql, jobId, error)
}

/** `job_failed` de `publish_card`: processando demais vira `processing_timeout`; o resto, `retries_exhausted`. */
export async function markPublishFailedFromJob(deps: Pick<JobDeps, 'sql'>, cardId: string, jobId: string, source: string) {
  const slow = source.includes('still_processing')
  await markPublishFailed(deps.sql, {
    cardId,
    jobId,
    code: slow ? 'processing_timeout' : 'retries_exhausted',
    message: slow
      ? 'A rede demorou demais para processar a mídia; tente de novo'
      : 'A publicação falhou depois de 3 tentativas; tente de novo',
  })
}

const D_CRONS = ['publish_due', 'refresh_connections', 'card_media_cleanup'] as const
// E — comentários: a leitura depende da conexão oficial.
const E_CRONS = ['daily_comments'] as const

/** Rotinas que buscam conteúdo: saem da agenda com as coletas pausadas. */
const COLLECTION_CRONS = ['daily_sync', 'daily_research', 'daily_profiles', 'daily_comments', 'daily_official_insights'] as const

/**
 * Rotinas diárias no fuso de São Paulo. As de D (publicação, renovação de
 * tokens, limpeza da mídia) só com `deps.connections` e `deps.cardMedia`.
 */
export async function scheduleCrons(
  boss: PgBoss,
  deps?: Pick<JobDeps, 'connections' | 'cardMedia' | 'carouselPhotos' | 'collectionPaused'>,
): Promise<void> {
  if (deps?.connections && deps.cardMedia) {
    await boss.schedule('publish_due', PUBLISH_DUE_CRON, null, { tz: CRON_TZ })
    await boss.schedule('refresh_connections', REFRESH_CONNECTIONS_CRON, null, { tz: CRON_TZ })
    await boss.schedule('card_media_cleanup', CARD_MEDIA_CLEANUP_CRON, null, { tz: CRON_TZ })
    console.log('crons de publicação agendados')
  } else {
    for (const name of D_CRONS) {
      try {
        await boss.unschedule(name)
      } catch (err) {
        if (!/not found|does not exist|no such/i.test(String((err as Error)?.message))) throw err
      }
    }
  }
  if (deps?.connections) {
    await boss.schedule('daily_comments', DAILY_COMMENTS_CRON, null, { tz: CRON_TZ })
  } else {
    for (const name of E_CRONS) {
      try {
        await boss.unschedule(name)
      } catch (err) {
        if (!/not found|does not exist|no such/i.test(String((err as Error)?.message))) throw err
      }
    }
  }
  // C2 — métricas oficiais: só com o Instagram oficial configurado.
  if (deps?.connections?.instagram) {
    await boss.schedule('daily_official_insights', OFFICIAL_INSIGHTS_CRON, null, { tz: CRON_TZ })
  } else {
    try {
      await boss.unschedule('daily_official_insights')
    } catch (err) {
      if (!/not found|does not exist|no such/i.test(String((err as Error)?.message))) throw err
    }
  }
  await boss.schedule('daily_sync', DAILY_SYNC_CRON, null, { tz: CRON_TZ })
  await boss.schedule('daily_research', DAILY_RESEARCH_CRON, null, { tz: CRON_TZ })
  await boss.schedule('daily_profiles', DAILY_PROFILES_CRON, null, { tz: CRON_TZ })
  // A — ciclo de aprendizado: brief semanal às segundas 5h.
  await boss.schedule('weekly_brief', WEEKLY_BRIEF_CRON, null, { tz: CRON_TZ })
  // I — coletas: itens brutos saem depois de 30 dias.
  await boss.schedule('job_item_cleanup', JOB_ITEM_CLEANUP_CRON, null, { tz: CRON_TZ })
  // I — carrossel: só com o bucket das fotos configurado.
  if (deps?.carouselPhotos) {
    await boss.schedule('carousel_photo_cleanup', CAROUSEL_PHOTO_CLEANUP_CRON, null, { tz: CRON_TZ })
  } else {
    try {
      await boss.unschedule('carousel_photo_cleanup')
    } catch (err) {
      if (!/not found|does not exist|no such/i.test(String((err as Error)?.message))) throw err
    }
  }
  // O sync de subreddits saiu: quem já tinha o cron antigo o perde; sem ele, nada a remover.
  try {
    await boss.unschedule('daily_reddit')
  } catch (err) {
    if (!/not found|does not exist|no such/i.test(String((err as Error)?.message))) throw err
  }
  // Por último: pausar desfaz o que foi agendado acima e o que ficou de uma subida anterior.
  if (deps?.collectionPaused) {
    for (const name of COLLECTION_CRONS) {
      try {
        await boss.unschedule(name)
      } catch (err) {
        if (!/not found|does not exist|no such/i.test(String((err as Error)?.message))) throw err
      }
    }
    console.log('coletas pausadas (COLLECTION_PAUSED)')
  }
  // Biblioteca de hooks: completa os embeddings que faltam (nada a fazer quando já estão todos).
  await boss.send('embed_hooks', null)
}

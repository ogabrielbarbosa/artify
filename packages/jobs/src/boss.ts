import { PgBoss, type Db, type Job, type JobWithMetadata, type Queue, type SendOptions } from 'pg-boss'
import type { TxSql } from '@repo/db'
import { ANALYZE_CONCURRENCY, CRON_TZ, DAILY_REDDIT_CRON, DAILY_SYNC_CRON, JOB_RETRY_LIMIT } from './config.js'
import type { AnalyzePostData, Enqueue, JobDeps } from './deps.js'
import { analyzePost, markAnalysisFailed } from './handlers/analyze-post.js'
import { analyzeUrl, type AnalyzeUrlData } from './handlers/analyze-url.js'
import { dailySync } from './handlers/daily.js'
import { ingestAccount, type AccountJobData } from './handlers/ingest-account.js'
import { dailyReddit, syncReddit } from './handlers/reddit.js'
import { syncAccount } from './handlers/sync-account.js'
import { QUEUES, type QueueName } from './queues.js'
import { failJob } from './store/jobs.js'

export { QUEUES, type QueueName }

export function createBoss(databaseUrl: string, schema = 'pgboss'): PgBoss {
  return new PgBoss({ connectionString: databaseUrl, schema })
}

const retries = { retryLimit: JOB_RETRY_LIMIT, retryBackoff: true } as const

/** Filas que têm linha em `job`: esgotadas as tentativas, `job_failed` fecha o job como `failed`. */
const JOB_QUEUES = ['ingest_account', 'sync_account', 'analyze_url', 'sync_reddit'] as const satisfies QueueName[]

/**
 * Configuração de cada fila. As dead letters vêm primeiro: o pg-boss exige que
 * existam antes da fila que aponta para elas. `analyze_post` é `exclusive`: com
 * o `singletonKey` `${jobId}:${postId}`, o retry de uma ingestão não enfileira
 * de novo um post que ainda está na fila ou rodando.
 */
const QUEUE_CONFIG: [QueueName, Omit<Queue, 'name'>][] = [
  ['analyze_post_failed', retries],
  ['job_failed', retries],
  ...JOB_QUEUES.map((name): [QueueName, Omit<Queue, 'name'>] => [name, { ...retries, deadLetter: 'job_failed' }]),
  ['analyze_post', { ...retries, policy: 'exclusive', deadLetter: 'analyze_post_failed' }],
  ['daily_sync', retries],
  ['daily_reddit', retries],
]

/**
 * Cria todas as filas de `QUEUES` e aplica a configuração do código às que já
 * existiam (o `createQueue` não mexe em fila existente). A política não muda
 * depois de criada; fila sem dead letter na config tem a dela removida. A api
 * chama mesmo sem workers, para poder enfileirar.
 */
export async function createQueues(boss: PgBoss): Promise<void> {
  for (const [name, config] of QUEUE_CONFIG) {
    await boss.createQueue(name, config)
    const { policy: _policy, ...update } = config
    await boss.updateQueue(name, { ...update, deadLetter: update.deadLetter ?? null })
  }
}

/** Adaptador do pg-boss sobre a transação crua do postgres.js: o envio commita junto com ela. */
function txDb(tx: TxSql): Db {
  return {
    async executeSql(text, values) {
      const rows = await tx.unsafe(text, (values ?? []) as never[])
      return { rows: [...rows] }
    },
  }
}

/** `Enqueue` de produção. `analyze_post` leva `singletonKey` `${jobId}:${postId}` (ou só `postId` sem job). */
export function bossEnqueue(boss: PgBoss): Enqueue {
  return async (queue, data, opts = {}) => {
    const options: SendOptions = {}
    if (opts.tx) options.db = txDb(opts.tx)
    if (queue === 'analyze_post') {
      const d = data as AnalyzePostData
      options.singletonKey = d.jobId ? `${d.jobId}:${d.postId}` : d.postId
    }
    await boss.send(queue, data, options)
  }
}

/** Mensagem do erro que esgotou as tentativas, como o pg-boss guardou no job original. */
function sourceError(job: JobWithMetadata<unknown>): string {
  const out = job.sourceOutput as { message?: unknown } | null
  return typeof out?.message === 'string' ? out.message : 'unknown'
}

function each<T>(fn: (job: Job<T>) => Promise<void>) {
  return async (jobs: Job<T>[]) => {
    for (const job of jobs) await fn(job)
  }
}

/** Cria as filas e liga cada uma ao seu handler, com o `JobDeps` de produção. */
export async function registerWorkers(boss: PgBoss, deps: JobDeps): Promise<void> {
  await createQueues(boss)

  await boss.work<AccountJobData>('ingest_account', each((j) => ingestAccount(deps, j.data)))
  await boss.work<AccountJobData>('sync_account', each((j) => syncAccount(deps, j.data)))
  await boss.work<AnalyzeUrlData>('analyze_url', each((j) => analyzeUrl(deps, j.data)))
  await boss.work<{ companyId: string; jobId: string }>('sync_reddit', each((j) => syncReddit(deps, j.data)))
  await boss.work<AnalyzePostData>(
    'analyze_post',
    { localConcurrency: ANALYZE_CONCURRENCY },
    each((j) => analyzePost(deps, j.data)),
  )
  await boss.work('daily_sync', each(() => dailySync(deps)))
  await boss.work('daily_reddit', each(() => dailyReddit(deps)))

  await boss.work<AnalyzePostData, void, { includeMetadata: true }>(
    'analyze_post_failed',
    { includeMetadata: true },
    async (jobs) => {
      for (const j of jobs) await markAnalysisFailed(deps, j.data, `retries_exhausted: ${sourceError(j)}`)
    },
  )
  await boss.work<{ jobId: string }, void, { includeMetadata: true }>(
    'job_failed',
    { includeMetadata: true },
    async (jobs) => {
      for (const j of jobs) await failJob(deps.sql, j.data.jobId, `retries_exhausted: ${sourceError(j)}`)
    },
  )
}

/** Rotinas diárias no fuso de São Paulo. */
export async function scheduleCrons(boss: PgBoss): Promise<void> {
  await boss.schedule('daily_sync', DAILY_SYNC_CRON, null, { tz: CRON_TZ })
  await boss.schedule('daily_reddit', DAILY_REDDIT_CRON, null, { tz: CRON_TZ })
}

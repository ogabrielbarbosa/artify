import type { Origin, Sql } from '@repo/db'
import type { AI, IgPost, InstagramSource, RedditSource } from '@repo/integrations'

/**
 * Filas do pg-boss (nome = chave). O registro dos workers e o `QUEUES` em
 * runtime chegam com o `boss.ts`.
 */
export type QueueName =
  | 'ingest_account'
  | 'sync_account'
  | 'analyze_url'
  | 'analyze_post'
  | 'analyze_post_failed'
  | 'job_failed'
  | 'sync_reddit'
  | 'daily_sync'
  | 'daily_reddit'

export type JobOrigin = { origin: Origin; originDetail: string | null; createdBy: string | null }

export type Enqueue = (queue: QueueName, data: object) => Promise<void>

/**
 * `sql` é a conexão privilegiada (ignora a RLS): `packages/jobs` é o único
 * código que grava sem `withUser`. Crie com `createSql` do `@repo/db`; as
 * funções de store usam o drizzle acoplado a ela (`createServiceDb`).
 */
export type JobDeps = {
  sql: Sql
  instagram: InstagramSource
  reddit: RedditSource
  ai: AI
  enqueue: Enqueue
  now: () => Date
  tmpDir: string
}

/** Payload de `analyze_post`. As URLs de mídia viajam só aqui, nunca no banco. */
export type AnalyzePostData = {
  postId: string
  companyId: string
  jobId: string | null
  media: IgPost['media']
}

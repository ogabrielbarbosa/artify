/** Filas do pg-boss: nome = chave. Fonte única para `QueueName` e para o registro dos workers. */
export const QUEUES = {
  ingest_account: 'ingest_account',
  sync_account: 'sync_account',
  analyze_url: 'analyze_url',
  analyze_post: 'analyze_post',
  analyze_post_failed: 'analyze_post_failed',
  job_failed: 'job_failed',
  sync_reddit: 'sync_reddit',
  reanalyze_post: 'reanalyze_post',
  sync_profile: 'sync_profile',
  daily_sync: 'daily_sync',
  daily_reddit: 'daily_reddit',
  daily_profiles: 'daily_profiles',
} as const

export type QueueName = keyof typeof QUEUES

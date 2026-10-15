// Parâmetros da coleta (spec §6: "os números ficam em configuração").

export const INGEST_POST_LIMIT = 50
export const SYNC_WINDOW_DAYS = 30
export const REDDIT_POSTS_PER_SUBREDDIT = 10
export const DAILY_SYNC_CRON = '0 4 * * *'
export const DAILY_REDDIT_CRON = '30 4 * * *'
export const CRON_TZ = 'America/Sao_Paulo'
export const ANALYZE_CONCURRENCY = 3
/** Tentativas por job, com backoff exponencial (`retryBackoff` do pg-boss). */
export const JOB_RETRY_LIMIT = 3
export { GEMINI_INLINE_MAX_BYTES } from '@repo/integrations'

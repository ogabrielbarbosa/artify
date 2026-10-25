import { JOB_ITEM_RETENTION_DAYS } from '../config.js'
import type { JobDeps } from '../deps.js'

/** I — apaga os `job_item` com mais de `JOB_ITEM_RETENTION_DAYS` dias (cron `job_item_cleanup`). */
export async function cleanupJobItems(deps: Pick<JobDeps, 'sql' | 'now'>): Promise<number> {
  const cutoff = new Date(deps.now().getTime() - JOB_ITEM_RETENTION_DAYS * 86_400_000).toISOString()
  const rows = await deps.sql`delete from public.job_item where created_at < ${cutoff} returning id`
  return rows.length
}

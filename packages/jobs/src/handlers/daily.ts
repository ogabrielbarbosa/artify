import { and, eq, inArray } from 'drizzle-orm'
import { createServiceDb, schema } from '@repo/db'
import type { JobDeps, JobOrigin } from '../deps.js'
import { createJob } from '../store/jobs.js'

const DAILY_SYNC_ORIGIN: JobOrigin = { origin: 'automation', originDetail: 'daily_sync', createdBy: null }

/** Um `sync_account` por conta `active` de tipo `own` ou `rival`, em todas as companies. */
export async function dailySync(deps: JobDeps): Promise<void> {
  const accounts = await createServiceDb(deps.sql)
    .select({ id: schema.account.id, companyId: schema.account.companyId })
    .from(schema.account)
    .where(and(eq(schema.account.status, 'active'), inArray(schema.account.kind, ['own', 'rival'])))

  for (const a of accounts) {
    const jobId = await createJob(deps.sql, {
      companyId: a.companyId,
      kind: 'sync_account',
      accountId: a.id,
      ...DAILY_SYNC_ORIGIN,
    })
    await deps.enqueue('sync_account', { accountId: a.id, companyId: a.companyId, jobId })
  }
}

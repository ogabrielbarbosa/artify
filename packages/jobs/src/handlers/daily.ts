import { and, eq, inArray } from 'drizzle-orm'
import { createServiceDb, schema } from '@repo/db'
import type { JobDeps, JobOrigin } from '../deps.js'
import { enqueueSync } from '../enqueue.js'

const DAILY_SYNC_ORIGIN: JobOrigin = { origin: 'automation', originDetail: 'daily_sync', createdBy: null }

/**
 * Um `sync_account` por conta `active` de tipo `own` ou `rival`, em todas as
 * companies. Cada conta é enfileirada à parte (job + envio atômicos): uma que
 * falha é registrada no log e não impede as outras.
 */
export async function dailySync(deps: JobDeps): Promise<void> {
  const accounts = await createServiceDb(deps.sql)
    .select({ id: schema.account.id, companyId: schema.account.companyId })
    .from(schema.account)
    .where(and(eq(schema.account.status, 'active'), inArray(schema.account.kind, ['own', 'rival'])))

  for (const a of accounts) {
    try {
      await enqueueSync(deps, { companyId: a.companyId, accountId: a.id, ...DAILY_SYNC_ORIGIN })
    } catch (err) {
      console.error(`dailySync: falhou ao enfileirar a conta ${a.id} (company ${a.companyId})`, err)
    }
  }
}

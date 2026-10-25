import type { JobDeps } from '../deps.js'
import { failJob, finishJob, isCanceled } from '../store/jobs.js'
import type { AccountJobData } from './ingest-account.js'
import { refreshProfile } from './profile.js'

/** Só o perfil (spec §3): sem posts, o job fecha `succeeded` sem `total`. */
export async function syncProfile(deps: JobDeps, data: AccountJobData): Promise<void> {
  if (await isCanceled(deps.sql, data.jobId)) return
  const result = await refreshProfile(deps, { companyId: data.companyId, accountId: data.accountId })
  if (result === 'ok') await finishJob(deps.sql, data.jobId)
  else await failJob(deps.sql, data.jobId, result)
}

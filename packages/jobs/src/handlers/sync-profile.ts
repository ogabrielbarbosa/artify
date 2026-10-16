import type { JobDeps } from '../deps.js'
import { failJob, startJob } from '../store/jobs.js'
import type { AccountJobData } from './ingest-account.js'
import { refreshProfile } from './profile.js'

/** Só o perfil (spec §3): sem posts, o job fecha `succeeded` com `total = 0`. */
export async function syncProfile(deps: JobDeps, data: AccountJobData): Promise<void> {
  const result = await refreshProfile(deps, { companyId: data.companyId, accountId: data.accountId })
  if (result === 'ok') await startJob(deps.sql, data.jobId, 0)
  else await failJob(deps.sql, data.jobId, result)
}

import type { JobDeps } from '../deps.js'
import { SYNC_WINDOW_DAYS } from '../config.js'
import { collectAccount, type AccountJobData } from './ingest-account.js'

const DAY_MS = 24 * 60 * 60 * 1000

/** Só posts (sem perfil, que é do `sync_profile`): mede posts publicados nos últimos `SYNC_WINDOW_DAYS` dias. */
export function syncAccount(deps: JobDeps, data: AccountJobData): Promise<void> {
  const newerThan = new Date(deps.now().getTime() - SYNC_WINDOW_DAYS * DAY_MS)
  return collectAccount(deps, data, { newerThan, profile: false })
}

import type { JobsPort } from '@repo/core'
import { enqueueAnalyzeUrl, enqueueIngest, enqueueRedditSync, enqueueSync, type EnqueueDeps } from '@repo/jobs'

/** Liga o `JobsPort` do core às funções `enqueue*` do `@repo/jobs` (conexão privilegiada + fila). */
export function createJobsPort(deps: EnqueueDeps): JobsPort {
  return {
    enqueueIngest: (a) => enqueueIngest(deps, a),
    enqueueSync: (a) => enqueueSync(deps, a),
    enqueueAnalyzeUrl: (a) => enqueueAnalyzeUrl(deps, a),
    enqueueRedditSync: (a) => enqueueRedditSync(deps, a),
  }
}

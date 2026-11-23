import { ApifyClient } from 'apify-client'
import { emitUsage } from '../usage.js'

export class ApifyRunError extends Error {
  constructor(
    readonly actorId: string,
    readonly runId: string,
    readonly status: string,
  ) {
    super(`Run do actor ${actorId} terminou com status ${status} (runId=${runId})`)
    this.name = 'ApifyRunError'
  }
}

/**
 * Tempo máximo de um run do actor, em segundos: o Apify aborta o run ao passar
 * (status `TIMED-OUT`, que vira `ApifyRunError` e retry). Fica abaixo do
 * `expireInSeconds` das filas que chamam o Apify (`APIFY_QUEUE_EXPIRE_SECONDS`
 * no `@repo/jobs`, 30 min), para o run acabar antes do pg-boss dar o job por perdido.
 */
export const APIFY_ACTOR_TIMEOUT_SECS = 25 * 60
/** Folga da espera do client sobre o timeout do run, para receber o `TIMED-OUT` do próprio Apify. */
const WAIT_MARGIN_SECS = 60

/** Coletas pausadas (`COLLECTION_PAUSED` na api): nenhum actor roda. */
export class CollectionPausedError extends Error {
  constructor() {
    super('collection_paused')
    this.name = 'CollectionPausedError'
  }
}

let collectionPaused = false

/** Trava global deste processo: com `true`, `runActor` recusa antes de falar com o Apify. */
export function setCollectionPaused(paused: boolean): void {
  collectionPaused = paused
}

/** Subconjunto do ApifyClient usado aqui (injetável em testes). */
export interface ApifyLike {
  actor(id: string): {
    call(
      input: object,
      options?: { timeout?: number; waitSecs?: number },
    ): Promise<{ id: string; status: string; defaultDatasetId: string; usageTotalUsd?: number }>
  }
  dataset(id: string): { listItems(): Promise<{ items: unknown[] }> }
}

/**
 * Roda um actor do Apify, espera terminar e devolve os itens do dataset.
 * Lança ApifyRunError se o run não terminar SUCCEEDED (para o job reprocessar),
 * inclusive se a espera acabar com o run ainda `RUNNING`.
 */
export async function runActor<T = unknown>(
  token: string,
  actorId: string,
  input: object,
  opts: { client?: ApifyLike } = {},
): Promise<T[]> {
  if (collectionPaused) throw new CollectionPausedError()
  const client: ApifyLike = opts.client ?? (new ApifyClient({ token }) as unknown as ApifyLike)
  const run = await client
    .actor(actorId)
    .call(input, { timeout: APIFY_ACTOR_TIMEOUT_SECS, waitSecs: APIFY_ACTOR_TIMEOUT_SECS + WAIT_MARGIN_SECS })
  // Antes de conferir o status: run que falhou ou estourou o tempo também é cobrado.
  emitUsage({ provider: 'apify', operation: 'actor', sku: actorId, externalId: run.id, costUsd: run.usageTotalUsd ?? null })
  if (run.status !== 'SUCCEEDED') throw new ApifyRunError(actorId, run.id, run.status)
  const { items } = await client.dataset(run.defaultDatasetId).listItems()
  return items as T[]
}

/** Forma injetável de runActor (testes passam um fake). */
export type RunActor = (token: string, actorId: string, input: object) => Promise<unknown[]>

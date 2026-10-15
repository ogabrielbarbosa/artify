import { ApifyClient } from 'apify-client'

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

/** Subconjunto do ApifyClient usado aqui (injetável em testes). */
export interface ApifyLike {
  actor(id: string): {
    call(input: object): Promise<{ id: string; status: string; defaultDatasetId: string }>
  }
  dataset(id: string): { listItems(): Promise<{ items: unknown[] }> }
}

/**
 * Roda um actor do Apify, espera terminar e devolve os itens do dataset.
 * Lança ApifyRunError se o run não terminar SUCCEEDED (para o job reprocessar).
 */
export async function runActor<T = unknown>(
  token: string,
  actorId: string,
  input: object,
  opts: { client?: ApifyLike } = {},
): Promise<T[]> {
  const client: ApifyLike = opts.client ?? (new ApifyClient({ token }) as unknown as ApifyLike)
  const run = await client.actor(actorId).call(input)
  if (run.status !== 'SUCCEEDED') throw new ApifyRunError(actorId, run.id, run.status)
  const { items } = await client.dataset(run.defaultDatasetId).listItems()
  return items as T[]
}

/** Forma injetável de runActor (testes passam um fake). */
export type RunActor = (token: string, actorId: string, input: object) => Promise<unknown[]>

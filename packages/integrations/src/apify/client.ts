import { ApifyClient } from 'apify-client'

/** Roda um actor do Apify, espera terminar e devolve os itens do dataset. */
export async function runActor<T = unknown>(
  token: string,
  actorId: string,
  input: object,
): Promise<T[]> {
  const client = new ApifyClient({ token })
  const run = await client.actor(actorId).call(input)
  const { items } = await client.dataset(run.defaultDatasetId).listItems()
  return items as T[]
}

/** Forma injetável de runActor (testes passam um fake). */
export type RunActor = (token: string, actorId: string, input: object) => Promise<unknown[]>

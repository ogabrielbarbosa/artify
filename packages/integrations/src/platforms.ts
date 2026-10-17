import type { RunActor } from './apify/client.js'
import { createInstagramSource } from './apify/instagram.js'
import { createLinkedInSource } from './apify/linkedin.js'
import type { Platforms } from './platform.js'

/** Registro de adaptadores por rede. `opts.runActor` existe para testes (nunca chamar o Apify). */
export function createPlatforms(env: { apifyToken: string }, opts: { runActor?: RunActor; fetch?: typeof fetch } = {}): Platforms {
  return {
    instagram: createInstagramSource(env.apifyToken, opts),
    linkedin: createLinkedInSource(env.apifyToken, opts),
  }
}

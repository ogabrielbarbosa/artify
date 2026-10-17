import type { RunActor } from './apify/client.js'
import { createInstagramSource } from './apify/instagram.js'
import type { PlatformSource, Platforms } from './platform.js'

/** Até a Task 8 do plano multiplataforma o LinkedIn existe só para completar o registro. */
function unsupported(platform: 'linkedin'): PlatformSource {
  const fail = async (): Promise<never> => {
    throw new Error('linkedin ainda não suportado')
  }
  return { platform, fetchProfile: fail, fetchPosts: fail, fetchPost: fail }
}

/** Registro de adaptadores por rede. `opts.runActor` existe para testes (nunca chamar o Apify). */
export function createPlatforms(env: { apifyToken: string }, opts: { runActor?: RunActor } = {}): Platforms {
  return {
    instagram: createInstagramSource(env.apifyToken, opts),
    linkedin: unsupported('linkedin'),
  }
}

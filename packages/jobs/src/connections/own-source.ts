import type { Platform } from '@repo/db'
import { createInstagramOfficialSource, type InstagramOfficial, type InstagramOfficialSource } from '@repo/integrations'
import type { JobDeps } from '../deps.js'
import { getConnectionToken } from './store.js'

/** F — escopo que deixa ler perfil e mídias da conta conectada. */
export const BASIC_SCOPE = 'instagram_business_basic'

export type OwnSource =
  | { kind: 'official'; connectionId: string; source: InstagramOfficialSource; ig: InstagramOfficial; igUserId: string }
  | { kind: 'apify' }

/**
 * F — de onde vem a coleta da conta: a conta própria de Instagram com conexão
 * ativa e o escopo básico lê o oficial (o Apify só enriquece); todo o resto, o
 * Apify de sempre. Sem cliente oficial configurado, Apify.
 */
export async function ownSourceFor(
  deps: JobDeps,
  account: { id: string; kind: string; platform: Platform; handle: string },
): Promise<OwnSource> {
  const factory = deps.connections?.instagram?.client
  if (account.kind !== 'own' || account.platform !== 'instagram' || !factory) return { kind: 'apify' }
  const token = await getConnectionToken(deps.sql, account.id, 'instagram')
  if (!token || !token.scopes.includes(BASIC_SCOPE)) return { kind: 'apify' }
  const ig = factory(token.accessToken)
  return {
    kind: 'official',
    connectionId: token.connectionId,
    ig,
    igUserId: token.externalUserId,
    source: createInstagramOfficialSource(ig, token.externalUserId, account.handle),
  }
}

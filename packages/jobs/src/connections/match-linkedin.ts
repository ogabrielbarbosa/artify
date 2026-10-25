import { linkedinImageId, type LinkedInCandidate } from '@repo/integrations'
import type { JobDeps } from '../deps.js'
import { markProfileCandidates, safeErrorText } from './store.js'

export type MatchLinkedInData = { connectionId: string; companyId: string }

const MAX_CANDIDATES = 3

/** "Gabriel Barbosa Silva" → Gabriel / Barbosa Silva (o OIDC não guarda nome e sobrenome à parte). */
function splitName(name: string): { firstName: string; lastName: string } {
  const [first = '', ...rest] = name.trim().split(/\s+/)
  return { firstName: first, lastName: rest.join(' ') }
}

/**
 * LinkedIn conectado sem conta: acha o perfil (o OIDC não devolve o endereço). Busca por nome no
 * Apify e compara o id da foto do OAuth com o de cada candidato; exatamente um bateu → liga pelo
 * caso de uso do core (`attachLinkedInProfile`, o mesmo do "É um destes?"). Qualquer dúvida ou
 * falha → `needs_confirmation`: só os candidatos com a mesma foto (até 3) viram "É um destes?";
 * homônimo de foto diferente nunca é sugerido, e sem nenhum a pessoa cola o link.
 */
export async function matchLinkedInProfile(deps: JobDeps, data: MatchLinkedInData): Promise<void> {
  const [c] = await deps.sql<{ display_name: string | null; picture_url: string | null; connected_by: string | null }[]>`
    select display_name, picture_url, connected_by from public.platform_connection
    where id = ${data.connectionId} and company_id = ${data.companyId} and platform = 'linkedin'
      and account_id is null and profile_status = 'searching' and status = 'active'`
  if (!c) return

  let found: LinkedInCandidate[] = []
  try {
    if (!deps.linkedinSearch) throw new Error('busca do LinkedIn não configurada')
    found = await deps.linkedinSearch.searchByName(splitName(c.display_name ?? ''))
  } catch (err) {
    console.error('match_linkedin_profile: busca falhou:', safeErrorText(err))
  }

  const mine = linkedinImageId(c.picture_url)
  const same = mine ? found.filter((f) => linkedinImageId(f.photo) === mine) : []
  if (same.length === 1 && c.connected_by && deps.attachLinkedInProfile) {
    try {
      await deps.attachLinkedInProfile({ companyId: data.companyId, userId: c.connected_by, handle: same[0]!.handle })
      return
    } catch (err) {
      console.error('match_linkedin_profile: não ligou a conta:', safeErrorText(err))
    }
  }
  await markProfileCandidates(deps.sql, { connectionId: data.connectionId, candidates: same.slice(0, MAX_CANDIDATES) })
}

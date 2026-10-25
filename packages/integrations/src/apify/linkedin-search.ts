import { z } from 'zod'
import { runActor as defaultRunActor, type RunActor } from './client.js'

const SEARCH_ACTOR_ID = 'harvestapi/linkedin-profile-search-by-name'

/** Um perfil que a busca por nome devolveu (o que o "É um destes?" mostra). */
export type LinkedInCandidate = {
  handle: string
  name: string
  headline: string | null
  location: string | null
  photo: string | null
}

/** Busca de perfis do LinkedIn por nome: o OIDC não devolve o endereço do perfil, só nome e foto. */
export type LinkedInProfileSearch = {
  searchByName(a: { firstName: string; lastName: string }): Promise<LinkedInCandidate[]>
}

const lstr = z.string().nullish().catch(null)
const rawSchema = z
  .object({
    publicIdentifier: z.string().min(1),
    // O modo Short devolve `name` e `position`; o Full, `firstName`/`lastName` e `headline`.
    name: lstr,
    position: lstr,
    firstName: lstr,
    lastName: lstr,
    headline: lstr,
    location: z.object({ linkedinText: lstr }).passthrough().nullish().catch(null),
    photo: lstr,
  })
  .passthrough()

function toCandidate(raw: unknown): LinkedInCandidate | null {
  const p = rawSchema.safeParse(raw)
  if (!p.success) return null
  const r = p.data
  return {
    handle: r.publicIdentifier.toLowerCase(),
    name: r.name || [r.firstName, r.lastName].filter(Boolean).join(' ') || r.publicIdentifier,
    headline: r.headline || r.position || null,
    location: r.location?.linkedinText ?? null,
    photo: r.photo ?? null,
  }
}

export function createLinkedInProfileSearch(apifyToken: string, opts: { runActor?: RunActor } = {}): LinkedInProfileSearch {
  const run = opts.runActor ?? ((t, id, input) => defaultRunActor(t, id, input))
  return {
    async searchByName({ firstName, lastName }) {
      const items = await run(apifyToken, SEARCH_ACTOR_ID, {
        profileScraperMode: 'Short',
        firstName,
        lastName,
        // Sem sobrenome, o strict não acharia ninguém.
        strictSearch: lastName.trim() !== '',
        // Nome comum (ex.: "Gabriel Barbosa") enche a primeira página de homônimos; 3 páginas = 30 perfis.
        maxPages: 3,
        maxItems: 30,
      })
      return items.map(toCandidate).filter((c): c is LinkedInCandidate => c !== null)
    },
  }
}

/**
 * Id da imagem numa URL da CDN do LinkedIn (`media.licdn.com/dms/image/v2/<id>/…`): o mesmo em
 * qualquer tamanho da foto, então a foto do OAuth e a do perfil achado se comparam por ele.
 */
export function linkedinImageId(url: string | null): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    if (!u.hostname.endsWith('licdn.com')) return null
    const parts = u.pathname.split('/').filter(Boolean)
    if (parts[0] !== 'dms' || parts[1] !== 'image') return null
    const id = parts[2] === 'v2' ? parts[3] : parts[2]
    return id || null
  } catch {
    return null
  }
}

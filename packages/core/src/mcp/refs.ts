import { and, eq } from 'drizzle-orm'
import { schema, type Platform, type Tx } from '@repo/db'
import { ActionError, isUuid } from '../actions/deps.js'
import type { SubredditRow } from '../actions/reddit.js'
import type { AccountRow } from '../actions/accounts.js'
import type { RequestContext } from '../context.js'
import type { CreatorRow } from '../actions/creators.js'
import { detectProfile, normalizeSubreddit } from '../normalize.js'

const LI_BARE = /^[a-z0-9-]{3,100}$/

/**
 * Conta por id (uuid), por @ do Instagram (com ou sem `@`, qualquer caixa) ou por
 * URL `/in/` do LinkedIn, sempre dentro da company do contexto: conta de outra
 * company é `not_found`, nunca o dado. `platform` desempata um nome solto
 * (ex.: `fulano-1a2` com `platform: linkedin`) e, com id, exige que a conta seja
 * dessa rede.
 */
export async function resolveAccountRef(
  tx: Tx,
  ctx: RequestContext,
  ref: string,
  platform?: Platform,
): Promise<AccountRow> {
  const key = ref.trim()
  let by
  if (isUuid(key)) by = eq(schema.account.id, key.toLowerCase())
  else {
    let found: ReturnType<typeof detectProfile>
    if (platform === 'linkedin' && !/[/:.]/.test(key)) {
      // Nome solto com `platform: linkedin` é handle do LinkedIn, mesmo que também seja um @ válido do Instagram.
      const bare = key.replace(/^@/, '').toLowerCase()
      found = LI_BARE.test(bare) ? { platform: 'linkedin', handle: bare } : null
    } else found = detectProfile(key)
    if (!found || (platform && found.platform !== platform)) throw new ActionError('not_found')
    by = and(eq(schema.account.platform, found.platform), eq(schema.account.handle, found.handle))
  }
  const [row] = await tx
    .select()
    .from(schema.account)
    .where(and(eq(schema.account.companyId, ctx.companyId), by))
  if (!row || (platform && row.platform !== platform)) throw new ActionError('not_found')
  return row
}

/**
 * Pessoa por id (uuid) ou por nome (sem acento, qualquer caixa), dentro da company
 * do contexto. Nome repetido → `invalid_body` pedindo o id.
 */
export async function resolveCreatorRef(tx: Tx, ctx: RequestContext, ref: string): Promise<CreatorRow> {
  const key = ref.trim()
  const rows = await tx.select().from(schema.creator).where(eq(schema.creator.companyId, ctx.companyId))
  if (isUuid(key)) {
    const row = rows.find((r) => r.id === key.toLowerCase())
    if (!row) throw new ActionError('not_found')
    return row
  }
  const fold = (x: string) =>
    x
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .trim()
      .toLowerCase()
  const matches = rows.filter((r) => fold(r.displayName) === fold(key))
  if (matches.length === 0) throw new ActionError('not_found', `nenhuma pessoa chamada "${key}"; veja \`list_creators\``)
  if (matches.length > 1) throw new ActionError('invalid_body', `mais de uma pessoa chamada "${key}"; passe o id (\`list_creators\`)`)
  return matches[0]!
}

/** Subreddit por id (uuid) ou nome (com ou sem `r/`), dentro da company do contexto. */
export async function resolveSubredditRef(tx: Tx, ctx: RequestContext, ref: string): Promise<SubredditRow> {
  const key = ref.trim()
  let by
  if (isUuid(key)) by = eq(schema.subreddit.id, key.toLowerCase())
  else {
    const name = normalizeSubreddit(key)
    if (!name) throw new ActionError('not_found')
    by = eq(schema.subreddit.name, name)
  }
  const [row] = await tx
    .select()
    .from(schema.subreddit)
    .where(and(eq(schema.subreddit.companyId, ctx.companyId), by))
  if (!row) throw new ActionError('not_found')
  return row
}

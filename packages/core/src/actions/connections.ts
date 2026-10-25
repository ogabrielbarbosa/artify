import { and, count, eq, ne } from 'drizzle-orm'
import { schema, withUser, type Platform } from '@repo/db'
import type { RequestContext } from '../context.js'
import { detectProfile } from '../normalize.js'
import { addAccount, removeAccount } from './accounts.js'
import { ActionError, originOf, type ActionDeps } from './deps.js'

/**
 * Identidade que a rede devolveu no OAuth. Forma estrutural compatível com o
 * `ConnectionIdentity` do `@repo/jobs` (o core não importa o jobs).
 */
export type ConnectionIdentityInput = { platform: Platform; username: string | null; displayName: string | null }

async function ownAccountOf(deps: ActionDeps, ctx: RequestContext, platform: Platform) {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const [row] = await tx
      .select({ id: schema.account.id, handle: schema.account.handle, creatorId: schema.account.creatorId })
      .from(schema.account)
      .where(
        and(
          eq(schema.account.companyId, ctx.companyId),
          eq(schema.account.platform, platform),
          eq(schema.account.kind, 'own'),
        ),
      )
    return row ?? null
  })
}

/** Perfil da rede já cadastrado na company como inspiração (rival ou referência)? */
async function inspirationHas(deps: ActionDeps, ctx: RequestContext, platform: Platform, handle: string): Promise<boolean> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const [row] = await tx
      .select({ id: schema.account.id })
      .from(schema.account)
      .where(
        and(
          eq(schema.account.companyId, ctx.companyId),
          eq(schema.account.platform, platform),
          eq(schema.account.handle, handle),
          ne(schema.account.kind, 'own'),
        ),
      )
    return row !== undefined
  })
}

const LINKEDIN_LINK_REQUIRED = 'informe o link do seu perfil do LinkedIn para conectar'

/**
 * Antes de mandar para a rede. O OIDC do LinkedIn não devolve o @ público, então
 * (F) sem conta própria o link do perfil vem junto (`profileUrl`) e o handle vai
 * no `state`; a conta só nasce depois do OAuth. Com conta própria, o link, se
 * vier, tem de ser o dela.
 */
export async function prepareConnection(
  deps: ActionDeps,
  ctx: RequestContext,
  platform: Platform,
  opts: { profileUrl?: string } = {},
): Promise<{ ownAccount: { id: string; handle: string } | null; handle: string | null }> {
  const found = await ownAccountOf(deps, ctx, platform)
  const ownAccount = found ? { id: found.id, handle: found.handle } : null
  if (platform !== 'linkedin') return { ownAccount, handle: null }
  const raw = opts.profileUrl?.trim()
  if (!raw) {
    if (!ownAccount) throw new ActionError('own_account_required', LINKEDIN_LINK_REQUIRED)
    return { ownAccount, handle: null }
  }
  const detected = detectProfile(raw)
  if (!detected || detected.platform !== 'linkedin') {
    throw new ActionError('invalid_handle', 'cole o link do seu perfil (linkedin.com/in/seu-nome)')
  }
  if (ownAccount && ownAccount.handle.toLowerCase() !== detected.handle) {
    throw new ActionError('own_exists', `seu LinkedIn aqui é in/${ownAccount.handle}; conecte com esse perfil`)
  }
  // O `addAccount own` do complete falharia com account_exists depois do OAuth: avisa antes.
  if (!ownAccount && (await inspirationHas(deps, ctx, 'linkedin', detected.handle))) {
    throw new ActionError('account_exists', 'Esse perfil já está em Inspiração; remova de lá antes de conectar como seu')
  }
  return { ownAccount, handle: detected.handle }
}

/**
 * O `resolveAccount` do `completeConnection`: liga a conexão à conta própria da
 * rede. Instagram: mesmo @ (sem caixa) → ela; outro @ → troca a conta própria
 * (o OAuth prova que a pessoa tem acesso ao novo @: a antiga sai com os posts e
 * a nova nasce na mesma pessoa); sem conta própria → cadastra a conta pelo @
 * (ingestão de sempre). LinkedIn: a
 * conta própria, ou (F) cria pelo handle que veio no state.
 */
export async function linkOwnAccountForConnection(
  deps: ActionDeps,
  ctx: RequestContext,
  identity: ConnectionIdentityInput,
  opts: { linkedinHandle?: string | null } = {},
): Promise<{ accountId: string }> {
  const own = await ownAccountOf(deps, ctx, identity.platform)
  if (identity.platform === 'linkedin') {
    if (own) return { accountId: own.id }
    // F — o link veio no `start` (handle no state): a conta própria nasce agora, na mesma pessoa.
    if (!opts.linkedinHandle) throw new ActionError('own_account_required', LINKEDIN_LINK_REQUIRED)
    const { account } = await addAccount(deps, ctx, {
      input: `linkedin.com/in/${opts.linkedinHandle}`,
      kind: 'own',
      ...(identity.displayName ? { displayName: identity.displayName } : {}),
    })
    return { accountId: account.id }
  }
  const username = (identity.username ?? '').toLowerCase()
  if (!username) throw new ActionError('invalid_handle', 'a rede não devolveu o @ da conta')
  if (own?.handle.toLowerCase() === username) return { accountId: own.id }
  // O `addAccount own` falharia com account_exists depois de já ter apagado a conta antiga.
  if (await inspirationHas(deps, ctx, 'instagram', username)) {
    throw new ActionError('account_exists', `@${username} já está em Inspiração; remova de lá antes de conectar como seu`)
  }
  if (own) await removeAccount(deps, ctx, own.id)
  const { account } = await addAccount(deps, ctx, {
    input: `@${username}`,
    kind: 'own',
    ...(own?.creatorId ? { creatorId: own.creatorId } : {}),
    ...(identity.displayName ? { displayName: identity.displayName } : {}),
  })
  return { accountId: account.id }
}

/** Conta quantos cards da rede estão agendados (o aviso do web). */
async function scheduledCardsOf(deps: ActionDeps, ctx: RequestContext, platform: Platform): Promise<number> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const [row] = await tx
      .select({ n: count() })
      .from(schema.pipelineCard)
      .where(
        and(
          eq(schema.pipelineCard.companyId, ctx.companyId),
          eq(schema.pipelineCard.platform, platform),
          eq(schema.pipelineCard.publishStatus, 'scheduled'),
        ),
      )
    return row?.n ?? 0
  })
}

/** Desconecta a rede da company: o token é apagado (pelo port privilegiado). */
export async function disconnectPlatform(
  deps: ActionDeps,
  ctx: RequestContext,
  platform: Platform,
): Promise<{ disconnected: boolean; scheduledCards: number }> {
  const scheduledCards = await scheduledCardsOf(deps, ctx, platform)
  const { disconnected } = await deps.jobs.disconnectPlatform({ companyId: ctx.companyId, platform, ...originOf(ctx) })
  return { disconnected, scheduledCards }
}

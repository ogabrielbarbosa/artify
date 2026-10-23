import { and, count, eq } from 'drizzle-orm'
import { schema, withUser, type Platform } from '@repo/db'
import type { RequestContext } from '../context.js'
import { addAccount } from './accounts.js'
import { ActionError, originOf, type ActionDeps } from './deps.js'

/**
 * Identidade que a rede devolveu no OAuth. Forma estrutural compatível com o
 * `ConnectionIdentity` do `@repo/jobs` (o core não importa o jobs).
 */
export type ConnectionIdentityInput = { platform: Platform; username: string | null; displayName: string | null }

async function ownAccountOf(deps: ActionDeps, ctx: RequestContext, platform: Platform) {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const [row] = await tx
      .select({ id: schema.account.id, handle: schema.account.handle })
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

/** Antes de mandar para a rede: o LinkedIn exige a conta própria cadastrada (o OIDC não devolve o @). */
export async function prepareConnection(
  deps: ActionDeps,
  ctx: RequestContext,
  platform: Platform,
): Promise<{ ownAccount: { id: string; handle: string } | null }> {
  const ownAccount = await ownAccountOf(deps, ctx, platform)
  if (!ownAccount && platform === 'linkedin') {
    throw new ActionError('own_account_required', 'cadastre seu perfil do LinkedIn em Conexões antes de conectar')
  }
  return { ownAccount }
}

/**
 * O `resolveAccount` do `completeConnection`: liga a conexão à conta própria da
 * rede. Instagram: mesmo @ (sem caixa) → ela; outro @ → `account_mismatch`;
 * sem conta própria → cadastra a conta pelo @ (ingestão de sempre). LinkedIn: a
 * conta própria (exigida).
 */
export async function linkOwnAccountForConnection(
  deps: ActionDeps,
  ctx: RequestContext,
  identity: ConnectionIdentityInput,
): Promise<{ accountId: string }> {
  const own = await ownAccountOf(deps, ctx, identity.platform)
  if (identity.platform === 'linkedin') {
    if (!own) throw new ActionError('own_account_required', 'cadastre seu perfil do LinkedIn em Conexões antes de conectar')
    return { accountId: own.id }
  }
  const username = (identity.username ?? '').toLowerCase()
  if (!username) throw new ActionError('invalid_handle', 'a rede não devolveu o @ da conta')
  if (own) {
    if (own.handle.toLowerCase() === username) return { accountId: own.id }
    throw new ActionError(
      'account_mismatch',
      `Sua conta própria no Instagram é @${own.handle} e você entrou como @${username}. Entre com @${own.handle} ou troque a conta própria em Conexões`,
    )
  }
  const { account } = await addAccount(deps, ctx, {
    input: `@${username}`,
    kind: 'own',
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

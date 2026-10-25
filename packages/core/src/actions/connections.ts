import { and, count, eq, ne, sql as dsql } from 'drizzle-orm'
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

/**
 * Antes de mandar para a rede. O OIDC do LinkedIn não devolve o @ público: sem
 * conta própria e sem link, a conexão nasce sem conta e o worker
 * `match_linkedin_profile` acha o perfil pela foto. O link (`profileUrl`), se vier
 * (web antigo), vai no `state` como antes; com conta própria tem de ser o dela.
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
  if (!raw) return { ownAccount, handle: null }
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
 * (ingestão de sempre). LinkedIn: a conta própria, ou cria pelo handle que veio
 * no state, ou nenhuma (`null`: o worker acha o perfil depois).
 */
export async function linkOwnAccountForConnection(
  deps: ActionDeps,
  ctx: RequestContext,
  identity: ConnectionIdentityInput,
  opts: { linkedinHandle?: string | null } = {},
): Promise<{ accountId: string | null }> {
  const own = await ownAccountOf(deps, ctx, identity.platform)
  if (identity.platform === 'linkedin') {
    if (own) return { accountId: own.id }
    if (!opts.linkedinHandle) return { accountId: null }
    // O link veio no `start` (handle no state): a conta própria nasce agora, na mesma pessoa.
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

/**
 * LinkedIn conectado sem conta: liga o perfil (achado pelo worker ou escolhido no "É um destes?").
 * Cria a conta própria pelo handle ou link (na mesma pessoa, com o nome da conexão; enfileira a
 * coleta) e liga a conexão pelo `JobsPort` (só `packages/jobs` escreve em `platform_connection`).
 */
export async function attachLinkedInProfile(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { handle?: string; profileUrl?: string },
): Promise<{ accountId: string; jobId: string }> {
  const raw = (a.profileUrl ?? (a.handle ? `linkedin.com/in/${a.handle.trim()}` : '')).trim()
  const detected = raw ? detectProfile(raw) : null
  if (!detected || detected.platform !== 'linkedin') {
    throw new ActionError('invalid_handle', 'cole o link do seu perfil (linkedin.com/in/seu-nome)')
  }
  const conn = await withUser(deps.sql, ctx.userId, async (tx) => {
    const rows = (await tx.execute(dsql`
      select display_name from public.platform_connection_public
      where company_id = ${ctx.companyId} and platform = 'linkedin' and status = 'active'`)) as unknown as {
      display_name: string | null
    }[]
    return rows[0] ?? null
  })
  if (!conn) throw new ActionError('not_found', 'o LinkedIn não está conectado; conecte em Conexões → Minhas redes')
  if (await ownAccountOf(deps, ctx, 'linkedin')) throw new ActionError('own_exists', 'o seu perfil do LinkedIn já está ligado')
  if (await inspirationHas(deps, ctx, 'linkedin', detected.handle)) {
    throw new ActionError('account_exists', 'Esse perfil já está em Inspiração; remova de lá antes de usar como seu')
  }
  const { account, jobId } = await addAccount(deps, ctx, {
    input: `linkedin.com/in/${detected.handle}`,
    kind: 'own',
    ...(conn.display_name ? { displayName: conn.display_name } : {}),
  })
  await deps.jobs.attachConnectionAccount({ companyId: ctx.companyId, platform: 'linkedin', accountId: account.id })
  return { accountId: account.id, jobId }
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

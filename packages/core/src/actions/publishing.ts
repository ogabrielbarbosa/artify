import { assertCanvasExported } from './canvas.js'
import { and, asc, eq, sql as dsql } from 'drizzle-orm'
import { schema, withUser, type Platform, type Tx } from '@repo/db'
import { checkPublishable, type PublishPlatform } from '@repo/db/publishing'
import type { RequestContext } from '../context.js'
import { ActionError, isUuid, originOf, type ActionDeps } from './deps.js'
import {
  assertScheduleWindow,
  lockCard,
  parsePlannedFor,
  SCHEDULE_MAX_AHEAD_DAYS,
  SCHEDULE_MIN_AHEAD_MS,
  type PipelineCardRow,
} from './pipeline.js'

export { SCHEDULE_MAX_AHEAD_DAYS, SCHEDULE_MIN_AHEAD_MS }


const NETWORK = { instagram: 'Instagram', linkedin: 'LinkedIn' } as const
const UNCONFIRMED =
  'Não deu para confirmar se o post saiu da última vez; confira no seu perfil e, se não saiu, tente de novo no app ("Tentar de novo", marcando que conferiu)'

/** O port privilegiado recusou a transição (o core não importa o `@repo/jobs`: compara pelo nome). */
export function isPublishStateError(err: unknown): err is Error & { reason: 'wrong_state' | 'unconfirmed' } {
  return err instanceof Error && err.name === 'PublishStateError'
}

function stateConflict(err: unknown): never {
  if (isPublishStateError(err)) {
    throw new ActionError('conflict', err.reason === 'unconfirmed' ? UNCONFIRMED : 'o card mudou de estado; releia e tente de novo')
  }
  throw err
}

type Ready = {
  card: PipelineCardRow
  accountId: string
  connection: { canPublish: boolean; status: string; expiresAt: Date | null } | null
  check: { ok: boolean; problems: string[]; warnings: string[] }
}

/** Card travado, conta própria, conexão (pela view, como o usuário) e o `checkPublishable`. */
async function readyToPublish(tx: Tx, ctx: RequestContext, cardId: string): Promise<Ready> {
  const card = await lockCard(tx, ctx, cardId)
  const [account] = await tx
    .select({ id: schema.account.id })
    .from(schema.account)
    .where(and(eq(schema.account.companyId, ctx.companyId), eq(schema.account.platform, card.platform), eq(schema.account.kind, 'own')))
  const rows = (await tx.execute(dsql`
    select can_publish, status, expires_at from public.platform_connection_public
    where company_id = ${ctx.companyId} and platform = ${card.platform}`)) as unknown as {
    can_publish: boolean
    status: string
    expires_at: string | null
  }[]
  const c = rows[0]
  const media = await tx
    .select()
    .from(schema.cardMedia)
    .where(and(eq(schema.cardMedia.cardId, card.id), eq(schema.cardMedia.companyId, ctx.companyId)))
    .orderBy(asc(schema.cardMedia.position))
  const check = checkPublishable(
    { platform: card.platform as PublishPlatform, format: card.format, content: card.content, title: card.title },
    media.map((m) => ({
      kind: m.kind,
      mime: m.mime,
      bytes: m.bytes,
      durationSeconds: m.durationSeconds === null ? null : Number(m.durationSeconds),
      status: m.status,
    })),
  )
  return {
    card,
    accountId: account?.id ?? '',
    connection: c ? { canPublish: c.can_publish, status: c.status, expiresAt: c.expires_at ? new Date(c.expires_at) : null } : null,
    check,
  }
}

function assertPublishable(r: Ready): void {
  if (!r.accountId || !r.connection?.canPublish) {
    const net = NETWORK[r.card.platform as Platform]
    // LinkedIn conectado antes de achar o perfil (a conta própria nasce quando o perfil é ligado).
    if (!r.accountId && r.connection?.status === 'active') {
      throw new ActionError('not_connected', `confirme seu perfil do ${net} em Conexões → Minhas redes no app`)
    }
    const why =
      r.connection && r.connection.status !== 'active'
        ? `a conexão com o ${net} venceu ou foi desfeita`
        : r.connection
          ? `a conexão com o ${net} não tem a permissão de publicar`
          : `o ${net} não está conectado`
    throw new ActionError('not_connected', `${why}; conecte em Conexões → Minhas redes no app`)
  }
  if (!r.check.ok) throw new ActionError('not_publishable', r.check.problems.join('; '))
}

async function reread(deps: ActionDeps, ctx: RequestContext, cardId: string): Promise<PipelineCardRow> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const [row] = await tx
      .select()
      .from(schema.pipelineCard)
      .where(and(eq(schema.pipelineCard.id, cardId), eq(schema.pipelineCard.companyId, ctx.companyId)))
    if (!row) throw new ActionError('not_found')
    return row
  })
}

const ddmm = (d: Date) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' }).format(d)

/**
 * Agenda a publicação no `plannedFor` dado (ISO) ou no `planned_for` do card.
 * Entre agora + 2 min e + 90 dias; exige rede conectada com permissão de
 * publicar e o card publicável. Avisa se o token vence antes do horário.
 */
export async function schedulePublication(
  deps: ActionDeps,
  ctx: RequestContext,
  cardId: string,
  a: { plannedFor?: string } = {},
): Promise<{ card: PipelineCardRow; warnings: string[] }> {
  if (!isUuid(cardId)) throw new ActionError('not_found')
  const given = parsePlannedFor(a.plannedFor)
  const { plannedFor, warnings } = await withUser(deps.sql, ctx.userId, async (tx) => {
    const r = await readyToPublish(tx, ctx, cardId)
    assertCanvasExported(r.card)
    if (r.card.publishStatus === 'publishing') throw new ActionError('conflict', 'o card já está publicando')
    if (r.card.publishStatus === 'published') throw new ActionError('conflict', 'o card já foi publicado')
    const when = given ?? r.card.plannedFor
    if (!when) throw new ActionError('invalid_body', 'informe a data e a hora de publicação (plannedFor)')
    assertScheduleWindow(when)
    assertPublishable(r)
    const w = [...r.check.warnings]
    const exp = r.connection?.expiresAt
    if (exp && exp.getTime() < when.getTime()) {
      w.push(`o token do ${NETWORK[r.card.platform as Platform]} vence em ${ddmm(exp)}, antes do horário: reconecte até lá`)
    }
    return { plannedFor: when, warnings: w }
  })
  await deps.jobs.schedulePublish({ companyId: ctx.companyId, cardId, plannedFor, ...originOf(ctx) }).catch(stateConflict)
  return { card: await reread(deps, ctx, cardId), warnings }
}

/** Publica agora (job `publish_card`). `force` só depois de a pessoa conferir que o post não saiu (`publish_unconfirmed`). */
export async function publishNow(
  deps: ActionDeps,
  ctx: RequestContext,
  cardId: string,
  a: { force?: boolean } = {},
): Promise<{ card: PipelineCardRow; jobId: string }> {
  if (!isUuid(cardId)) throw new ActionError('not_found')
  const accountId = await withUser(deps.sql, ctx.userId, async (tx) => {
    const r = await readyToPublish(tx, ctx, cardId)
    assertCanvasExported(r.card)
    if (r.card.publishStatus === 'publishing') throw new ActionError('conflict', 'o card já está publicando')
    if (r.card.publishStatus === 'published') throw new ActionError('conflict', 'o card já foi publicado')
    if (r.card.publishErrorCode === 'publish_unconfirmed' && !a.force) throw new ActionError('conflict', UNCONFIRMED)
    assertPublishable(r)
    return r.accountId
  })
  const { jobId } = await deps.jobs
    .requestPublish({ companyId: ctx.companyId, cardId, accountId, force: a.force === true, ...originOf(ctx) })
    .catch(stateConflict)
  return { card: await reread(deps, ctx, cardId), jobId }
}

/** Cancela o agendamento (ou limpa a falha): `scheduled|failed → none`. */
export async function cancelPublication(deps: ActionDeps, ctx: RequestContext, cardId: string): Promise<{ card: PipelineCardRow }> {
  if (!isUuid(cardId)) throw new ActionError('not_found')
  const card = await withUser(deps.sql, ctx.userId, (tx) => lockCard(tx, ctx, cardId))
  if (card.publishStatus === 'publishing') throw new ActionError('conflict', 'o card já está publicando; espere terminar')
  if (card.publishStatus === 'published') throw new ActionError('conflict', 'o card já foi publicado')
  if (card.publishStatus === 'none') return { card }
  await deps.jobs.cancelPublish({ companyId: ctx.companyId, cardId }).catch(stateConflict)
  return { card: await reread(deps, ctx, cardId) }
}

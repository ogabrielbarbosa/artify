import { and, desc, eq, ne, sql as dsql } from 'drizzle-orm'
import { schema, withUser, type Tx } from '@repo/db'
import type { RequestContext } from '../context.js'
import { ActionError, isUuid, originOf, type ActionDeps } from './deps.js'

/**
 * E — perguntas do público (agrupadas dos comentários pelos workers). O core só
 * lê as perguntas e muda o status; nunca vê o comentário cru.
 */
export const AUDIENCE_STATUSES = ['open', 'used', 'dismissed'] as const
export const AUDIENCE_KINDS = ['question', 'request', 'objection', 'praise'] as const
export type AudienceStatus = (typeof AUDIENCE_STATUSES)[number]
export type AudienceKind = (typeof AUDIENCE_KINDS)[number]

export type AudienceExample = { comment_id: string; post_id: string | null; excerpt: string; like_count: number }
export type AudienceQuestionOut = {
  id: string
  text: string
  kind: AudienceKind
  mentions: number
  likes: number
  first_seen: string
  last_seen: string
  status: AudienceStatus
  used_card_id: string | null
  examples: AudienceExample[]
}
export type AudienceConnection = { connected: boolean; has_comments_scope: boolean; last_collected_at: string | null }

const q = schema.audienceQuestion
const iso = (d: Date | string | null) => (d === null ? null : new Date(d).toISOString())

function toOut(r: typeof q.$inferSelect): AudienceQuestionOut {
  return {
    id: r.id,
    text: r.text,
    kind: r.kind,
    mentions: r.mentions,
    likes: r.likes,
    first_seen: iso(r.firstSeen)!,
    last_seen: iso(r.lastSeen)!,
    status: r.status,
    used_card_id: r.usedCardId,
    examples: r.examples ?? [],
  }
}

async function connectionOf(tx: Tx, companyId: string): Promise<AudienceConnection> {
  const rows = (await tx.execute(dsql`
    select status, can_manage_comments from public.platform_connection_public
    where company_id = ${companyId} and platform = 'instagram'`)) as unknown as { status: string; can_manage_comments: boolean }[]
  const c = rows[0]
  const [last] = await tx
    .select({ finishedAt: schema.job.finishedAt })
    .from(schema.job)
    .where(and(eq(schema.job.companyId, companyId), eq(schema.job.kind, 'collect_comments'), eq(schema.job.status, 'succeeded')))
    .orderBy(desc(schema.job.finishedAt))
    .limit(1)
  return {
    connected: c?.status === 'active',
    has_comments_scope: c?.can_manage_comments === true,
    last_collected_at: iso(last?.finishedAt ?? null),
  }
}

export async function listAudienceQuestions(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { status?: AudienceStatus; kind?: AudienceKind; limit?: number } = {},
): Promise<{ connection: AudienceConnection; questions: AudienceQuestionOut[] }> {
  const status = a.status ?? 'open'
  if (!AUDIENCE_STATUSES.includes(status)) throw new ActionError('invalid_args', 'status: open, used ou dismissed')
  if (a.kind !== undefined && !AUDIENCE_KINDS.includes(a.kind)) {
    throw new ActionError('invalid_args', 'kind: question, request, objection ou praise')
  }
  const limit = a.limit ?? 20
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new ActionError('invalid_args', 'limit: 1 a 50')
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const connection = await connectionOf(tx, ctx.companyId)
    const rows = await tx
      .select()
      .from(q)
      .where(and(eq(q.companyId, ctx.companyId), eq(q.status, status), a.kind ? eq(q.kind, a.kind) : undefined))
      .orderBy(desc(q.mentions), desc(q.lastSeen))
      .limit(limit)
    return { connection, questions: rows.map(toOut) }
  })
}

/** `used` aceita (e grava) o card que nasceu da pergunta; `open` limpa o card. */
export async function updateAudienceQuestion(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { questionId: string; status: AudienceStatus; cardId?: string | null },
): Promise<AudienceQuestionOut> {
  if (!AUDIENCE_STATUSES.includes(a.status)) throw new ActionError('invalid_args', 'status: open, used ou dismissed')
  if (a.cardId && a.status !== 'used') throw new ActionError('invalid_args', 'card_id só com status used')
  if (!isUuid(a.questionId)) throw new ActionError('not_found', 'pergunta não encontrada')
  return withUser(deps.sql, ctx.userId, async (tx) => {
    if (a.cardId) {
      if (!isUuid(a.cardId)) throw new ActionError('not_found', 'card não encontrado')
      const [card] = await tx
        .select({ id: schema.pipelineCard.id })
        .from(schema.pipelineCard)
        .where(and(eq(schema.pipelineCard.id, a.cardId), eq(schema.pipelineCard.companyId, ctx.companyId)))
      if (!card) throw new ActionError('not_found', 'card não encontrado')
    }
    const [row] = await tx
      .update(q)
      .set({
        status: a.status,
        usedCardId: a.status === 'used' ? (a.cardId ?? null) : null,
        statusChangedAt: new Date(),
        statusChangedBy: ctx.userId,
      })
      .where(and(eq(q.id, a.questionId), eq(q.companyId, ctx.companyId)))
      .returning()
    if (!row) throw new ActionError('not_found', 'pergunta não encontrada')
    return toOut(row)
  })
}

/** "Ler comentários agora": enfileira o `collect_comments` da conta própria do Instagram (já na fila → o mesmo job). */
export async function collectComments(deps: ActionDeps, ctx: RequestContext): Promise<{ jobId: string }> {
  const accountId = await withUser(deps.sql, ctx.userId, async (tx) => {
    const c = await connectionOf(tx, ctx.companyId)
    if (!c.connected || !c.has_comments_scope) {
      throw new ActionError('conflict', 'conecte o Instagram em Conexões → Minhas redes')
    }
    const [acc] = await tx
      .select({ id: schema.account.id })
      .from(schema.account)
      .where(
        and(
          eq(schema.account.companyId, ctx.companyId),
          eq(schema.account.platform, 'instagram'),
          eq(schema.account.kind, 'own'),
          ne(schema.account.status, 'not_found'),
        ),
      )
    if (!acc) throw new ActionError('conflict', 'conecte o Instagram em Conexões → Minhas redes')
    return acc.id
  })
  const { jobId } = await deps.jobs.enqueueCollectComments({ companyId: ctx.companyId, accountId, ...originOf(ctx) })
  return { jobId }
}

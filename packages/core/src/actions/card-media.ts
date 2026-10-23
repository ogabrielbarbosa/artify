import { randomUUID } from 'node:crypto'
import { and, asc, eq, gt, or } from 'drizzle-orm'
import { schema, withUser, type Tx } from '@repo/db'
import { cardMediaExt, MEDIA_LIMITS, mediaRuleProblem, type MediaKind } from '@repo/db/publishing'
import type { RequestContext } from '../context.js'
import { ActionError, isUuid, originOf, type ActionDeps } from './deps.js'
import { lockCard, type PipelineCardRow } from './pipeline.js'

export type CardMediaRow = typeof schema.cardMedia.$inferSelect

/** Upload `pending` mais velho que isto não ocupa vaga (a rotina diária apaga). */
const PENDING_COUNTS_HOURS = 24
const media = schema.cardMedia

function port(deps: ActionDeps) {
  if (!deps.media) throw new ActionError('not_configured', 'mídia do card não configurada neste servidor')
  return deps.media
}

/** Card travado; publicando ou publicado não aceita mudar a mídia. */
async function editableCard(tx: Tx, ctx: RequestContext, cardId: string): Promise<PipelineCardRow> {
  const card = await lockCard(tx, ctx, cardId)
  assertMediaEditable(card)
  return card
}

/** Bloqueio por estado de publicação (as colunas chegam com a migration de publicação). */
export function assertMediaEditable(card: PipelineCardRow): void {
  const status = (card as { publishStatus?: string }).publishStatus
  if (status === 'publishing') throw new ActionError('conflict', 'o card está publicando; espere terminar')
  if (status === 'published') throw new ActionError('conflict', 'o card já foi publicado')
}

const countingMedia = (tx: Tx, ctx: RequestContext, cardId: string, now: Date) =>
  tx
    .select()
    .from(media)
    .where(
      and(
        eq(media.cardId, cardId),
        eq(media.companyId, ctx.companyId),
        or(
          eq(media.status, 'ready'),
          gt(media.createdAt, new Date(now.getTime() - PENDING_COUNTS_HOURS * 3_600_000)),
        ),
      ),
    )
    .orderBy(asc(media.position))

/**
 * Reserva a mídia (`pending`) e devolve a URL assinada de upload direto ao
 * Storage. Tipo, tamanho e quantidade pelas regras do formato atual; `pending`
 * recente conta na quantidade.
 */
export async function createCardMediaUpload(
  deps: ActionDeps,
  ctx: RequestContext,
  cardId: string,
  a: { kind: MediaKind; mime: string; bytes: number; width?: number; height?: number; durationSeconds?: number },
): Promise<{ media: CardMediaRow; upload: { url: string; token: string; path: string; expiresAt: Date } }> {
  const store = port(deps)
  const row = await withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await editableCard(tx, ctx, cardId)
    const existing = await countingMedia(tx, ctx, card.id, new Date())
    const problem = mediaRuleProblem(card.platform, card.format, existing, {
      kind: a.kind,
      mime: a.mime,
      bytes: a.bytes,
      durationSeconds: a.durationSeconds ?? null,
    })
    if (problem) throw new ActionError('invalid_body', problem)
    const id = randomUUID()
    const position = existing.reduce((m, e) => Math.max(m, e.position + 1), 0)
    const [inserted] = await tx
      .insert(media)
      .values({
        id,
        companyId: ctx.companyId,
        cardId: card.id,
        kind: a.kind,
        path: `${ctx.companyId}/${card.id}/${id}.${cardMediaExt(a.mime)}`,
        mime: a.mime,
        bytes: a.bytes,
        width: a.width ?? null,
        height: a.height ?? null,
        durationSeconds: a.durationSeconds === undefined ? null : String(a.durationSeconds),
        position,
        status: 'pending',
        ...originOf(ctx),
      })
      .returning()
    return inserted!
  })
  const upload = await store.createUploadUrl(row.path)
  return { media: row, upload: { ...upload, path: row.path } }
}

async function findMedia(tx: Tx, ctx: RequestContext, cardId: string, mediaId: string): Promise<CardMediaRow> {
  if (!isUuid(mediaId)) throw new ActionError('not_found')
  const [row] = await tx
    .select()
    .from(media)
    .where(and(eq(media.id, mediaId), eq(media.cardId, cardId), eq(media.companyId, ctx.companyId)))
  if (!row) throw new ActionError('not_found')
  return row
}

/**
 * Confere o objeto no Storage: ausente → `not_found`; tamanho ou tipo
 * diferentes do declarado, ou fora do limite → apaga linha e objeto e
 * `invalid_body`; senão `ready`.
 */
export async function completeCardMediaUpload(
  deps: ActionDeps,
  ctx: RequestContext,
  cardId: string,
  mediaId: string,
): Promise<CardMediaRow> {
  const store = port(deps)
  const current = await withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await editableCard(tx, ctx, cardId)
    return { card, row: await findMedia(tx, ctx, card.id, mediaId) }
  })
  if (current.row.status === 'ready') return current.row
  const stat = await store.stat(current.row.path)
  if (!stat) throw new ActionError('not_found', 'o arquivo não chegou ao Storage; envie de novo')
  const limit = MEDIA_LIMITS[current.row.kind].maxBytes
  const mismatch = stat.bytes !== current.row.bytes || stat.mime !== current.row.mime || stat.bytes > limit
  if (mismatch) {
    await withUser(deps.sql, ctx.userId, (tx) =>
      tx.delete(media).where(and(eq(media.id, current.row.id), eq(media.companyId, ctx.companyId))),
    )
    await store.remove([current.row.path]).catch(() => {})
    throw new ActionError('invalid_body', 'o arquivo enviado não bate com o declarado (tamanho ou tipo); envie de novo')
  }
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const [row] = await tx
      .update(media)
      .set({ status: 'ready' })
      .where(and(eq(media.id, current.row.id), eq(media.companyId, ctx.companyId)))
      .returning()
    if (!row) throw new ActionError('not_found')
    return row
  })
}

/** Apaga a mídia (o trigger põe o objeto na lixeira; aqui ainda tenta apagar na hora). */
export async function deleteCardMedia(deps: ActionDeps, ctx: RequestContext, cardId: string, mediaId: string): Promise<void> {
  const store = port(deps)
  const path = await withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockCard(tx, ctx, cardId)
    if ((card as { publishStatus?: string }).publishStatus === 'publishing') {
      throw new ActionError('conflict', 'o card está publicando; espere terminar')
    }
    const row = await findMedia(tx, ctx, card.id, mediaId)
    await tx.delete(media).where(and(eq(media.id, row.id), eq(media.companyId, ctx.companyId)))
    return row.path
  })
  await store.remove([path]).catch(() => {})
}

/** Reordena: a lista tem de ser exatamente a mídia do card. */
export async function reorderCardMedia(
  deps: ActionDeps,
  ctx: RequestContext,
  cardId: string,
  mediaIds: string[],
): Promise<CardMediaRow[]> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await editableCard(tx, ctx, cardId)
    const rows = await tx
      .select()
      .from(media)
      .where(and(eq(media.cardId, card.id), eq(media.companyId, ctx.companyId)))
    const ids = new Set(rows.map((r) => r.id))
    if (mediaIds.length !== ids.size || new Set(mediaIds).size !== mediaIds.length || mediaIds.some((id) => !ids.has(id))) {
      throw new ActionError('invalid_body', 'a lista tem de ter exatamente a mídia do card')
    }
    const out: CardMediaRow[] = []
    for (const [position, id] of mediaIds.entries()) {
      const [row] = await tx
        .update(media)
        .set({ position })
        .where(and(eq(media.id, id), eq(media.companyId, ctx.companyId)))
        .returning()
      out.push(row!)
    }
    return out
  })
}

/** Mídia do card por posição (leitura como o usuário). */
export async function listCardMedia(deps: ActionDeps, ctx: RequestContext, cardId: string): Promise<CardMediaRow[]> {
  if (!isUuid(cardId)) throw new ActionError('not_found')
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const [card] = await tx
      .select({ id: schema.pipelineCard.id })
      .from(schema.pipelineCard)
      .where(and(eq(schema.pipelineCard.id, cardId), eq(schema.pipelineCard.companyId, ctx.companyId)))
    if (!card) throw new ActionError('not_found')
    return tx
      .select()
      .from(media)
      .where(and(eq(media.cardId, cardId), eq(media.companyId, ctx.companyId)))
      .orderBy(asc(media.position))
  })
}

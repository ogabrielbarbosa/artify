import { randomUUID } from 'node:crypto'
import { and, eq, min, ne } from 'drizzle-orm'
import { schema, withUser, type Platform, type Tx } from '@repo/db'
import type { RequestContext } from '../context.js'
import { ActionError, isUuid, originOf, type ActionDeps } from './deps.js'
import { assertFormat, parseContent, type CardFormat } from './pipeline-content.js'
import { logActivity } from './slides.js'

const SLIDE_FORMATS = new Set<string>(['carousel', 'document'])

export type PipelineCardRow = typeof schema.pipelineCard.$inferSelect
export type CardStatus = (typeof schema.cardStatus.enumValues)[number]
type CardSource = (typeof schema.cardSource.enumValues)[number]
type CardPatch = Partial<typeof schema.pipelineCard.$inferInsert>

const card = schema.pipelineCard
/** Máximo de cards por `createPipelineCards` (o schema da tool usa o mesmo). */
export const MAX_BATCH = 10
/** Publicação agendada: de agora + 2 min a + 90 dias (vale para agendar e para mudar a data de um agendado). */
export const SCHEDULE_MIN_AHEAD_MS = 2 * 60_000
export const SCHEDULE_MAX_AHEAD_DAYS = 90

/** Data de um card agendado fora da janela → `invalid_body`. */
export function assertScheduleWindow(when: Date, now = Date.now()): void {
  if (when.getTime() < now + SCHEDULE_MIN_AHEAD_MS) {
    throw new ActionError('invalid_body', 'agende para daqui a pelo menos 2 minutos (ou cancele o agendamento; no MCP, use schedule_publication)')
  }
  if (when.getTime() > now + SCHEDULE_MAX_AHEAD_DAYS * 86_400_000) {
    throw new ActionError('invalid_body', `agende para no máximo ${SCHEDULE_MAX_AHEAD_DAYS} dias (no MCP, use schedule_publication)`)
  }
}

/** Máximo de caracteres de `research` (também vale para o texto após um append). */
export const MAX_RESEARCH = 50_000
/** Separador entre blocos de pesquisa acrescentados por `appendResearch`. */
const RESEARCH_SEPARATOR = '\n\n---\n\n'

function assertResearchSize(text: string): void {
  if (text.length > MAX_RESEARCH) {
    throw new ActionError('invalid_body', `research: no máximo ${MAX_RESEARCH} caracteres`)
  }
}

function cleanTitle(title: string): string {
  const t = title.trim()
  if (!t) throw new ActionError('invalid_body', 'title vazio')
  return t
}

/** `source_type` pelo `kind` da conta do post de origem; post de outra company → `not_found`. */
async function sourceOfPost(tx: Tx, ctx: RequestContext, postId: string): Promise<CardSource> {
  if (!isUuid(postId)) throw new ActionError('not_found')
  const [row] = await tx
    .select({ kind: schema.account.kind })
    .from(schema.post)
    .innerJoin(schema.account, eq(schema.account.id, schema.post.accountId))
    .where(and(eq(schema.post.id, postId), eq(schema.post.companyId, ctx.companyId)))
  if (!row) throw new ActionError('not_found')
  return row.kind
}

async function assertResearchIdea(tx: Tx, ctx: RequestContext, ideaId: string): Promise<void> {
  if (!isUuid(ideaId)) throw new ActionError('not_found')
  const [row] = await tx
    .select({ id: schema.researchIdea.id })
    .from(schema.researchIdea)
    .where(and(eq(schema.researchIdea.id, ideaId), eq(schema.researchIdea.companyId, ctx.companyId)))
  if (!row) throw new ActionError('not_found')
}

async function assertRedditPost(tx: Tx, ctx: RequestContext, redditPostId: string): Promise<void> {
  if (!isUuid(redditPostId)) throw new ActionError('not_found')
  const [row] = await tx
    .select({ id: schema.redditPost.id })
    .from(schema.redditPost)
    .where(and(eq(schema.redditPost.id, redditPostId), eq(schema.redditPost.companyId, ctx.companyId)))
  if (!row) throw new ActionError('not_found')
}

/** Posição de quem entra no topo da coluna: `min - 1`, ou 0 se vazia (sem contar `exceptId`). */
async function topPosition(tx: Tx, ctx: RequestContext, status: CardStatus, exceptId?: string): Promise<number> {
  const conds = [eq(card.companyId, ctx.companyId), eq(card.status, status)]
  if (exceptId) conds.push(ne(card.id, exceptId))
  const [row] = await tx
    .select({ top: min(card.position) })
    .from(card)
    .where(and(...conds))
  return row?.top == null ? 0 : row.top - 1
}

/** Card da company do contexto, travado até o fim da transação. */
export async function lockCard(tx: Tx, ctx: RequestContext, cardId: string): Promise<PipelineCardRow> {
  if (!isUuid(cardId)) throw new ActionError('not_found')
  const [row] = await tx
    .select()
    .from(card)
    .where(and(eq(card.id, cardId), eq(card.companyId, ctx.companyId)))
    .for('update')
  if (!row) throw new ActionError('not_found')
  return row
}

export type NewPipelineCard = {
  title: string
  platform: Platform
  format: CardFormat
  status?: CardStatus
  sourcePostId?: string
  sourceRedditPostId?: string
  /** Ideia da pesquisa do dia que originou o card (`source_type` `research`). */
  sourceResearchIdeaId?: string
  content?: unknown
  research?: string
  /** Card pai (mesma company); inexistente ou de outra company → `not_found` (`parent_card_id`). */
  parentCardId?: string
  /** Quando a pessoa pretende publicar (ISO 8601 com fuso); calendário. */
  plannedFor?: string | null
}

/** Data planejada: ISO 8601 com data e hora (ou só data); outra coisa → `invalid_body`. */
export function parsePlannedFor(v: string | null | undefined): Date | null | undefined {
  if (v === undefined || v === null) return v
  const ok = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/.test(v)
  const d = new Date(v.length === 10 ? `${v}T09:00:00-03:00` : v)
  if (!ok || Number.isNaN(d.getTime())) throw new ActionError('invalid_body', 'planned_for: use ISO 8601, ex. 2026-10-27T18:00:00-03:00')
  return d
}

/** Validação que não precisa do banco: uma origem só, título e `content` do formato. */
function prepareCard(a: NewPipelineCard) {
  const origins = [a.sourcePostId, a.sourceRedditPostId, a.sourceResearchIdeaId].filter((x) => x !== undefined)
  if (origins.length > 1) {
    throw new ActionError('invalid_body', 'use só uma origem: sourcePostId, sourceRedditPostId ou sourceResearchIdeaId')
  }
  assertFormat(a.platform, a.format)
  if (a.research !== undefined) assertResearchSize(a.research)
  return {
    ...a,
    title: cleanTitle(a.title),
    content: parseContent(a.format, a.content ?? {}),
    status: a.status ?? 'idea',
    plannedFor: parsePlannedFor(a.plannedFor) ?? null,
  }
}

/** Grava o card; `siblingGroupId` liga a um grupo de irmãos; sem `position`, entra no topo da coluna. */
async function insertCard(
  tx: Tx,
  ctx: RequestContext,
  a: ReturnType<typeof prepareCard> & { siblingGroupId?: string },
  position?: number,
): Promise<PipelineCardRow> {
  let sourceType: CardSource = 'free'
  if (a.sourcePostId !== undefined) {
    sourceType = await sourceOfPost(tx, ctx, a.sourcePostId)
  } else if (a.sourceRedditPostId !== undefined) {
    await assertRedditPost(tx, ctx, a.sourceRedditPostId)
    sourceType = 'reddit'
  } else if (a.sourceResearchIdeaId !== undefined) {
    await assertResearchIdea(tx, ctx, a.sourceResearchIdeaId)
    sourceType = 'research'
  }
  if (a.parentCardId !== undefined) {
    const found = isUuid(a.parentCardId)
      ? await tx
          .select({ id: card.id })
          .from(card)
          .where(and(eq(card.id, a.parentCardId), eq(card.companyId, ctx.companyId)))
      : []
    if (found.length === 0) throw new ActionError('not_found', 'parent_card_id')
  }
  const [row] = await tx
    .insert(card)
    .values({
      companyId: ctx.companyId,
      title: a.title,
      platform: a.platform,
      siblingGroupId: a.siblingGroupId ?? null,
      format: a.format,
      status: a.status,
      sourceType,
      sourcePostId: a.sourcePostId ?? null,
      sourceRedditPostId: a.sourceRedditPostId ?? null,
      sourceResearchIdeaId: a.sourceResearchIdeaId ?? null,
      content: a.content,
      research: (a.research ?? '').trim(),
      parentCardId: a.parentCardId ?? null,
      plannedFor: a.plannedFor,
      position: position ?? (await topPosition(tx, ctx, a.status)),
      ...originOf(ctx),
    })
    .returning()
  return row!
}

/**
 * Cria um card no topo da coluna (`status`, padrão `idea`). A origem é um post
 * do Instagram (`source_type` = kind da conta), um post do Reddit, uma ideia da pesquisa do dia ou nenhuma
 * (`free`); duas origens juntas são `invalid_body`. O `content` é validado pelo
 * schema do formato e completado com os defaults.
 */
export async function createPipelineCard(
  deps: ActionDeps,
  ctx: RequestContext,
  a: NewPipelineCard,
): Promise<PipelineCardRow> {
  const prepared = prepareCard(a)
  return withUser(deps.sql, ctx.userId, (tx) => insertCard(tx, ctx, prepared))
}

/**
 * `detail` com o índice do item: `cards.1.content.slides: …` (caminho do erro
 * do `content`) ou `cards.1: …`.
 */
function batchDetail(i: number, err: ActionError): string {
  if (!err.detail) return `cards.${i}`
  if (err.code === 'invalid_content') {
    return err.detail.startsWith('(content)')
      ? `cards.${i}.content${err.detail.slice('(content)'.length)}`
      : `cards.${i}.content.${err.detail}`
  }
  return `cards.${i}: ${err.detail}`
}

/**
 * Cria de 1 a `MAX_BATCH` cards (regras de `createPipelineCard`), tudo ou nada:
 * valida todos antes e grava numa transação só. Se algum falha, nenhum é criado
 * e o `detail` do erro começa com `cards.<índice>`. Os novos entram no topo de
 * cada coluna na ordem da lista (o primeiro listado fica em cima).
 */
export async function createPipelineCards(
  deps: ActionDeps,
  ctx: RequestContext,
  items: NewPipelineCard[],
): Promise<PipelineCardRow[]> {
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_BATCH) {
    throw new ActionError('invalid_body', `cards: de 1 a ${MAX_BATCH} itens`)
  }
  const atIndex = async <T>(i: number, fn: () => T | Promise<T>): Promise<T> => {
    try {
      return await fn()
    } catch (err) {
      if (err instanceof ActionError) throw new ActionError(err.code, batchDetail(i, err), err.data)
      throw err
    }
  }
  const prepared: ReturnType<typeof prepareCard>[] = []
  for (const [i, item] of items.entries()) prepared.push(await atIndex(i, () => prepareCard(item)))
  return withUser(deps.sql, ctx.userId, async (tx) => {
    // Por coluna: o bloco novo ocupa as posições logo acima do topo atual, na ordem listada.
    const next = new Map<CardStatus, number>()
    for (const status of new Set(prepared.map((p) => p.status))) {
      const count = prepared.filter((p) => p.status === status).length
      next.set(status, (await topPosition(tx, ctx, status)) - (count - 1))
    }
    const rows: PipelineCardRow[] = []
    for (const [i, item] of prepared.entries()) {
      const position = next.get(item.status)!
      next.set(item.status, position + 1)
      rows.push(await atIndex(i, () => insertCard(tx, ctx, item, position)))
    }
    return rows
  })
}

/**
 * Edita um card. `content` faz merge raso sobre o atual e o resultado é
 * validado pelo formato; trocar `format` recomeça do default do novo formato
 * (mais o `content` enviado junto). `publishedPostId` precisa ser post de conta
 * `own` da company (senão `invalid_post`) e move o card para `published`;
 * `null` desliga. Se a coluna efetiva muda, o card vai para o topo da nova
 * (mesma coluna mantém a posição). Com `expectedUpdatedAt` diferente do `updated_at` atual
 * (precisão de milissegundo) → `conflict`, sem gravar.
 */
export async function updatePipelineCard(
  deps: ActionDeps,
  ctx: RequestContext,
  cardId: string,
  a: {
    title?: string
    format?: CardFormat
    status?: CardStatus
    content?: Record<string, unknown>
    /** Substitui a pesquisa. Não combina com `appendResearch`. */
    research?: string
    /** Acrescenta à pesquisa, separado por `---`; só espaços = no-op. */
    appendResearch?: string
    publishedPostId?: string | null
    /** Data planejada (ISO 8601); `null` tira do calendário. */
    plannedFor?: string | null
    expectedUpdatedAt?: string
  },
): Promise<PipelineCardRow> {
  const expected = a.expectedUpdatedAt === undefined ? undefined : Date.parse(a.expectedUpdatedAt)
  if (expected !== undefined && Number.isNaN(expected)) {
    throw new ActionError('invalid_body', 'expectedUpdatedAt não é uma data ISO')
  }
  if (a.research !== undefined && a.appendResearch !== undefined) {
    throw new ActionError('invalid_body', 'use só research ou appendResearch')
  }
  if (a.research !== undefined) assertResearchSize(a.research)
  const plannedFor = parsePlannedFor(a.plannedFor)
  if (a.content !== undefined && (a.content === null || typeof a.content !== 'object' || Array.isArray(a.content))) {
    throw new ActionError('invalid_content', '(content): esperado um objeto')
  }

  return withUser(deps.sql, ctx.userId, async (tx) => {
    const current = await lockCard(tx, ctx, cardId)
    if (expected !== undefined && expected !== current.updatedAt.getTime()) throw new ActionError('conflict')
    // D: card publicando não muda; agendado precisa de data.
    if (current.publishStatus === 'publishing') throw new ActionError('conflict', 'o card está publicando; espere terminar')
    if (plannedFor === null && current.publishStatus === 'scheduled') {
      throw new ActionError('invalid_body', 'cancele o agendamento antes de tirar a data')
    }
    // Agendado: a data nova é o horário em que o worker publica; mesma janela do `schedulePublication`.
    if (plannedFor instanceof Date && current.publishStatus === 'scheduled') assertScheduleWindow(plannedFor)

    const patch: CardPatch = {}
    if (a.title !== undefined) patch.title = cleanTitle(a.title)

    if (a.format !== undefined) assertFormat(current.platform, a.format)
    if (a.format !== undefined && a.format !== current.format) {
      patch.format = a.format
      patch.content = parseContent(a.format, a.content ?? {})
    } else if (a.content !== undefined) {
      const base = current.content && typeof current.content === 'object' ? current.content : {}
      patch.content = parseContent(current.format, { ...base, ...a.content })
    }

    if (a.research !== undefined) {
      patch.research = a.research.trim()
    } else if (a.appendResearch !== undefined && a.appendResearch.trim() !== '') {
      const added = a.appendResearch.trim()
      // idempotente: um retry do mesmo texto não duplica a pesquisa
      if (!current.research.trimEnd().endsWith(added)) {
        const joined = current.research.trim() === '' ? added : `${current.research}${RESEARCH_SEPARATOR}${added}`
        assertResearchSize(joined)
        patch.research = joined
      }
    }

    if (a.status !== undefined) patch.status = a.status
    if (plannedFor !== undefined) patch.plannedFor = plannedFor

    if (a.publishedPostId === null) {
      patch.publishedPostId = null
    } else if (a.publishedPostId !== undefined) {
      if (!isUuid(a.publishedPostId)) throw new ActionError('invalid_post')
      const [own] = await tx
        .select({ id: schema.post.id, platform: schema.post.platform })
        .from(schema.post)
        .innerJoin(schema.account, eq(schema.account.id, schema.post.accountId))
        .where(
          and(
            eq(schema.post.id, a.publishedPostId),
            eq(schema.post.companyId, ctx.companyId),
            eq(schema.account.kind, 'own'),
          ),
        )
      if (!own) throw new ActionError('invalid_post')
      if (own.platform !== current.platform) {
        throw new ActionError('invalid_post', `o post é do ${own.platform} e o card é do ${current.platform}`)
      }
      patch.publishedPostId = own.id
      patch.status = 'published'
    }

    // Mudou de coluna (por `status` ou por ligar o post publicado): entra no topo da nova.
    if (patch.status !== undefined && patch.status !== current.status) {
      patch.position = await topPosition(tx, ctx, patch.status, current.id)
    }

    if (Object.keys(patch).length === 0) return current
    const [row] = await tx
      .update(card)
      .set(patch)
      .where(and(eq(card.id, current.id), eq(card.companyId, ctx.companyId)))
      .returning()
    // H: o editor aberto mostra o que o assistente mudou no carrossel.
    if (ctx.origin === 'mcp' && a.content !== undefined && patch.format === undefined && SLIDE_FORMATS.has(current.format)) {
      const fields = Object.keys(a.content)
      if (fields.length) {
        await logActivity(tx, ctx, { cardId: current.id, action: fields.includes('slides') ? 'slides_replaced' : 'meta_set', fields })
      }
    }
    return row!
  })
}

/** Apaga um card da company do contexto. */
export async function deletePipelineCard(deps: ActionDeps, ctx: RequestContext, cardId: string): Promise<void> {
  if (!isUuid(cardId)) throw new ActionError('not_found')
  const deleted = await withUser(deps.sql, ctx.userId, async (tx) => {
    const current = await lockCard(tx, ctx, cardId)
    if (current.publishStatus === 'publishing') throw new ActionError('conflict', 'o card está publicando; espere terminar')
    return tx
      .delete(card)
      .where(and(eq(card.id, cardId), eq(card.companyId, ctx.companyId)))
      .returning({ id: card.id })
  })
  if (deleted.length === 0) throw new ActionError('not_found')
}

/**
 * Move o card para a coluna `status`, entre `beforeCardId` (acima) e
 * `afterCardId` (abaixo): a posição é a média dos dois; com um só, ±1 dele;
 * sem nenhum, o topo da coluna. Vizinho que não está nessa coluna da company
 * → `not_found`.
 */
export async function reorderPipelineCard(
  deps: ActionDeps,
  ctx: RequestContext,
  cardId: string,
  a: { status: CardStatus; beforeCardId?: string | null; afterCardId?: string | null },
): Promise<PipelineCardRow> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const current = await lockCard(tx, ctx, cardId)

    const neighbor = async (id: string | null | undefined): Promise<number | null> => {
      if (id === undefined || id === null) return null
      if (!isUuid(id) || id === current.id) throw new ActionError('not_found')
      const [row] = await tx
        .select({ position: card.position })
        .from(card)
        .where(and(eq(card.id, id), eq(card.companyId, ctx.companyId), eq(card.status, a.status)))
      if (!row) throw new ActionError('not_found')
      return row.position
    }
    const before = await neighbor(a.beforeCardId)
    const after = await neighbor(a.afterCardId)

    let position: number
    if (before !== null && after !== null) position = (before + after) / 2
    else if (before !== null) position = before + 1
    else if (after !== null) position = after - 1
    else position = await topPosition(tx, ctx, a.status, current.id)

    const [row] = await tx
      .update(card)
      .set({ status: a.status, position })
      .where(and(eq(card.id, current.id), eq(card.companyId, ctx.companyId)))
      .returning()
    return row!
  })
}

/**
 * Cria, em `idea`, o irmão de um card em outra rede: mesmo `title`, `content`
 * vazio do formato e `research` copiada. Mesma rede do original ou formato fora da rede →
 * `invalid_format`. Os dois ficam no mesmo `sibling_group_id` (criado aqui se o
 * original ainda não tinha), na mesma transação.
 */
export async function adaptPipelineCard(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { cardId: string; platform: Platform; format: CardFormat },
): Promise<PipelineCardRow> {
  assertFormat(a.platform, a.format)
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const original = await lockCard(tx, ctx, a.cardId)
    if (original.platform === a.platform) {
      throw new ActionError('invalid_format', 'a adaptação precisa ser para outra rede')
    }
    const groupId = original.siblingGroupId ?? randomUUID()
    if (original.siblingGroupId === null) {
      await tx
        .update(card)
        .set({ siblingGroupId: groupId })
        .where(and(eq(card.id, original.id), eq(card.companyId, ctx.companyId)))
    }
    const prepared = prepareCard({ title: original.title, platform: a.platform, format: a.format, research: original.research })
    return insertCard(tx, ctx, { ...prepared, siblingGroupId: groupId })
  })
}

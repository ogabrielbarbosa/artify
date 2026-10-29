import { randomUUID } from 'node:crypto'
import { sql as dsql, type SQL } from 'drizzle-orm'
import { withUser, type Tx } from '@repo/db'
import type { RequestContext } from '../context.js'
import { ActionError, isUuid, originOf, type ActionDeps, type KnowledgeFilesPort } from './deps.js'

/** Base de conhecimento (spec 2026-10-29): artigos, PDFs e páginas lidos uma vez pelo worker. */
export const KNOWLEDGE_MAX_BYTES = 50 * 1024 * 1024
export const KNOWLEDGE_URL_MAX_CHARS = 4000
export const KNOWLEDGE_LIST_DEFAULT = 50
export const KNOWLEDGE_LIST_MAX = 200
export const KNOWLEDGE_READ_DEFAULT = 20_000
export const KNOWLEDGE_READ_MAX = 50_000
export const KNOWLEDGE_SEARCH_DEFAULT = 8
export const KNOWLEDGE_SEARCH_MAX = 20
export const KNOWLEDGE_FILE_TTL_SECONDS = 600
export const KNOWLEDGE_STATUSES = ['processing', 'ready', 'failed'] as const
export type KnowledgeStatus = (typeof KNOWLEDGE_STATUSES)[number]

const EMBEDDING_DIMENSIONS = 1536

export type KnowledgeListItem = {
  id: string
  input: 'url' | 'upload'
  url: string | null
  status: KnowledgeStatus
  error: string | null
  duplicate_of_id: string | null
  kind: 'pdf' | 'html' | null
  title: string | null
  authors: string[]
  year: number | null
  venue: string | null
  doi: string | null
  abstract: string | null
  no_text: boolean
  file_bytes: number | null
  /** ISO (UTC). */
  created_at: string
  processed_at: string | null
}

export type KnowledgeItemRead = KnowledgeListItem & {
  content: string | null
  offset: number
  next_offset: number | null
  content_chars: number | null
  content_truncated: boolean
}

const LIST_COLUMNS = dsql`k.id, k.input, k.url, k.status, k.error, k.duplicate_of_id, k.kind, k.title, k.authors, k.year, k.venue,
  k.doi, k.abstract, k.no_text, k.file_bytes::float8 as file_bytes, k.created_at, k.processed_at`

type Row = Omit<KnowledgeListItem, 'created_at' | 'processed_at'> & { created_at: Date | string; processed_at: Date | string | null }
const iso = (v: Date | string | null) => (v === null ? null : new Date(v).toISOString())
const toItem = (r: Row): KnowledgeListItem => ({
  ...r,
  file_bytes: r.file_bytes === null ? null : Number(r.file_bytes),
  created_at: iso(r.created_at)!,
  processed_at: iso(r.processed_at),
})

const files = (deps: ActionDeps): KnowledgeFilesPort => {
  if (!deps.knowledgeFiles) throw new ActionError('not_configured', 'Storage da base de conhecimento')
  return deps.knowledgeFiles
}

const intIn = (v: number | undefined, def: number, min: number, max: number) =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, Math.trunc(v!))) : def

async function findTx(tx: Tx, ctx: RequestContext, id: string, extra: SQL = dsql``): Promise<Row & Record<string, unknown>> {
  if (!isUuid(id)) throw new ActionError('not_found')
  const [row] = await tx.execute<Row & Record<string, unknown>>(dsql`
    select ${LIST_COLUMNS} ${extra} from public.knowledge_item k where k.id = ${id} and k.company_id = ${ctx.companyId}`)
  if (!row) throw new ActionError('not_found')
  return row
}

async function insertItem(tx: Tx, ctx: RequestContext, a: { id: string; input: 'url' | 'upload'; url: string | null; filePath: string | null }) {
  const o = originOf(ctx)
  await tx.execute(dsql`
    insert into public.knowledge_item (id, company_id, input, url, file_path, origin, origin_detail, created_by)
    values (${a.id}, ${ctx.companyId}, ${a.input}, ${a.url}, ${a.filePath}, ${o.origin}, ${o.originDetail}, ${o.createdBy})`)
  return toItem(await findTx(tx, ctx, a.id))
}

/** Cola um link (artigo, PDF ou página): cria o item `processing` e enfileira a leitura. */
export async function addKnowledgeLink(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { url: string },
): Promise<{ item: KnowledgeListItem; jobId: string }> {
  const raw = typeof a.url === 'string' ? a.url.trim() : ''
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new ActionError('invalid_url', 'cole o link completo, começando com https://')
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || raw.length > KNOWLEDGE_URL_MAX_CHARS) {
    throw new ActionError('invalid_url', 'o link precisa ser http(s) e ter até 4 000 caracteres')
  }
  const id = randomUUID()
  const item = await withUser(deps.sql, ctx.userId, (tx) => insertItem(tx, ctx, { id, input: 'url', url: raw, filePath: null }))
  try {
    const { jobId } = await deps.jobs.enqueueCollectKnowledge({ companyId: ctx.companyId, itemId: id, ...originOf(ctx) })
    return { item, jobId }
  } catch (err) {
    // Sem job o item ficaria "lendo…" para sempre.
    await withUser(deps.sql, ctx.userId, (tx) => tx.execute(dsql`delete from public.knowledge_item where id = ${id}`))
    throw err
  }
}

/** "Enviar PDF": cria o item e devolve a URL assinada para o navegador mandar o arquivo. */
export async function createKnowledgeUpload(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { filename: string; bytes: number },
): Promise<{ item: KnowledgeListItem; uploadUrl: string }> {
  const port = files(deps)
  if (typeof a.bytes !== 'number' || !Number.isInteger(a.bytes) || a.bytes < 1 || a.bytes > KNOWLEDGE_MAX_BYTES) {
    throw new ActionError('invalid_args', 'bytes: até 50 MB')
  }
  if (typeof a.filename !== 'string' || !/\.pdf$/i.test(a.filename.trim())) throw new ActionError('invalid_args', 'só PDF')
  const id = randomUUID()
  const path = `${ctx.companyId}/${id}.pdf`
  const item = await withUser(deps.sql, ctx.userId, (tx) => insertItem(tx, ctx, { id, input: 'upload', url: null, filePath: path }))
  try {
    const up = await port.createUploadUrl(path)
    return { item, uploadUrl: up.url }
  } catch (err) {
    await withUser(deps.sql, ctx.userId, (tx) => tx.execute(dsql`delete from public.knowledge_item where id = ${id}`))
    throw err
  }
}

/** Confere o PDF no Storage e enfileira a leitura. Já enfileirado → `conflict`; não é PDF → apaga e `invalid_content`. */
export async function completeKnowledgeUpload(deps: ActionDeps, ctx: RequestContext, a: { id: string }): Promise<{ jobId: string }> {
  const port = files(deps)
  const row = await withUser(deps.sql, ctx.userId, (tx) => findTx(tx, ctx, a.id, dsql`, k.file_path, k.job_id`))
  if (row.input !== 'upload') throw new ActionError('not_found')
  if (row.job_id || row.status !== 'processing') throw new ActionError('conflict', 'este envio já foi concluído')
  const path = row.file_path as string
  const stat = await port.stat(path)
  if (!stat) throw new ActionError('not_found', 'o arquivo não chegou ao Storage; envie de novo')
  if (stat.mime !== 'application/pdf' || stat.bytes > KNOWLEDGE_MAX_BYTES) {
    await withUser(deps.sql, ctx.userId, (tx) => tx.execute(dsql`delete from public.knowledge_item where id = ${row.id}`))
    await port.remove([path])
    throw new ActionError('invalid_content', 'o arquivo precisa ser PDF de até 50 MB')
  }
  return deps.jobs.enqueueCollectKnowledge({ companyId: ctx.companyId, itemId: row.id, ...originOf(ctx) })
}

export async function listKnowledge(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { status?: KnowledgeStatus; limit?: number; offset?: number },
): Promise<{ items: KnowledgeListItem[]; total: number }> {
  if (a.status !== undefined && !KNOWLEDGE_STATUSES.includes(a.status)) throw new ActionError('invalid_body', 'status inválido')
  const limit = intIn(a.limit, KNOWLEDGE_LIST_DEFAULT, 1, KNOWLEDGE_LIST_MAX)
  const offset = intIn(a.offset, 0, 0, Number.MAX_SAFE_INTEGER)
  const where = dsql`k.company_id = ${ctx.companyId} ${a.status ? dsql`and k.status = ${a.status}` : dsql``}`
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const rows = await tx.execute<Row>(dsql`
      select ${LIST_COLUMNS} from public.knowledge_item k where ${where} order by k.created_at desc, k.id limit ${limit} offset ${offset}`)
    const [count] = await tx.execute<{ n: number }>(dsql`select count(*)::int as n from public.knowledge_item k where ${where}`)
    return { items: [...rows].map(toItem), total: Number(count?.n ?? 0) }
  })
}

/** O item com uma fatia do texto (`offset`/`limit` em caracteres; padrão 20 000, máximo 50 000). */
export async function getKnowledgeItem(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { id: string; offset?: number; limit?: number },
): Promise<KnowledgeItemRead> {
  const offset = intIn(a.offset, 0, 0, Number.MAX_SAFE_INTEGER)
  const limit = intIn(a.limit, KNOWLEDGE_READ_DEFAULT, 1, KNOWLEDGE_READ_MAX)
  const row = await withUser(deps.sql, ctx.userId, (tx) =>
    findTx(
      tx,
      ctx,
      a.id,
      dsql`, substr(k.content, ${offset + 1}, ${limit}) as content_slice, k.content_chars, k.content_truncated,
        char_length(k.content) as stored_chars`,
    ),
  )
  const stored = row.stored_chars === null ? 0 : Number(row.stored_chars)
  const slice = (row.content_slice as string | null) ?? null
  const end = offset + (slice?.length ?? 0)
  const { content_slice: _s, stored_chars: _c, content_chars, content_truncated, ...rest } = row
  return {
    ...toItem(rest as Row),
    content: slice,
    offset,
    next_offset: end < stored ? end : null,
    content_chars: content_chars === null ? null : Number(content_chars),
    content_truncated: Boolean(content_truncated),
  }
}

/** Busca por significado nos itens prontos (embedding de título + resumo). Sem Gemini → `not_configured`. */
export async function searchKnowledge(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { query: string; limit?: number },
): Promise<(KnowledgeListItem & { similarity: number })[]> {
  if (!deps.ai) throw new ActionError('not_configured', 'busca sem Gemini configurado')
  const query = typeof a.query === 'string' ? a.query.trim() : ''
  if (!query) throw new ActionError('invalid_body', 'query vazia')
  const limit = intIn(a.limit, KNOWLEDGE_SEARCH_DEFAULT, 1, KNOWLEDGE_SEARCH_MAX)
  const embedding = await deps.ai.embed(query)
  if (embedding.length !== EMBEDDING_DIMENSIONS || !embedding.every(Number.isFinite)) {
    throw new Error(`searchKnowledge: embedding com ${embedding.length} dimensões (esperado ${EMBEDDING_DIMENSIONS})`)
  }
  const rows = await withUser(deps.sql, ctx.userId, (tx) =>
    tx.execute<Row & { similarity: number }>(dsql`
      select ${LIST_COLUMNS}, s.similarity
      from public.search_knowledge(${ctx.companyId}::uuid, ${`[${embedding.join(',')}]`}::extensions.vector, ${limit}::int) s
      join public.knowledge_item k on k.id = s.item_id
      order by s.similarity desc, k.id`),
  )
  return [...rows].map((r) => ({ ...toItem(r), similarity: Number(r.similarity) }))
}

/** Apaga o item; o arquivo vai para a lixeira (trigger) e sai na rotina das 3h30. */
export async function deleteKnowledgeItem(deps: ActionDeps, ctx: RequestContext, a: { id: string }): Promise<void> {
  await withUser(deps.sql, ctx.userId, async (tx) => {
    const row = await findTx(tx, ctx, a.id)
    await tx.execute(dsql`delete from public.knowledge_item where id = ${row.id}`)
  })
}

/** URL assinada (10 min) do arquivo guardado. */
export async function knowledgeFileUrl(deps: ActionDeps, ctx: RequestContext, a: { id: string }): Promise<{ url: string }> {
  const port = files(deps)
  const row = await withUser(deps.sql, ctx.userId, (tx) => findTx(tx, ctx, a.id, dsql`, k.file_path`))
  if (!row.file_path) throw new ActionError('not_found', 'este item não tem arquivo guardado')
  return { url: await port.createDownloadUrl(row.file_path as string, KNOWLEDGE_FILE_TTL_SECONDS) }
}

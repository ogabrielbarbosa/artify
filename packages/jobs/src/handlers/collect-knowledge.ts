import { createHash, randomUUID } from 'node:crypto'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  DocumentError,
  downloadDocument,
  extractHtml,
  extractPdfText,
  type DocumentErrorCode,
} from '@repo/integrations'
import type { Sql } from '@repo/db'
import { KNOWLEDGE_CONTENT_MAX_CHARS, KNOWLEDGE_MAX_BYTES, KNOWLEDGE_MIN_TEXT_CHARS } from '../config.js'
import type { JobDeps } from '../deps.js'
import { extractMetadata, type KnowledgeMetadata } from '../knowledge/metadata.js'
import { failJob, finishJob, isCanceled, markJobRunning } from '../store/jobs.js'

export type CollectKnowledgeData = { companyId: string; jobId: string; itemId: string }

/** O download e a extração, injetáveis nos testes (padrão: os reais do `@repo/integrations`). */
export type DocumentsPort = {
  download: typeof downloadDocument
  pdfText: typeof extractPdfText
  html: typeof extractHtml
}
export const realDocuments: DocumentsPort = { download: downloadDocument, pdfText: extractPdfText, html: extractHtml }

type KnowledgeError = DocumentErrorCode | 'duplicate' | 'extract_failed'

type ItemRow = { id: string; input: 'url' | 'upload'; url: string | null; status: string; file_path: string | null }

async function streamBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const isPdf = (bytes: Uint8Array) => new TextDecoder().decode(bytes.subarray(0, 8)).startsWith('%PDF-')

async function failItem(sql: Sql, data: CollectKnowledgeData, error: KnowledgeError, extra: { duplicateOf?: string; dropFile?: boolean } = {}) {
  await sql`
    update public.knowledge_item set status = 'failed', error = ${error}, processed_at = now(),
      duplicate_of_id = ${extra.duplicateOf ?? null}
      ${extra.dropFile ? sql`, file_path = null, file_bytes = null` : sql``}
    where id = ${data.itemId} and company_id = ${data.companyId}`
  await failJob(sql, data.jobId, error)
}

async function existingReady(sql: Sql, data: CollectKnowledgeData, sha: string): Promise<string | null> {
  const [r] = await sql<{ id: string }[]>`
    select id from public.knowledge_item
    where company_id = ${data.companyId} and content_sha256 = ${sha} and status = 'ready' and id <> ${data.itemId} limit 1`
  return r?.id ?? null
}

/**
 * Lê o item da base de conhecimento uma vez: baixa o link (ou lê o PDF enviado), guarda o arquivo no
 * bucket `knowledge-files`, extrai o texto, pede os metadados ao Gemini e grava o embedding de
 * título + resumo. Falhas do link e do conteúdo são definitivas (item e job `failed`, sem lançar);
 * erro de Storage ou banco lança (retry do pg-boss).
 */
export async function collectKnowledge(deps: JobDeps, data: CollectKnowledgeData): Promise<void> {
  const { sql } = deps
  const docs = deps.documents ?? realDocuments
  const store = deps.knowledgeFiles
  if (await isCanceled(sql, data.jobId)) return
  const [item] = await sql<ItemRow[]>`
    select id, input, url, status, file_path from public.knowledge_item where id = ${data.itemId} and company_id = ${data.companyId}`
  if (!item || item.status !== 'processing') return
  if (!store) {
    await failJob(sql, data.jobId, 'not_configured')
    return
  }
  await markJobRunning(sql, data.jobId)

  // 1. Bytes do documento (e o arquivo no Storage).
  let kind: 'pdf' | 'html'
  let bytes: Uint8Array
  let path: string
  if (item.input === 'url') {
    try {
      const doc = await docs.download(item.url!, { maxBytes: KNOWLEDGE_MAX_BYTES })
      kind = doc.kind
      bytes = doc.bytes
    } catch (err) {
      if (err instanceof DocumentError) return failItem(sql, data, err.code)
      throw err
    }
    path = `${data.companyId}/${data.itemId}.${kind}`
    await store.put(path, bytes, kind === 'pdf' ? 'application/pdf' : 'text/html')
    const kept = await sql`
      update public.knowledge_item set file_path = ${path}, file_bytes = ${bytes.byteLength}
      where id = ${data.itemId} and company_id = ${data.companyId} returning id`
    // Apagado (ou cancelado) durante o download: o trigger não viu o arquivo, então ele sai aqui.
    if (kept.length === 0) {
      await store.remove([path])
      return failJob(sql, data.jobId, 'item_deleted')
    }
  } else {
    path = item.file_path!
    bytes = await streamBytes(await store.open(path))
    if (!isPdf(bytes)) return failItem(sql, data, 'unsupported_type')
    kind = 'pdf'
    await sql`update public.knowledge_item set file_bytes = ${bytes.byteLength} where id = ${data.itemId}`
  }
  if (await isCanceled(sql, data.jobId)) return

  // 2. Mesmo arquivo já na base → duplicata (o objeto novo sai).
  const sha = sha256(bytes)
  const dupOf = await existingReady(sql, data, sha)
  if (dupOf) {
    await store.remove([path])
    return failItem(sql, data, 'duplicate', { duplicateOf: dupOf, dropFile: true })
  }

  // 3. Texto e metadados (só se o item ainda existe: o Gemini custa).
  const [alive] = await sql`select 1 from public.knowledge_item where id = ${data.itemId} and company_id = ${data.companyId}`
  if (!alive) return failJob(sql, data.jobId, 'item_deleted')
  let text: string
  let meta: KnowledgeMetadata
  const tmp = join(deps.tmpDir, `knowledge-${randomUUID()}.pdf`)
  try {
    if (kind === 'pdf') {
      text = (await docs.pdfText(bytes)).text
      await writeFile(tmp, bytes)
      meta = await extractMetadata(deps.ai, { kind: 'pdf', pdfPath: tmp })
    } else {
      const html = docs.html(new TextDecoder().decode(bytes), item.url ?? '')
      text = html.text
      meta = await extractMetadata(deps.ai, { kind: 'html', url: item.url ?? '', meta: html.meta, text: html.text })
      if (!meta.title && html.title) meta = { ...meta, title: html.title }
    }
  } catch (err) {
    console.error(`collect_knowledge ${data.itemId}: extração falhou`, err)
    return failItem(sql, data, 'extract_failed')
  } finally {
    await rm(tmp, { force: true })
  }

  const noText = kind === 'pdf' && text.length < KNOWLEDGE_MIN_TEXT_CHARS
  const content = noText ? null : text.slice(0, KNOWLEDGE_CONTENT_MAX_CHARS)
  let embedding: number[]
  try {
    embedding = await deps.ai.embed(`${meta.title}\n\n${meta.abstract ?? text.slice(0, 1500)}`)
  } catch (err) {
    console.error(`collect_knowledge ${data.itemId}: embedding falhou`, err)
    return failItem(sql, data, 'extract_failed')
  }

  // 4. Grava. A unique parcial do hash pega a corrida entre duas leituras do mesmo arquivo.
  try {
    await sql`
      update public.knowledge_item set
        status = 'ready', error = null, kind = ${kind}, title = ${meta.title || null}, authors = ${meta.authors},
        year = ${meta.year}, venue = ${meta.venue}, doi = ${meta.doi}, abstract = ${meta.abstract},
        content = ${content}, content_chars = ${noText ? null : text.length},
        content_truncated = ${!noText && text.length > KNOWLEDGE_CONTENT_MAX_CHARS}, no_text = ${noText},
        content_sha256 = ${sha}, embedding = ${`[${embedding.join(',')}]`}::extensions.vector, processed_at = now()
      where id = ${data.itemId} and company_id = ${data.companyId}`
  } catch (err) {
    if ((err as { code?: string }).code !== '23505') throw err
    const winner = await existingReady(sql, data, sha)
    await store.remove([path])
    return failItem(sql, data, 'duplicate', { ...(winner ? { duplicateOf: winner } : {}), dropFile: true })
  }
  await finishJob(sql, data.jobId)
}

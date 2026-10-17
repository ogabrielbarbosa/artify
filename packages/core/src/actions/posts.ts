import { and, eq, inArray, sql as dsql } from 'drizzle-orm'
import { schema, withUser, type Platform } from '@repo/db'
import type { RequestContext } from '../context.js'
import { ActionError, isUuid, originOf, type ActionDeps } from './deps.js'

const MAX_IDS = 50
const SEARCH_DEFAULT_LIMIT = 20
const SEARCH_MAX_LIMIT = 50
const EMBEDDING_DIMENSIONS = 1536
const PLATFORMS: readonly Platform[] = ['instagram', 'linkedin']
const KINDS = ['own', 'rival', 'reference'] as const

export type PostSearchHit = { postId: string; similarity: number }

/** De 1 a 50 ids, sem repetição (na ordem em que vieram). */
function checkIds(postIds: string[]): string[] {
  if (!Array.isArray(postIds) || postIds.length === 0 || postIds.length > MAX_IDS) {
    throw new ActionError('invalid_body', `postIds: de 1 a ${MAX_IDS} ids`)
  }
  return [...new Set(postIds)]
}

/**
 * Apaga posts da company do contexto; snapshots e análises vão junto
 * (cascata), cards que apontavam para eles ficam sem o post. Id inexistente,
 * inválido ou de outra company é ignorado: a contagem diz quantos saíram.
 */
export async function deletePosts(
  deps: ActionDeps,
  ctx: RequestContext,
  postIds: string[],
): Promise<{ deleted: number }> {
  const ids = checkIds(postIds).filter(isUuid)
  if (ids.length === 0) return { deleted: 0 }
  const rows = await withUser(deps.sql, ctx.userId, (tx) =>
    tx
      .delete(schema.post)
      .where(and(inArray(schema.post.id, ids), eq(schema.post.companyId, ctx.companyId)))
      .returning({ id: schema.post.id }),
  )
  return { deleted: rows.length }
}

/**
 * Reanalisa posts da company do contexto: um job `reanalyze_post` por post,
 * que busca a mídia de novo (o link antigo expira) e substitui a análise do
 * mesmo modelo. O `analysis_status` vira `pending` junto com a criação do job
 * (o port grava os dois na mesma transação). Qualquer id que não seja da
 * company → `not_found`, sem enfileirar nenhum.
 */
export async function reanalyzePosts(
  deps: ActionDeps,
  ctx: RequestContext,
  postIds: string[],
): Promise<{ jobIds: string[] }> {
  const ids = checkIds(postIds)
  if (!ids.every(isUuid)) throw new ActionError('not_found')
  const found = await withUser(deps.sql, ctx.userId, (tx) =>
    tx
      .select({ id: schema.post.id })
      .from(schema.post)
      .where(and(inArray(schema.post.id, ids), eq(schema.post.companyId, ctx.companyId))),
  )
  if (found.length !== ids.length) throw new ActionError('not_found')

  const origin = originOf(ctx)
  const jobIds: string[] = []
  for (const postId of ids) {
    const { jobId } = await deps.jobs.enqueueReanalyze({ companyId: ctx.companyId, postId, ...origin })
    jobIds.push(jobId)
  }
  return { jobIds }
}

/**
 * Busca semântica nos posts analisados da company do contexto, pela
 * similaridade de cosseno entre o embedding da `query` e o das análises
 * (`search_posts`, security invoker). `platform` filtra pela rede (sem ele, todas). `limit` padrão 20, limitado a 1..50.
 * Sem `deps.ai` → `not_configured`.
 */
export async function searchPosts(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { query: string; kind?: 'own' | 'rival' | 'reference'; platform?: Platform; limit?: number },
): Promise<PostSearchHit[]> {
  if (!deps.ai) throw new ActionError('not_configured', 'busca sem Gemini configurado')
  const query = typeof a.query === 'string' ? a.query.trim() : ''
  if (!query) throw new ActionError('invalid_body', 'query vazia')
  if (a.kind !== undefined && !KINDS.includes(a.kind)) throw new ActionError('invalid_body', 'kind inválido')
  if (a.platform !== undefined && !PLATFORMS.includes(a.platform)) throw new ActionError('invalid_body', 'platform inválida')
  const raw = a.limit ?? SEARCH_DEFAULT_LIMIT
  if (!Number.isFinite(raw)) throw new ActionError('invalid_body', 'limit inválido')
  const limit = Math.min(SEARCH_MAX_LIMIT, Math.max(1, Math.trunc(raw)))

  const embedding = await deps.ai.embed(query)
  // O Postgres ignora o (1536) do tipo no parâmetro da função: a dimensão é conferida aqui.
  if (embedding.length !== EMBEDDING_DIMENSIONS || !embedding.every(Number.isFinite)) {
    throw new Error(`searchPosts: embedding com ${embedding.length} dimensões (esperado ${EMBEDDING_DIMENSIONS})`)
  }
  const vector = `[${embedding.join(',')}]`

  const rows = await withUser(deps.sql, ctx.userId, (tx) =>
    tx.execute<{ post_id: string; similarity: number }>(dsql`
      select post_id, similarity from public.search_posts(
        ${ctx.companyId}::uuid,
        ${vector}::extensions.vector,
        ${a.kind ?? null}::public.account_kind,
        ${limit}::int,
        ${a.platform ?? null}::public.platform
      )
    `),
  )
  return [...rows].map((r) => ({ postId: r.post_id, similarity: Number(r.similarity) }))
}

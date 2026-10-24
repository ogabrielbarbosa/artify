import { and, eq } from 'drizzle-orm'
import { createServiceDb, schema } from '@repo/db'
import type { Post } from '@repo/integrations'
import { ownSourceFor } from '../connections/own-source.js'
import type { AnalyzePostData, JobDeps } from '../deps.js'
import { failJob, startJob } from '../store/jobs.js'
import { upsertPosts } from '../store/posts.js'
import { markAnalysisFailed } from './analyze-post.js'
import { withApifyVideo } from './ingest-account.js'

export type ReanalyzePostData = { companyId: string; jobId: string; postId: string }

/**
 * Worker de `reanalyze_post`. As URLs de mídia expiram, então o
 * post é buscado de novo pelo link (métricas atualizadas e um snapshot novo)
 * e a análise vai para `analyze_post` com `replace`. Post que sumiu (apagado
 * no app ou no Instagram) é definitivo: job `failed` com `not_found`, sem
 * lançar, e o post volta ao estado da análise anterior (ou `failed`, se não
 * havia). Erro do Apify lança e o pg-boss faz o retry.
 */
export async function reanalyzePost(deps: JobDeps, data: ReanalyzePostData): Promise<void> {
  const db = createServiceDb(deps.sql)
  const [post] = await db
    .select({
      url: schema.post.url,
      accountId: schema.post.accountId,
      platform: schema.post.platform,
      externalId: schema.post.externalId,
      platformData: schema.post.platformData,
    })
    .from(schema.post)
    .where(and(eq(schema.post.id, data.postId), eq(schema.post.companyId, data.companyId)))
  if (!post) {
    await failJob(deps.sql, data.jobId, 'not_found')
    return
  }

  const official = await officialFetch(deps, post)
  const fresh = official ?? (post.url ? await deps.platforms[post.platform].fetchPost(post.url) : null)
  // Outro post devolvido no lugar deste (ex.: o actor do LinkedIn lista o perfil) não pode sobrescrevê-lo.
  if (!fresh || fresh.externalId !== post.externalId) {
    await markAnalysisFailed(deps, { postId: data.postId, companyId: data.companyId, jobId: null }, 'not_found')
    await failJob(deps.sql, data.jobId, 'not_found')
    return
  }

  // O externalId já foi conferido acima: o upsert atualiza esta linha, nunca cria outra.
  await upsertPosts(deps.sql, {
    companyId: data.companyId,
    accountId: post.accountId,
    platform: post.platform,
    jobId: data.jobId,
    posts: [fresh],
    capturedAt: deps.now(),
    ...(official ? { source: 'official_basic' as const } : {}),
  })

  await startJob(deps.sql, data.jobId, 1)
  const payload: AnalyzePostData = {
    postId: data.postId,
    companyId: data.companyId,
    jobId: data.jobId,
    media: fresh.media,
    replace: true,
  }
  await deps.enqueue('analyze_post', payload)
}

/**
 * F — post da conta própria conectada com `ig_media_id`: a mídia vem do oficial
 * (`media_url` novo). Sem conexão, sem id ou com erro, `null` (Apify de sempre).
 */
async function officialFetch(
  deps: JobDeps,
  post: { accountId: string; platform: 'instagram' | 'linkedin'; platformData: unknown },
): Promise<Post | null> {
  const mediaId = (post.platformData as { ig_media_id?: unknown } | null)?.ig_media_id
  if (post.platform !== 'instagram' || typeof mediaId !== 'string') return null
  const [acc] = await deps.sql<{ kind: string; handle: string }[]>`select kind, handle from public.account where id = ${post.accountId}`
  if (!acc) return null
  const own = await ownSourceFor(deps, { id: post.accountId, kind: acc.kind, platform: 'instagram', handle: acc.handle })
  if (own.kind !== 'official') return null
  try {
    const fresh = await own.source.fetchPost(mediaId)
    // Áudio licenciado: a Meta omite o vídeo; o Apify completa, como na ingestão.
    return fresh && fresh.format === 'reel' && !fresh.media.videoUrl ? await withApifyVideo(deps, fresh) : fresh
  } catch (err) {
    console.error(`reanalyze: mídia ${mediaId} pelo oficial:`, err instanceof Error ? err.message : err)
    return null
  }
}

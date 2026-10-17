import { and, eq } from 'drizzle-orm'
import { createServiceDb, schema } from '@repo/db'
import type { AnalyzePostData, JobDeps } from '../deps.js'
import { failJob, startJob } from '../store/jobs.js'
import { upsertPosts } from '../store/posts.js'
import { markAnalysisFailed } from './analyze-post.js'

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
    .select({ url: schema.post.url, accountId: schema.post.accountId, platform: schema.post.platform, externalId: schema.post.externalId })
    .from(schema.post)
    .where(and(eq(schema.post.id, data.postId), eq(schema.post.companyId, data.companyId)))
  if (!post) {
    await failJob(deps.sql, data.jobId, 'not_found')
    return
  }

  const fresh = post.url ? await deps.platforms[post.platform].fetchPost(post.url) : null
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

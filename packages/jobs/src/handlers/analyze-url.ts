import { and, eq } from 'drizzle-orm'
import { createServiceDb, schema, type Origin, type Platform } from '@repo/db'
import type { AnalyzePostData, JobDeps } from '../deps.js'
import { failJob, isCanceled, startJob } from '../store/jobs.js'
import { saveJobItems } from '../store/job-items.js'
import { upsertPosts } from '../store/posts.js'
import { storeThumbnails } from '../store/thumbs.js'

export type AnalyzeUrlData = {
  companyId: string
  jobId: string
  url: string
  platform: Platform
  createdBy: string | null
  origin: Origin
  originDetail: string | null
}

/**
 * Post avulso por link. Reaproveita a conta do autor se já existir (própria,
 * rival ou referência); senão cria uma `reference`, que o `dailySync` ignora.
 * Post apagado/privado é definitivo (job `failed`, sem lançar); erro do Apify lança.
 */
export async function analyzeUrl(deps: JobDeps, data: AnalyzeUrlData): Promise<void> {
  // Payload legado: jobs enfileirados antes do registro de plataformas não têm `platform`.
  const platform: Platform = (data as { platform?: Platform }).platform ?? 'instagram'
  if (await isCanceled(deps.sql, data.jobId)) return
  const post = await deps.platforms[platform].fetchPost(data.url)
  if (!post) {
    await failJob(deps.sql, data.jobId, 'not_found')
    return
  }

  const db = createServiceDb(deps.sql)
  const handle = post.ownerHandle.toLowerCase()
  // on conflict do nothing + select: duas análises do mesmo autor desconhecido não disputam a unique.
  await db
    .insert(schema.account)
    .values({
      companyId: data.companyId,
      platform,
      handle,
      kind: 'reference',
      origin: data.origin,
      originDetail: data.originDetail,
      createdBy: data.createdBy,
    })
    .onConflictDoNothing({ target: [schema.account.companyId, schema.account.platform, schema.account.handle] })
  const [account] = await db
    .select({ id: schema.account.id })
    .from(schema.account)
    .where(
      and(
        eq(schema.account.companyId, data.companyId),
        eq(schema.account.platform, platform),
        eq(schema.account.handle, handle),
      ),
    )
  const accountId = account!.id

  await db
    .update(schema.job)
    .set({ accountId })
    .where(and(eq(schema.job.id, data.jobId), eq(schema.job.companyId, data.companyId)))

  const [upserted] = await upsertPosts(deps.sql, {
    companyId: data.companyId,
    accountId,
    platform,
    jobId: data.jobId,
    posts: [post],
    capturedAt: deps.now(),
  })
  const postId = upserted!.postId
  await saveJobItems(deps.sql, {
    companyId: data.companyId,
    jobId: data.jobId,
    source: 'apify',
    items: [{ position: 0, externalId: post.externalId, postId, fate: upserted!.isNew ? 'new' : 'existing', raw: post.raw }],
  })
  await storeThumbnails(deps, { companyId: data.companyId, posts: [upserted!] })
  if (await isCanceled(deps.sql, data.jobId)) return

  const [row] = await db
    .select({ analysisStatus: schema.post.analysisStatus })
    .from(schema.post)
    .where(and(eq(schema.post.id, postId), eq(schema.post.companyId, data.companyId)))
  if (row!.analysisStatus === 'done') {
    await startJob(deps.sql, data.jobId, 0)
    return
  }

  await startJob(deps.sql, data.jobId, 1)
  const payload: AnalyzePostData = { postId, companyId: data.companyId, jobId: data.jobId, media: post.media }
  await deps.enqueue('analyze_post', payload)
}

import { and, eq, ne } from 'drizzle-orm'
import { createServiceDb, schema } from '@repo/db'
import { analyzeReel, analyzeSlides } from '../analysis/analyze.js'
import type { AnalyzePostData, JobDeps } from '../deps.js'
import { DownloadError } from '../media.js'
import { incrementProgress } from '../store/jobs.js'

type PostAnalysisRow = typeof schema.postAnalysis.$inferInsert
type AnalysisFields = Omit<PostAnalysisRow, 'id' | 'companyId' | 'postId' | 'model' | 'embedding' | 'createdAt'>

/** Texto do embedding: resumo + gancho, sem "null" quando falta algum. */
const embeddingText = (summary: string | null, hook: string | null | undefined) =>
  [summary, hook]
    .map((s) => s?.trim())
    .filter(Boolean)
    .join(' ')

/**
 * Worker de `analyze_post`. Reel vai pelo vídeo inteiro, carrossel e imagem
 * pelos slides. Download recusado (link expirado, post apagado) e post sem
 * mídia são definitivos: o post fica `failed` e o job pai avança. Qualquer
 * outro erro lança e o pg-boss faz o retry. Cada execução que termina avança o
 * job exatamente uma vez, mesmo quando a análise desse (post, model) já existia.
 */
export async function analyzePost(deps: JobDeps, data: AnalyzePostData): Promise<void> {
  const db = createServiceDb(deps.sql)
  const [post] = await db
    .select({ format: schema.post.format, caption: schema.post.caption })
    .from(schema.post)
    .where(and(eq(schema.post.id, data.postId), eq(schema.post.companyId, data.companyId)))
  if (!post) {
    // Post apagado depois de enfileirar: nada a analisar, mas o job não pode ficar esperando.
    if (data.jobId) await incrementProgress(deps.sql, data.jobId)
    return
  }

  let fields: AnalysisFields
  let hook: string | null | undefined
  try {
    if (post.format === 'reel') {
      if (!data.media.videoUrl) return markAnalysisFailed(deps, data, 'no_media')
      const r = await analyzeReel(deps, { caption: post.caption, videoUrl: data.media.videoUrl })
      fields = {
        transcript: r.transcript,
        slides: null,
        spokenHook: r.spoken_hook,
        hookFramework: r.hook_framework,
        hookStructure: r.hook_structure,
        textHook: r.text_hook,
        visualHookGraphic: r.visual_hook_graphic,
        visualHookMovement: r.visual_hook_movement,
        visualHookLayout: r.visual_hook_layout,
        visualFormat: r.visual_format,
        audioHookStructure: r.audio_hook_structure,
        audioHookSpecifics: r.audio_hook_specifics,
        topic: r.topic,
        topicSummary: r.topic_summary,
        contentStructure: r.content_structure,
        cta: r.cta,
      }
      hook = r.spoken_hook
    } else {
      if (data.media.slideUrls.length === 0) return markAnalysisFailed(deps, data, 'no_media')
      const s = await analyzeSlides(deps, { caption: post.caption, slideUrls: data.media.slideUrls })
      fields = {
        transcript: null,
        slides: s.slides,
        hookFramework: s.hook_framework,
        topic: s.topic,
        topicSummary: s.topic_summary,
        contentStructure: s.content_structure,
        cta: s.cta,
      }
      hook = s.slides[0]?.text
    }
  } catch (err) {
    if (err instanceof DownloadError) return markAnalysisFailed(deps, data, `download_failed: HTTP ${err.status}`)
    throw err
  }

  const text = embeddingText(fields.topicSummary ?? null, hook)
  const embedding = text ? await deps.ai.embed(text) : null

  await db
    .insert(schema.postAnalysis)
    .values({ companyId: data.companyId, postId: data.postId, model: deps.ai.analysisModel, embedding, ...fields })
    .onConflictDoNothing({ target: [schema.postAnalysis.postId, schema.postAnalysis.model] })
  await db
    .update(schema.post)
    .set({ analysisStatus: 'done', analysisError: null })
    .where(and(eq(schema.post.id, data.postId), eq(schema.post.companyId, data.companyId)))
  // Job já fechado (succeeded/failed) não muda: `increment_job_progress` só
  // mexe em `queued`/`running`. Ver a janela de contagem em `collectAccount`.
  if (data.jobId) await incrementProgress(deps.sql, data.jobId)
}

/**
 * Falha definitiva (ou retries esgotados, via dead letter): grava o erro e
 * avança o job uma vez. Post que já está `done` (reanálise que falhou) fica
 * como está: a análise anterior continua valendo e nada é sobrescrito.
 */
export async function markAnalysisFailed(deps: JobDeps, data: AnalyzePostData, error: string): Promise<void> {
  await createServiceDb(deps.sql)
    .update(schema.post)
    .set({ analysisStatus: 'failed', analysisError: error })
    .where(
      and(
        eq(schema.post.id, data.postId),
        eq(schema.post.companyId, data.companyId),
        ne(schema.post.analysisStatus, 'done'),
      ),
    )
  if (data.jobId) await incrementProgress(deps.sql, data.jobId)
}

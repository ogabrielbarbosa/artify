import { and, eq, ne, sql as dsql } from 'drizzle-orm'
import { createServiceDb, schema } from '@repo/db'
import { analyzeReel, analyzeSlides, analyzeText } from '../analysis/analyze.js'
import type { AnalyzePostData, JobDeps } from '../deps.js'
import { DownloadError } from '../media.js'
import { incrementProgress, isCanceled } from '../store/jobs.js'

type PostAnalysisRow = typeof schema.postAnalysis.$inferInsert
type AnalysisFields = Omit<PostAnalysisRow, 'id' | 'companyId' | 'postId' | 'model' | 'embedding' | 'createdAt'>

/** Todos os campos nulos: na substituição, o que o formato novo não preenche não fica com o valor antigo. */
const NO_FIELDS: Required<{ [K in keyof AnalysisFields]: null }> = {
  transcript: null,
  slides: null,
  spokenHook: null,
  hookFramework: null,
  hookStructure: null,
  textHook: null,
  visualHookGraphic: null,
  visualHookMovement: null,
  visualHookLayout: null,
  visualFormat: null,
  audioHookStructure: null,
  audioHookSpecifics: null,
  topic: null,
  topicSummary: null,
  contentStructure: null,
  cta: null,
  contentType: null,
  wordsPerMinute: null,
  cutsFirst10s: null,
  energy: null,
  hookScore: null,
  strengths: null,
  weaknesses: null,
}

const CONTENT_TYPES = ['Demo', 'Tutorial', 'Take']
const ENERGIES = ['baixa', 'média', 'alta']
const clampInt = (n: number | null, min: number, max: number) =>
  n === null || !Number.isFinite(n) ? null : Math.min(max, Math.max(min, Math.round(n)))
const top3 = (xs: string[]) => xs.map((x) => x.trim()).filter(Boolean).slice(0, 3)

/** Avaliação comum aos três formatos; valor fora da lista fechada vira `null`. */
function evaluationFields(e: { content_type: string | null; hook_score: number | null; strengths: string[]; weaknesses: string[] }) {
  return {
    contentType: e.content_type && CONTENT_TYPES.includes(e.content_type) ? e.content_type : null,
    hookScore: clampInt(e.hook_score, 1, 10),
    strengths: top3(e.strengths),
    weaknesses: top3(e.weaknesses),
  }
}

/** Texto do embedding: resumo + gancho, sem "null" quando falta algum. */
const embeddingText = (summary: string | null, hook: string | null | undefined) =>
  [summary, hook]
    .map((s) => s?.trim())
    .filter(Boolean)
    .join(' ')

/**
 * Worker de `analyze_post`. O caminho vem de `post_media_kind(platform, format)`:
 * vídeo vai inteiro, slides (carrossel, imagem, documento) pelas imagens, texto
 * pela legenda. Vídeo ou slides sem mídia caem no texto se houver legenda. Download recusado (link expirado, post apagado) e post sem
 * mídia são definitivos: o post fica `failed` e o job pai avança. Qualquer
 * outro erro lança e o pg-boss faz o retry. Cada execução que termina avança o
 * job exatamente uma vez, mesmo quando a análise desse (post, model) já existia.
 * Sem `replace`, a análise existente do mesmo model fica; com `replace`
 * (reanálise), é substituída.
 */
export async function analyzePost(deps: JobDeps, data: AnalyzePostData): Promise<void> {
  // I — coleta cancelada: o post fica `pending` (reanalisável), sem gastar IA.
  if (data.jobId && (await isCanceled(deps.sql, data.jobId))) return
  const db = createServiceDb(deps.sql)
  const [post] = await db
    .select({
      platform: schema.post.platform,
      caption: schema.post.caption,
      // O mapeamento formato → mídia vive no banco (migration), não aqui.
      kind: dsql<'video' | 'slides' | 'text'>`public.post_media_kind(${schema.post.platform}, ${schema.post.format})`,
    })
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
    // Vídeo sem URL ou slides sem imagens: com legenda, o texto ainda dá o que analisar.
    let kind = post.kind
    if (kind === 'video' && !data.media.videoUrl) kind = 'text'
    if (kind === 'slides' && data.media.slideUrls.length === 0) kind = 'text'
    if (kind === 'text' && !post.caption?.trim()) return markAnalysisFailed(deps, data, 'no_media')

    if (kind === 'video') {
      const r = await analyzeReel(deps, { platform: post.platform, caption: post.caption, videoUrl: data.media.videoUrl! })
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
        ...evaluationFields(r),
        wordsPerMinute: r.words_per_minute === null || !Number.isFinite(r.words_per_minute) ? null : String(Math.round(r.words_per_minute)),
        cutsFirst10s: clampInt(r.cuts_first_10s, 0, 100),
        energy: r.energy && ENERGIES.includes(r.energy) ? r.energy : null,
      }
      hook = r.spoken_hook
    } else if (kind === 'slides') {
      const s = await analyzeSlides(deps, {
        platform: post.platform,
        caption: post.caption,
        slideUrls: data.media.slideUrls,
      })
      fields = {
        transcript: null,
        slides: s.slides,
        hookFramework: s.hook_framework,
        hookStructure: s.hook_structure,
        textHook: s.text_hook ?? s.slides[0]?.text ?? null,
        topic: s.topic,
        topicSummary: s.topic_summary,
        contentStructure: s.content_structure,
        cta: s.cta,
        ...evaluationFields(s),
      }
      hook = s.slides[0]?.text
    } else {
      const t = await analyzeText(deps, {
        platform: post.platform,
        caption: post.caption!,
        imageUrls: data.media.slideUrls,
      })
      fields = {
        transcript: null,
        slides: null,
        hookFramework: t.hook_framework,
        hookStructure: t.hook_structure,
        textHook: t.text_hook,
        topic: t.topic,
        topicSummary: t.topic_summary,
        contentStructure: t.content_structure,
        cta: t.cta,
        ...evaluationFields(t),
      }
      hook = t.text_hook
    }
  } catch (err) {
    if (err instanceof DownloadError) return markAnalysisFailed(deps, data, `download_failed: HTTP ${err.status}`)
    throw err
  }

  const text = embeddingText(fields.topicSummary ?? null, hook)
  const embedding = text ? await deps.ai.embed(text) : null

  const values = { ...NO_FIELDS, ...fields, embedding }
  const insert = db
    .insert(schema.postAnalysis)
    .values({ companyId: data.companyId, postId: data.postId, model: deps.ai.analysisModel, ...values })
  const target = [schema.postAnalysis.postId, schema.postAnalysis.model]
  await (data.replace
    ? insert.onConflictDoUpdate({ target, set: { ...values, createdAt: dsql`now()` } })
    : insert.onConflictDoNothing({ target }))
  await db
    .update(schema.post)
    .set({ analysisStatus: 'done', analysisError: null })
    .where(and(eq(schema.post.id, data.postId), eq(schema.post.companyId, data.companyId)))
  // Job já fechado (succeeded/failed) não muda: `increment_job_progress` só
  // mexe em `queued`/`running`. Ver a janela de contagem em `collectAccount`.
  if (data.jobId) await incrementProgress(deps.sql, data.jobId)

  // B — guia de voz: post próprio analisado dispara o `voice_guide` (debounce e singleton no envio).
  const [acc] = await db
    .select({ kind: schema.account.kind })
    .from(schema.post)
    .innerJoin(schema.account, eq(schema.account.id, schema.post.accountId))
    .where(and(eq(schema.post.id, data.postId), eq(schema.post.companyId, data.companyId)))
  if (acc?.kind === 'own') await deps.enqueue('voice_guide', { companyId: data.companyId })
}

/**
 * Falha definitiva (ou retries esgotados, via dead letter): grava o erro e
 * avança o job uma vez. Post que já tem análise (reanálise que falhou) volta a
 * `done` sem erro, ou fica `done` se já estava: a análise anterior continua
 * valendo e nada é sobrescrito.
 */
export async function markAnalysisFailed(
  deps: JobDeps,
  data: Pick<AnalyzePostData, 'postId' | 'companyId' | 'jobId'>,
  error: string,
): Promise<void> {
  // Qualificado à mão: sem o "post.", o `id` do subselect seria o de post_analysis.
  const analyzed = dsql.raw('exists (select 1 from public.post_analysis pa where pa.post_id = "post"."id")')
  await createServiceDb(deps.sql)
    .update(schema.post)
    .set({
      analysisStatus: dsql`case when ${analyzed} then 'done' else 'failed' end::public.analysis_status`,
      analysisError: dsql`case when ${analyzed} then null else ${error} end`,
    })
    .where(
      and(
        eq(schema.post.id, data.postId),
        eq(schema.post.companyId, data.companyId),
        ne(schema.post.analysisStatus, 'done'),
      ),
    )
  if (data.jobId) await incrementProgress(deps.sql, data.jobId)
}

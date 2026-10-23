import { readFileSync } from 'node:fs'
import type { Platform } from '@repo/db'
import { VOICE_GUIDE_DEBOUNCE_S, VOICE_GUIDE_MIN_POSTS, VOICE_GUIDE_POSTS_PER_PLATFORM } from '../config.js'
import type { JobDeps } from '../deps.js'
import { failJob, finishJob, markJobRunning } from '../store/jobs.js'
import { countTextPosts, textPostCounts, VOICE_TEXT_POST_SQL, voiceGuideDue } from '../voice/due.js'
import { renderVoiceGuide, verifyVoiceGuide, type VoicePost } from '../voice/render.js'
import { VoiceGuideOutput } from '../voice/schema.js'

export const VOICE_GUIDE_PROMPT = readFileSync(new URL('../voice/prompts/voice-guide.md', import.meta.url), 'utf8')

/** Payload de `voice_guide`. Sem `jobId` = gatilho automático (fim da análise de post próprio). */
export type VoiceGuideJobData = { companyId: string; jobId?: string; force?: boolean }

export type VoiceGuideResult = 'rescheduled' | 'skipped' | 'written' | 'not_enough_posts'

const PLATFORMS: Platform[] = ['instagram', 'linkedin']
const CAPTION_MAX = 1200
const TRANSCRIPT_MAX = 2000
const cut = (s: string | null, max: number) => (s && s.length > max ? `${s.slice(0, max)}…` : s)

type PostRow = {
  id: string
  platform: Platform
  format: string
  posted_at: string | null
  caption: string | null
  outlier_tier: string | null
  transcript: string | null
  spoken_hook: string | null
  text_hook: string | null
}

/** Últimos posts com texto de uma rede, com a análise mais recente (conexão privilegiada). */
async function readPosts(deps: JobDeps, companyId: string, platform: Platform): Promise<PostRow[]> {
  return deps.sql.unsafe<PostRow[]>(
    `select p.id, p.platform, p.format::text as format, p.posted_at, p.caption, p.outlier_tier,
       la.transcript, la.spoken_hook, la.text_hook
     from public.post_with_score p
     join public.account a on a.id = p.account_id and a.company_id = p.company_id
     left join lateral (
       select pa.transcript, pa.spoken_hook, pa.text_hook from public.post_analysis pa
       where pa.post_id = p.id order by pa.created_at desc limit 1
     ) la on true
     where p.company_id = $1 and p.platform = $2 and ${VOICE_TEXT_POST_SQL}
     order by p.posted_at desc nulls last
     limit ${VOICE_GUIDE_POSTS_PER_PLATFORM}`,
    [companyId, platform],
  )
}

/** Contexto do perfil para o prompt (o `jobs` formata, sem importar o `core`). */
function contextLines(bp: { tones: string[]; always_do: string[]; never_do: string[] } | undefined): string {
  const rows: [string, string[]][] = [
    ['Tom declarado', bp?.tones ?? []],
    ['Sempre fazer', bp?.always_do ?? []],
    ['Nunca fazer', bp?.never_do ?? []],
  ]
  const lines = rows.filter(([, v]) => v.length).map(([label, v]) => `- ${label}: ${v.join('; ')}`)
  return lines.length ? ['Contexto do negócio:', ...lines].join('\n') : 'Contexto do negócio: (não informado)'
}

function postBlock(p: PostRow): string {
  const day = p.posted_at ? new Date(p.posted_at).toISOString().slice(0, 10) : 'sem data'
  const lines = [`### Post ${p.id} · ${p.platform} · ${p.format} · ${day}${p.outlier_tier ? ` · ${p.outlier_tier}` : ''}`]
  if (p.caption?.trim()) lines.push(`Legenda: ${cut(p.caption.trim(), CAPTION_MAX)}`)
  if (p.transcript?.trim()) lines.push(`Transcrição: ${cut(p.transcript.trim(), TRANSCRIPT_MAX)}`)
  const hook = p.spoken_hook?.trim() || p.text_hook?.trim()
  if (hook) lines.push(`Hook: ${hook}`)
  return lines.join('\n')
}

/**
 * Worker de `voice_guide`: gera o guia de voz a partir dos posts próprios com texto e grava em
 * `business_profile` só se a pessoa nunca editou (`voice_guide_source <> 'manual'`, conferido de novo
 * no próprio upsert). Com coleta própria em andamento, reagenda e sai. Erro do Gemini lança (retry).
 */
export async function voiceGuide(deps: JobDeps, data: VoiceGuideJobData): Promise<VoiceGuideResult> {
  const { companyId, jobId, force } = data

  const collecting = await deps.sql<{ one: number }[]>`
    select 1 as one from public.job j
    join public.account a on a.id = j.account_id and a.company_id = j.company_id
    where j.company_id = ${companyId} and j.kind in ('ingest_account', 'sync_account')
      and j.status in ('queued', 'running') and a.kind = 'own'
    limit 1`
  if (collecting.length) {
    await deps.enqueue('voice_guide', data, { startAfterSeconds: VOICE_GUIDE_DEBOUNCE_S })
    return 'rescheduled'
  }

  if (jobId) await markJobRunning(deps.sql, jobId)
  const done = async (r: VoiceGuideResult): Promise<VoiceGuideResult> => {
    if (jobId) await finishJob(deps.sql, jobId)
    return r
  }

  const [bp] = await deps.sql<{ source: string | null; tones: string[]; always_do: string[]; never_do: string[] }[]>`
    select voice_guide_source as source, tones, always_do, never_do
    from public.business_profile where company_id = ${companyId}`
  if (bp?.source === 'manual') return done('skipped')
  if (!force && !(await voiceGuideDue(deps.sql, companyId, deps.now()))) return done('skipped')

  const counts = await textPostCounts(deps.sql, companyId)
  const eligible = PLATFORMS.filter((p) => counts[p] >= VOICE_GUIDE_MIN_POSTS)
  if (eligible.length === 0) {
    if (jobId) await failJob(deps.sql, jobId, 'not_enough_posts')
    return 'not_enough_posts'
  }

  const rows = (await Promise.all(eligible.map((p) => readPosts(deps, companyId, p)))).flat()
  const text = [
    contextLines(bp),
    `Redes: ${eligible.join(', ')}`,
    ...eligible.map((p) => [`## ${p}`, ...rows.filter((r) => r.platform === p).map(postBlock)].join('\n\n')),
  ].join('\n\n')

  const out = await deps.ai.structured({ schema: VoiceGuideOutput, system: VOICE_GUIDE_PROMPT, text })

  const posts: VoicePost[] = rows.map((r) => ({
    id: r.id,
    platform: r.platform,
    format: r.format,
    postedAt: r.posted_at ? new Date(r.posted_at) : null,
    caption: r.caption,
    transcript: r.transcript,
  }))
  const verified = verifyVoiceGuide(out, posts, eligible)
  if (!verified) return done('skipped')
  const md = renderVoiceGuide(verified, deps.now(), posts)
  const n = await countTextPosts(deps.sql, companyId)

  // Uma instrução: a edição da pessoa entre a leitura e aqui ganha. Não mexe em updated_at/updated_by.
  const written = await deps.sql<{ company_id: string }[]>`
    insert into public.business_profile
      (company_id, voice_guide, voice_guide_source, voice_guide_updated_at, voice_guide_post_count)
    values (${companyId}, ${md}, 'auto', now(), ${n})
    on conflict (company_id) do update set
      voice_guide = excluded.voice_guide,
      voice_guide_source = 'auto',
      voice_guide_updated_at = now(),
      voice_guide_post_count = excluded.voice_guide_post_count
    where public.business_profile.voice_guide_source is distinct from 'manual'
    returning company_id`
  return done(written.length ? 'written' : 'skipped')
}

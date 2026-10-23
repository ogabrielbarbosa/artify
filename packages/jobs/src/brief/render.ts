import type { Platform } from '@repo/db'
import { BRIEF_MATURE_DAYS, BRIEF_WINDOW_DAYS, CRON_TZ } from '../config.js'
import { DIMENSIONS, type BriefAggregates, type BriefDimension, type BriefPost, type BriefRef } from './aggregate.js'
import { hookOf, type WeeklyBriefDraft } from './draft.js'

/** Teto do `content_brief.body` (check do banco). */
export const BRIEF_BODY_MAX = 20_000

const NETWORK: Record<Platform, string> = { instagram: 'Instagram', linkedin: 'LinkedIn' }
const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
const DIMENSION_LABEL: Record<BriefDimension, string> = {
  hook_structure: 'Estrutura do hook',
  content_structure: 'Estrutura do conteúdo',
  format: 'Formato',
  visual_format: 'Formato visual',
  duration: 'Duração',
  topic: 'Tema',
}

const nf = new Intl.NumberFormat('pt-BR')
/** Texto de fora (legenda, Gemini) numa linha só: quebra de linha não abre título nem lista nova. */
const oneLine = (t: string) => t.replace(/\s+/g, ' ').trim()
/** Célula da tabela de evidência: uma linha e `|` escapado. */
const cell = (t: string) => oneLine(t).replaceAll('|', '\\|')
const mult = (x: number) => `${x.toFixed(1).replace('.', ',')}×`

/** "segunda 26/10/2026" no fuso de São Paulo. */
function dayLabel(now: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: CRON_TZ, weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday!)
  return `${WEEKDAYS[wd]} ${parts.day}/${parts.month}/${parts.year}`
}

const postCite = (p: BriefPost) => `${mult(p.outlierScore)}, ${p.url ?? `id ${p.postId}`}`

/** Markdown do brief automático, no formato do "Brief para roteiro" do playbook `analisar_meu_conteudo`. */
export function renderBrief(platform: Platform, agg: BriefAggregates, draft: WeeklyBriefDraft, now: Date): string {
  const o = agg.overview
  const byRef = new Map<string, BriefRef>(agg.refs.map((r) => [r.ref, r]))
  const metric =
    o.medianMetric === null
      ? 'mediana desconhecida'
      : `mediana ${nf.format(Math.round(o.medianMetric))} ${platform === 'linkedin' ? 'de engajamento' : 'views'}`
  const left = o.maturingCount > 0 ? ` (${o.maturingCount} de fora, com menos de ${BRIEF_MATURE_DAYS} dias)` : ''

  const templates = draft.hook_templates.flatMap((t) => {
    const r = byRef.get(t.ref)
    return r ? [`- "${oneLine(t.template)}" ← "${cell(hookOf(r.post) ?? '(sem hook)')}" (${postCite(r.post)})`] : []
  })
  const recs = draft.recommendations.map((rec, i) => {
    const cites = rec.refs.flatMap((ref) => {
      const r = byRef.get(ref)
      return r ? [`${mult(r.post.outlierScore)} ${r.post.url ?? `id ${r.post.postId}`}`] : []
    })
    return `${i + 1}. ${oneLine(rec.text)}${cites.length ? ` (posts: ${cites.join('; ')})` : ''}`
  })

  const top = [
    `## Brief para roteiro — ${NETWORK[platform]}`,
    `_Automático, ${dayLabel(now)} · ${o.posts} posts de ${BRIEF_WINDOW_DAYS} dias${left} · ${metric} · ${o.hits} acertos (≥2×)_`,
    '',
    `- **Hooks que mais rendem:** ${oneLine(draft.hooks)}`,
    `- **Formato visual:** ${oneLine(draft.visual_format)}`,
    `- **Duração ideal:** ${oneLine(draft.duration)}`,
    `- **Temas fortes:** ${oneLine(draft.topics)}`,
    `- **Evitar:** ${oneLine(draft.avoid)}`,
    '',
    '### Modelos de hook',
    ...(templates.length ? templates : ['- (nenhum modelo com post de apoio)']),
    '',
    '### Recomendações',
    ...(recs.length ? recs : ['1. (nenhuma recomendação com post de apoio)']),
    '',
    '### Evidência',
    '| Dimensão | Grupo | Posts | Mediana | ≥2× |',
    '|---|---|---|---|---|',
  ].join('\n')

  const rows = DIMENSIONS.flatMap((d) =>
    agg.dimensions[d].map(
      (g) =>
        `| ${DIMENSION_LABEL[d]} | ${d === 'duration' ? `${g.key} s` : cell(g.key)} | ${g.n}${g.small ? ' ⚠' : ''} | ${mult(g.medianOutlier)} | ${g.hits} de ${g.n} |`,
    ),
  )
  const footer = `\n\n_⚠ = menos de 3 posts: não é padrão._${draft.caveat ? ` ${oneLine(draft.caveat)}` : ''}`

  // Acima do teto, a evidência perde linhas do fim para o começo; o topo nunca é cortado.
  let kept = rows.length
  const build = () => `${top}${kept ? `\n${rows.slice(0, kept).join('\n')}` : ''}${footer}`
  let body = build()
  while (body.length > BRIEF_BODY_MAX && kept > 0) {
    kept--
    body = build()
  }
  return body.slice(0, BRIEF_BODY_MAX)
}

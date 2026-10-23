import { readFileSync } from 'node:fs'
import { z } from 'zod'
import type { Platform } from '@repo/db'
import type { AI } from '@repo/integrations'
import { businessLines } from '../research/business.js'
import type { ResearchBusiness } from '../research/types.js'
import { DIMENSIONS, type BriefAggregates, type BriefPost, type BriefRef } from './aggregate.js'

// O build copia `src/brief/prompts` para `dist/brief/prompts` (como em research/evaluate.ts).
const WEEKLY_BRIEF_PROMPT = readFileSync(new URL('./prompts/weekly-brief.md', import.meta.url), 'utf8')

const MAX_TEMPLATES = 5
const MAX_RECOMMENDATIONS = 3
const CAPTION_HOOK_CHARS = 150

export const WeeklyBriefDraft = z.object({
  hooks: z.string().describe('estruturas de hook que mais rendem, 1 linha'),
  visual_format: z.string().describe('formato visual que mais rende, 1 linha; "não se aplica" no LinkedIn sem vídeo'),
  duration: z.string().describe('duração ideal (ou tamanho/formato do post no LinkedIn), 1 linha'),
  topics: z.string().describe('temas fortes, 1 linha'),
  avoid: z.string().describe('o que evitar, 1 linha'),
  hook_templates: z
    .array(
      z.object({
        template: z.string().describe('modelo reutilizável com lacunas: "Vou te ensinar a [X] em 30 segundos"'),
        ref: z.string(),
      }),
    )
    .describe('até 5, do melhor para o pior'),
  recommendations: z
    .array(z.object({ text: z.string(), refs: z.array(z.string()) }))
    .describe('exatamente 3, cada uma ligada a posts'),
  caveat: z.string().nullable().describe('aviso de amostra pequena ou viés; nulo se não houver'),
})
export type WeeklyBriefDraft = z.infer<typeof WeeklyBriefDraft>

/** Hook real do post: o falado, o de texto na tela, ou o começo da legenda. */
export const hookOf = (p: BriefPost): string | null =>
  p.spokenHook?.trim() || p.textHook?.trim() || p.caption?.trim().slice(0, CAPTION_HOOK_CHARS) || null

const METRIC_LINE: Record<Platform, string> = {
  instagram: 'Rede: Instagram (métrica: views)',
  linkedin: 'Rede: LinkedIn (métrica: engajamento = curtidas + 2·comentários + 3·compartilhamentos)',
}

/** Texto do usuário mandado ao Gemini: rede, negócio, visão geral, um JSON por dimensão e os posts por ref. */
export function briefDraftText(platform: Platform, business: ResearchBusiness | null, agg: BriefAggregates): string {
  const o = agg.overview
  const dims = DIMENSIONS.map(
    (d) =>
      `Dimensão ${d}: ${JSON.stringify(
        agg.dimensions[d].map((g) => ({
          key: g.key,
          n: g.n,
          median_outlier: Number(g.medianOutlier.toFixed(2)),
          hits: g.hits,
          hit_rate: Number(g.hitRate.toFixed(2)),
          small: g.small,
        })),
      )}`,
  )
  const posts = agg.refs.map(({ ref, post: p }) =>
    JSON.stringify({
      ref,
      outlier: Number(p.outlierScore.toFixed(2)),
      tier: p.outlierTier,
      format: p.format,
      hook_structure: p.hookStructure,
      hook: hookOf(p),
      topic: p.topic,
      duration_seconds: p.durationSeconds,
    }),
  )
  return [
    METRIC_LINE[platform],
    businessLines(business),
    `Visão geral: ${o.posts} posts medidos (mais de 14 dias), mediana da métrica ${o.medianMetric ?? 'desconhecida'}, ${o.hits} acertos (≥2×), ${o.maturingCount} posts recentes de fora.`,
    dims.join('\n'),
    `Posts do topo e do fundo, um JSON por linha:\n${posts.join('\n')}`,
  ].join('\n\n')
}

/** Refs fora da lista saem; modelo ou recomendação sem ref válido cai; no máximo 5 modelos e 3 recomendações. */
export function cleanDraft(raw: WeeklyBriefDraft, refs: BriefRef[]): WeeklyBriefDraft {
  const valid = new Set(refs.map((r) => r.ref))
  return {
    ...raw,
    hook_templates: raw.hook_templates.filter((t) => valid.has(t.ref)).slice(0, MAX_TEMPLATES),
    recommendations: raw.recommendations
      .map((r) => ({ ...r, refs: [...new Set(r.refs.filter((x) => valid.has(x)))] }))
      .filter((r) => r.refs.length > 0)
      .slice(0, MAX_RECOMMENDATIONS),
  }
}

/** Uma chamada ao Gemini com os agregados; erro ou resposta fora do schema lançam (retry do pg-boss). */
export async function draftBrief(
  ai: AI,
  input: { platform: Platform; business: ResearchBusiness | null; aggregates: BriefAggregates },
): Promise<WeeklyBriefDraft> {
  const raw = await ai.structured({
    schema: WeeklyBriefDraft,
    system: WEEKLY_BRIEF_PROMPT,
    text: briefDraftText(input.platform, input.business, input.aggregates),
  })
  return cleanDraft(raw, input.aggregates.refs)
}

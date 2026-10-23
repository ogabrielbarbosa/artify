import { audienceLines, briefLines, businessLines } from './business.js'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import type { AI } from '@repo/integrations'
import { RESEARCH_EVAL_BODY_MAX, RESEARCH_MAX_IDEAS } from '../config.js'
import { ARCHETYPES } from './plan.js'
import type { CollectedItem, ResearchContext } from './types.js'

// Como em plan.ts: o build copia `src/research/prompts` para `dist/research/prompts`.
const EVALUATE_PROMPT = readFileSync(new URL('./prompts/evaluate.md', import.meta.url), 'utf8').replaceAll(
  '{{archetypes}}',
  ARCHETYPES,
)

export const ResearchEvaluation = z.object({
  ideas: z
    .array(
      z.object({
        title: z.string(),
        archetypes: z.array(z.number().int().min(1).max(8)).describe('1 ou 2 arquétipos, o principal primeiro'),
        decision: z.enum(['make', 'maybe']),
        why: z.string().describe('por que é um vídeo, 1 a 2 frases'),
        angle: z.string().describe('ângulo sugerido, específico para a pessoa'),
        refs: z.array(z.string()).describe('refs dos itens que sustentam a ideia'),
      }),
    )
    .describe('até 10 ideias, da melhor para a pior'),
  also_noted: z.array(z.object({ title: z.string(), refs: z.array(z.string()), skip_reason: z.string() })),
  skipped_repeats: z.number().int().min(0).describe('itens descartados por repetirem temas recentes'),
})
export type ResearchEvaluation = z.infer<typeof ResearchEvaluation>

function evaluationText(ctx: ResearchContext, items: CollectedItem[]): string {
  const accounts = ctx.accounts.map(
    (a) => `- ${a.platform}: ${[a.displayName, a.category, a.bio].filter((v) => v?.trim()).join(' | ') || '(sem dados)'}`,
  )
  const rows = items.map((it) => ({
    ref: it.ref,
    source: it.source,
    title: it.title,
    text: it.body?.slice(0, RESEARCH_EVAL_BODY_MAX) ?? null,
    author: it.author,
    metrics: it.metrics,
    published_at: it.publishedAt?.toISOString() ?? null,
  }))
  return [
    `Nicho: ${ctx.niche ?? '(não informado)'}`,
    businessLines(ctx.business),
    briefLines(ctx.briefs),
    audienceLines(ctx.audienceQuestions),
    `Contas da pessoa:\n${accounts.join('\n') || '(nenhuma)'}`,
    `Temas dos posts recentes da pessoa:\n${ctx.topics.map((t) => `- ${t}`).join('\n') || '(nenhum)'}`,
    `Temas já sugeridos recentemente (não repita estes temas dos últimos 2 dias, salvo novidade grande):\n${
      ctx.recentIdeaTitles.map((t) => `- ${t}`).join('\n') || '(nenhum)'
    }`,
    `Itens coletados (${rows.length}), um JSON por linha:\n${rows.map((r) => JSON.stringify(r)).join('\n')}`,
  ].join('\n\n')
}

/** Passo 3 da skill: o Gemini lê todos os itens e devolve o Top 10. Refs inventados saem; ideia sem ref válido cai. */
export async function evaluateResearch(ai: AI, ctx: ResearchContext, items: CollectedItem[]): Promise<ResearchEvaluation> {
  const raw = await ai.structured({ schema: ResearchEvaluation, system: EVALUATE_PROMPT, text: evaluationText(ctx, items) })
  const valid = new Set(items.map((i) => i.ref))
  const clean = (refs: string[]) => [...new Set(refs.filter((r) => valid.has(r)))]
  return {
    ideas: raw.ideas
      .map((i) => ({ ...i, refs: clean(i.refs) }))
      .filter((i) => i.refs.length > 0)
      .slice(0, RESEARCH_MAX_IDEAS),
    also_noted: raw.also_noted.map((n) => ({ ...n, refs: clean(n.refs) })),
    skipped_repeats: raw.skipped_repeats,
  }
}

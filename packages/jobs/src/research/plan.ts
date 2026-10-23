import { audienceLines, briefLines, businessLines } from './business.js'
import { readFileSync } from 'node:fs'
import type { AI } from '@repo/integrations'
import { RESEARCH_PLAN_MAX } from '../config.js'
import { addDays } from './dates.js'
import { ResearchPlan, type ResearchContext } from './types.js'

// Como em analysis/analyze.ts: o build copia `src/research/prompts` para `dist/research/prompts`.
const prompt = (name: string) => readFileSync(new URL(`./prompts/${name}`, import.meta.url), 'utf8')
export const ARCHETYPES = prompt('archetypes.md')
export const PLAN_PROMPT = prompt('plan.md').replaceAll('{{archetypes}}', ARCHETYPES)

const SUBREDDIT = /^[a-z0-9_]{2,21}$/
const REDDIT_URL = /^(?:https?:\/\/)?(?:(?:www|old|new|m)\.)?reddit\.com(?=\/r\/)/i

/** Mesma regra de `normalizeSubreddit` do `core` (o `jobs` não importa o `core`): `r/ChatGPT` → `chatgpt`; inválido → `null`. */
export function normalizeSubreddit(input: string): string | null {
  const s = input
    .trim()
    .replace(REDDIT_URL, '')
    .replace(/[?#].*$/, '')
    .replace(/^\/?r\//i, '')
    .replace(/\/$/, '')
    .toLowerCase()
  return SUBREDDIT.test(s) ? s : null
}

function contextText(ctx: ResearchContext, today: string): string {
  const accounts = ctx.accounts.map(
    (a) => `- ${a.platform}: ${[a.displayName, a.category, a.bio].filter((v) => v?.trim()).join(' | ') || '(sem dados)'}`,
  )
  return [
    `Data de hoje: ${today}`,
    `Dia coberto pela pesquisa (ontem): ${addDays(today, -1)}`,
    `Nicho: ${ctx.niche ?? '(não informado)'}`,
    businessLines(ctx.business),
    briefLines(ctx.briefs),
    audienceLines(ctx.audienceQuestions),
    `Contas da pessoa:\n${accounts.join('\n') || '(nenhuma)'}`,
    `Temas dos posts recentes da pessoa:\n${ctx.topics.map((t) => `- ${t}`).join('\n') || '(nenhum)'}`,
  ].join('\n\n')
}

/** Passo 2 da skill (planejamento): o Gemini decide o que buscar em cada fonte. Só texto, sem mídia. */
export async function planResearch(ai: AI, ctx: ResearchContext, today: string): Promise<ResearchPlan> {
  const plan = await ai.structured({ schema: ResearchPlan, system: PLAN_PROMPT, text: contextText(ctx, today) })
  const subreddits = [...new Set(plan.subreddits.map(normalizeSubreddit).filter((s): s is string => s !== null))]
  const x_queries = plan.x_queries
    .map((q) => ({ ...q, query: q.query.trim() }))
    .filter((q) => q.query !== '')
  const web_queries = plan.web_queries.map((q) => q.trim()).filter((q) => q !== '')
  return {
    ...plan,
    subreddits: subreddits.slice(0, RESEARCH_PLAN_MAX.subreddits),
    x_queries: x_queries.slice(0, RESEARCH_PLAN_MAX.xQueries),
    web_queries: web_queries.slice(0, RESEARCH_PLAN_MAX.webQueries),
  }
}

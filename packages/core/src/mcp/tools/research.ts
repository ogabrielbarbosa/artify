import { z } from 'zod'
import { getDailyResearch, runDailyResearch, type DailyResearch, type DailyResearchSource } from '../../actions/research.js'
import { ARCHETYPE_NAMES } from '../../research.js'
import type { ToolDef } from '../define.js'
import { fmtNumber, jobQueuedLine, toSaoPauloIso } from '../format.js'

const SOURCE_PT = { x: 'X', reddit: 'Reddit', web: 'Notícia', github: 'GitHub' } as const

/** Fonte de uma ideia da pesquisa (também usada no resumo da ideia de origem de um card). */
export const ResearchSourceSchema = z.object({
  source: z.enum(['x', 'reddit', 'web', 'github']),
  url: z.string(),
  title: z.string().nullable(),
  author: z.string().nullable(),
  metrics: z.record(z.string(), z.number()),
})

/** `Fonte: X | https://…` mais as métricas e o autor, quando houver. */
export function researchSourceLine(s: DailyResearchSource): string {
  const metrics = Object.entries(s.metrics)
    .map(([k, v]) => `${fmtNumber(v)} ${k}`)
    .join(', ')
  const extra = [s.author ? `@${s.author.replace(/^@/, '')}` : null, metrics || null].filter(Boolean).join(', ')
  return `${SOURCE_PT[s.source]} | ${s.url}${extra ? ` (${extra})` : ''}`
}

const archetypeNames = (ids: number[]) => ids.map((n) => ARCHETYPE_NAMES[n] ?? `#${n}`).join(', ')

// ---------------------------------------------------------------------------
// get_daily_research
// ---------------------------------------------------------------------------

const GetDailyInput = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD')
    .optional()
    .describe('Dia da pesquisa, `YYYY-MM-DD` (São Paulo). Sem ele, a de hoje; sem pesquisa no dia, a mais próxima.'),
})
const GetDailyOutput = z.object({
  research: z
    .object({
      date: z.string(),
      requested_date: z.string().nullable(),
      run: z.object({
        id: z.string(),
        created_at: z.string(),
        source_stats: z.record(z.string(), z.object({ count: z.number(), error: z.string().optional() })),
        evaluated_count: z.number().int(),
        skipped_repeats: z.number().int(),
      }),
      ideas: z.array(
        z.object({
          id: z.string(),
          rank: z.number().int(),
          title: z.string(),
          archetypes: z.array(z.number().int()),
          decision: z.enum(['make', 'maybe']),
          why: z.string(),
          angle: z.string(),
          sources: z.array(ResearchSourceSchema),
        }),
      ),
      also_noted: z.array(z.object({ title: z.string(), skip_reason: z.string(), sources: z.array(ResearchSourceSchema) })),
      previous_date: z.string().nullable(),
      next_date: z.string().nullable(),
    })
    .nullable()
    .describe('A pesquisa do dia; `null` quando a company ainda não teve nenhuma.'),
})

const DECISION_PT = { make: 'fazer', maybe: 'talvez' } as const

function formatResearch(r: DailyResearch): string {
  const count = (k: string) => r.run.source_stats[k]?.count ?? 0
  const errors = Object.entries(r.run.source_stats)
    .filter(([, v]) => v.error)
    .map(([k, v]) => `${k}: ${v.error}`)
  const out = [
    `# Top ${r.ideas.length} ideias - ${r.date}`,
    ...(r.requested_date ? [`Não havia pesquisa em ${r.requested_date}; esta é a mais próxima.`] : []),
    '',
    `Fontes: X ${count('x')} · Reddit ${count('reddit')} · GitHub ${count('github')} · Notícias ${count('web')} → ${r.ideas.length} ideias · ${r.run.skipped_repeats} repetidas filtradas`,
    `Avaliados: ${r.run.evaluated_count}`,
    ...(errors.length ? [`Fontes com falha: ${errors.join('; ')}`] : []),
  ]
  for (const i of r.ideas) {
    out.push(
      '',
      `### ${i.rank}. ${i.title}`,
      `**Fonte:** ${i.sources.length ? i.sources.map(researchSourceLine).join(' · ') : 'sem link'}`,
      `**Arquétipo:** ${archetypeNames(i.archetypes)}`,
      `**Decisão:** ${DECISION_PT[i.decision]}`,
      `**Por que é um vídeo:** ${i.why}`,
      `**Ângulo sugerido:** ${i.angle}`,
      `id: ${i.id}`,
    )
  }
  if (r.also_noted.length) {
    out.push('', '## Também anotados (não entraram)')
    for (const n of r.also_noted) out.push(`- ${n.title}: ${n.skip_reason}`)
  }
  const nav = [r.previous_date && `anterior: ${r.previous_date}`, r.next_date && `próxima: ${r.next_date}`].filter(Boolean)
  if (nav.length) out.push('', `Outros dias (\`date\`): ${nav.join(' · ')}`)
  return out.join('\n')
}

export const getDailyResearchTool: ToolDef<typeof GetDailyInput, typeof GetDailyOutput> = {
  name: 'get_daily_research',
  title: 'Ver a pesquisa do dia',
  description:
    'Use para ler a pesquisa do dia guardada: as ideias do dia (até 10, da melhor para a pior) com fontes e links, ' +
    'arquétipo, decisão, por que viram vídeo e o ângulo sugerido, mais o `id` de cada ideia (use-o em ' +
    '`source_research_idea_id` ao criar o card). Sem `date`, a de hoje. A pesquisa sai sozinha todo dia às 4h; ' +
    'para gerar agora use `run_daily_research`.',
  input: GetDailyInput,
  output: GetDailyOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const research = await getDailyResearch(tc.deps, ctx, args)
    if (!research) {
      return {
        summary:
          'Ainda não há pesquisa do dia nesta company. A primeira sai às 4h (horário de São Paulo); ' +
          'para gerar agora, chame `run_daily_research`.',
        data: { research: null },
      }
    }
    return {
      summary: formatResearch(research),
      data: { research: { ...research, run: { ...research.run, created_at: toSaoPauloIso(research.run.created_at)! } } },
    }
  },
}

// ---------------------------------------------------------------------------
// run_daily_research
// ---------------------------------------------------------------------------

const RunDailyInput = z.object({})
const RunDailyOutput = z.object({ job_id: z.string(), already_running: z.boolean() })

export const runDailyResearchTool: ToolDef<typeof RunDailyInput, typeof RunDailyOutput> = {
  name: 'run_daily_research',
  title: 'Gerar a pesquisa do dia agora',
  description:
    'Use para gerar a pesquisa do dia agora, sem esperar a das 4h (leva alguns minutos). Devolve o `job_id`; ' +
    'acompanhe com `get_job` e `wait_seconds: 60` e, quando concluir, leia com `get_daily_research`. Se já houver ' +
    'uma em andamento, devolve a mesma.',
  input: RunDailyInput,
  output: RunDailyOutput,
  annotations: {},
  collects: true,
  async handler(ctx, _args, tc) {
    const { jobId, alreadyRunning } = await runDailyResearch(tc.deps, ctx)
    const lead = alreadyRunning ? 'A pesquisa do dia já está em andamento.' : 'Pesquisa do dia iniciada.'
    return {
      summary: `${lead} ${jobQueuedLine(jobId)} Quando concluir, leia com \`get_daily_research\`.`,
      data: { job_id: jobId, already_running: alreadyRunning },
    }
  },
}

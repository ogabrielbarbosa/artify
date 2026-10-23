import { z } from 'zod'
import { getContentBriefs, saveContentBrief, type ContentBrief } from '../../actions/content-brief.js'
import { HOOK_SOURCES, HOOK_STRUCTURES, HOOKS_MAX_LIMIT, searchHooks, type HookRow } from '../../actions/hooks.js'
import type { ToolDef } from '../define.js'
import { platformArg, toSaoPauloIso } from '../format.js'

// ---------------------------------------------------------------------------
// search_hooks: biblioteca de hooks provados (catálogo global)
// ---------------------------------------------------------------------------

const HookStructure = z.enum(HOOK_STRUCTURES)

const SearchHooksInput = z.object({
  query: z
    .string()
    .optional()
    .describe('Tema ou ideia do conteúdo, em qualquer língua (ex.: "ferramenta grátis de IA para estudar"). Busca por significado.'),
  structure: HookStructure.optional().describe('Só hooks desta estrutura (as mesmas 7 da análise de posts).'),
  source: z.enum(HOOK_SOURCES).optional().describe('`kallaway` (404 hooks de vários nichos) ou `noe` (top 100 de IA/tecnologia, com views reais).'),
  limit: z.number().int().min(1).max(HOOKS_MAX_LIMIT).optional().describe(`Quantos hooks (padrão 10, máximo ${HOOKS_MAX_LIMIT}).`),
})

const Hook = z.object({
  id: z.string(),
  source: z.enum(HOOK_SOURCES),
  spoken_hook: z.string().describe('O hook falado original (no idioma do vídeo).'),
  framework: z.string().nullable().describe('O hook como modelo reutilizável, com lacunas.'),
  hook_structure: HookStructure,
  text_hook: z.string().nullable().describe('O texto na tela da abertura.'),
  visual_hook: z.string().nullable().describe('Como a abertura é na imagem: gráfico, movimento e composição.'),
  visual_format: z.string().nullable(),
  content_type: z.string().nullable(),
  topic: z.string().nullable(),
  views: z.number().nullable(),
  url: z.string().nullable(),
  similarity: z.number().nullable().describe('Semelhança com a `query` (0 a 1); nulo sem busca por significado.'),
})
const SearchHooksOutput = z.object({
  hooks: z.array(Hook),
  semantic: z.boolean().describe('Se a lista veio da busca por significado; falso = os mais vistos dos filtros.'),
})

const toHook = (h: HookRow): z.infer<typeof Hook> => ({
  id: h.id,
  source: h.source,
  spoken_hook: h.spoken_hook,
  framework: h.framework,
  hook_structure: h.hook_structure,
  text_hook: h.text_hook,
  visual_hook: [h.visual_hook_graphic, h.visual_hook_movement, h.visual_hook_layout].filter((v) => v?.trim()).join(' · ') || null,
  visual_format: h.visual_format,
  content_type: h.content_type,
  topic: h.topic,
  views: h.views === null ? null : Number(h.views),
  url: h.url,
  similarity: h.similarity === null ? null : Math.round(h.similarity * 1000) / 1000,
})

const fmtViews = (v: number | null) => (v === null ? '' : `, ${v.toLocaleString('pt-BR')} views`)

export const searchHooksTool: ToolDef<typeof SearchHooksInput, typeof SearchHooksOutput> = {
  name: 'search_hooks',
  title: 'Biblioteca de hooks',
  description:
    'Use ao propor hooks (roteiro, carrossel, post, ideias) para buscar modelos provados na biblioteca de hooks do autor.ai: ' +
    'cerca de 500 hooks de vídeos que performaram, cada um com o modelo reutilizável (`framework`), a estrutura e a abertura visual. ' +
    'Passe o tema em `query` (busca por significado, em qualquer língua) e, se quiser, a `structure`. Adapte o modelo ao tema, ' +
    'à língua e ao tom da pessoa; nunca copie o hook original. Complementa os hooks dos outliers da própria conta e dos perfis de inspiração.',
  input: SearchHooksInput,
  output: SearchHooksOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  companyFree: true,
  async handler(_ctx, args, tc) {
    const { hooks, semantic } = await searchHooks(tc.deps, tc.userId, args)
    const list = hooks.map(toHook)
    const head =
      args.query && !semantic
        ? `${list.length} hooks mais vistos (sem busca por significado agora: filtre por \`structure\`).`
        : `${list.length} hooks${semantic ? ' mais parecidos com o tema' : ' mais vistos'}.`
    const lines = list.map(
      (h) =>
        `- [${h.hook_structure}] "${h.spoken_hook}"${fmtViews(h.views)}\n  Modelo: ${h.framework ?? '(sem modelo)'}${h.text_hook ? `\n  Na tela: ${h.text_hook}` : ''}${h.visual_hook ? `\n  Visual: ${h.visual_hook}` : ''}`,
    )
    return { summary: [head, ...lines].join('\n'), data: { hooks: list, semantic } }
  },
}

// ---------------------------------------------------------------------------
// save_content_brief / get_content_brief: o brief de desempenho por rede
// ---------------------------------------------------------------------------

const Brief = z.object({
  platform: platformArg,
  body: z.string(),
  period_days: z.number().nullable(),
  created_at: z.string(),
  automatic: z.boolean().describe('Gerado sozinho pelo autor.ai às segundas (`true`) ou guardado numa conversa (`false`).'),
})
const toBrief = (b: ContentBrief) => ({
  platform: b.platform,
  body: b.body,
  period_days: b.periodDays,
  created_at: toSaoPauloIso(b.createdAt)!,
  automatic: b.origin === 'automation' && b.originDetail === WEEKLY_BRIEF_DETAIL,
})

const WEEKLY_BRIEF_DETAIL = 'weekly_brief'
const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']

/** "(automático, de segunda 26/10)" ou "(guardado na conversa em 22/10)", no dia de São Paulo. */
function briefOriginLabel(b: z.infer<typeof Brief>): string {
  const dm = `${b.created_at.slice(8, 10)}/${b.created_at.slice(5, 7)}`
  if (!b.automatic) return `(guardado na conversa em ${dm})`
  const weekday = WEEKDAYS[new Date(`${b.created_at.slice(0, 10)}T12:00:00Z`).getUTCDay()]
  return `(automático, de ${weekday} ${dm})`
}

const SaveBriefInput = z.object({
  platform: platformArg.describe('Rede do brief: `instagram` ou `linkedin`.'),
  body: z
    .string()
    .min(1)
    .describe('O brief em markdown (até 20 000 caracteres): estruturas de hook, formato visual, duração, temas fortes, o que evitar, com a evidência.'),
  period_days: z.number().int().min(1).max(365).optional().describe('Janela da análise que gerou o brief.'),
})

export const saveContentBriefTool: ToolDef<typeof SaveBriefInput, typeof Brief> = {
  name: 'save_content_brief',
  title: 'Guardar brief de desempenho',
  description:
    'Use no fim de `analisar_meu_conteudo`, com a aprovação da pessoa, para guardar o brief para roteiro de uma rede (o que funciona ' +
    'na conta). Cada gravação é uma versão nova; vale a mais recente. Ideias, roteiros e a pesquisa do dia passam a usá-lo.',
  input: SaveBriefInput,
  output: Brief,
  annotations: {},
  async handler(ctx, args, tc) {
    const b = await saveContentBrief(tc.deps, ctx, {
      platform: args.platform,
      body: args.body,
      ...(args.period_days !== undefined ? { periodDays: args.period_days } : {}),
    })
    return { summary: `Brief do ${b.platform} guardado.`, data: toBrief(b) }
  },
}

const GetBriefInput = z.object({ platform: platformArg.optional().describe('Só desta rede; sem ela, a mais recente de cada rede.') })
const GetBriefOutput = z.object({ briefs: z.array(Brief) })

export const getContentBriefTool: ToolDef<typeof GetBriefInput, typeof GetBriefOutput> = {
  name: 'get_content_brief',
  title: 'Brief de desempenho',
  description:
    'Chame antes de gerar ideias ou escrever roteiros, para usar como evidência: devolve o brief de desempenho mais recente de cada rede (o que funciona na ' +
    'conta: estruturas de hook, formato, duração, temas, o que evitar). Use como evidência. Vazio = ainda não houve análise guardada.',
  input: GetBriefInput,
  output: GetBriefOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const briefs = (await getContentBriefs(tc.deps, ctx, args.platform)).map(toBrief)
    const summary = briefs.length
      ? briefs.map((b) => `## ${b.platform} (${b.created_at.slice(0, 10)}) ${briefOriginLabel(b)}\n\n${b.body}`).join('\n\n')
      : 'Nenhum brief de desempenho guardado. Rode o playbook `analisar_meu_conteudo` e guarde o brief no fim.'
    return { summary, data: { briefs } }
  },
}

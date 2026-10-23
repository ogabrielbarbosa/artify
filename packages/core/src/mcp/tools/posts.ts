import { sql as dsql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { withUser, type Tx } from '@repo/db'
import { ActionError, isUuid } from '../../actions/deps.js'
import { analyzePostUrl } from '../../actions/accounts.js'
import { deletePosts, reanalyzePosts, searchPosts } from '../../actions/posts.js'
import { detectPost } from '../../normalize.js'
import { GROWTH_DAYS, growthRatio, readGrowth, type GrowthDay, type GrowthPoint } from '../../growth.js'
import { OfficialPost, officialPostLine, readPostOfficial, snapshotOfficialFields } from '../../official.js'
import type { ToolDef } from '../define.js'
import {
  CONFIRM_FIRST,
  CURSOR_TIME,
  cursorArg,
  decodeCursor,
  encodeCursor,
  fmtCompact,
  fmtNumber,
  jobQueuedLine,
  limitArg,
  metricFields,
  metricWithReason,
  NullReason,
  engagementOf,
  platformArg,
  viewsReason,
  toNumber,
  toSaoPauloIso,
} from '../format.js'
import { resolveAccountRef } from '../refs.js'

// ---------------------------------------------------------------------------
// Resumo de post: a linha que list_posts, search_posts, top_outliers e o top 3
// do get_account_overview devolvem (sem transcrição).
// ---------------------------------------------------------------------------

/** Do maior para o menor: `min_tier` pega este e os anteriores. */
export const OUTLIER_TIERS = ['viral', 'hit', 'above_average', 'average', 'below_average'] as const
export const OutlierTier = z.enum(OUTLIER_TIERS)
export const AccountKind = z.enum(['own', 'rival', 'reference'])
export const PostFormat = z.enum(['reel', 'carousel', 'image', 'text', 'document', 'video'])
const ScoreMetric = z.enum(['views', 'engagement'])
const AnalysisStatus = z.enum(['pending', 'done', 'failed'])

export const POST_METRICS = ['views', 'likes', 'comments', 'shares'] as const

export const PostSummary = z.object({
  id: z.string(),
  account_id: z.string(),
  account_handle: z.string(),
  account_kind: AccountKind,
  platform: platformArg,
  format: PostFormat,
  posted_at: z.string().nullable(),
  ...metricFields(POST_METRICS),
  score_metric: ScoreMetric.describe(
    'Métrica do `outlier_score`: `views` no Instagram; `engagement` (curtidas + 2×comentários + 3×compartilhamentos) no LinkedIn, que não tem views.',
  ),
  outlier_score: z
    .number()
    .nullable()
    .describe('Métrica do post (`score_metric`) ÷ mediana dos 20 posts anteriores da conta. Nulo com menos de 5 anteriores.'),
  outlier_tier: OutlierTier.nullable(),
  topic: z.string().nullable(),
  spoken_hook: z.string().nullable().describe('Hook falado do reel, o texto do slide 1 do carrossel ou, no LinkedIn, as primeiras linhas do texto.'),
  hook_structure: z
    .string()
    .nullable()
    .describe('Estrutura do hook da análise: Secret Reveal, Educational, Contrarian, Question, Raw Shock, Experimentation ou Comparison.'),
  visual_format: z.string().nullable().describe('Formato visual predominante do vídeo (ex.: Talking Head, Screen Recording, Split Screen).'),
  content_structure: z.string().nullable().describe('Estrutura do corpo (ex.: Listicle, Step-by-Step, Story, Demonstration).'),
  duration_seconds: z.number().nullable().describe('Duração do vídeo em segundos; nulo fora de vídeo.'),
  analysis_status: AnalysisStatus,
  url: z.string().nullable(),
})
export type PostSummary = z.infer<typeof PostSummary>

/** Marco da curva (`at_day` e `growth.points[].day`). */
export const GrowthDayArg = z.union(GROWTH_DAYS.map((d) => z.literal(d)) as [z.ZodLiteral<1>, z.ZodLiteral<3>, z.ZodLiteral<7>, z.ZodLiteral<14>, z.ZodLiteral<28>])

/** Campos do `list_posts` com `at_day`: valor do post no marco e a razão contra a conta na mesma idade. */
const AtDaySchema = z.object(metricFields(['at_day_value', 'at_day_ratio'] as const)).partial()
type AtDayFields = z.infer<typeof AtDaySchema>

type SummaryRow = {
  id: string
  account_id: string
  account_handle: string
  account_kind: PostSummary['account_kind']
  platform: PostSummary['platform']
  score_metric: PostSummary['score_metric']
  format: PostSummary['format']
  posted_at: string | null
  views: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  outlier_score: string | null
  outlier_tier: PostSummary['outlier_tier']
  topic: string | null
  spoken_hook: string | null
  hook_structure: string | null
  visual_format: string | null
  content_structure: string | null
  duration_seconds: string | null
  analysis_status: PostSummary['analysis_status']
  url: string | null
  at_day_value?: string | null
  at_day_base?: string | null
  sort_k: string
  sort_t: string
}

const round = (n: number | null, places = 2) => (n === null ? null : Math.round(n * 10 ** places) / 10 ** places)

function toSummary(r: SummaryRow): PostSummary {
  return {
    id: r.id,
    account_id: r.account_id,
    account_handle: r.account_handle,
    account_kind: r.account_kind,
    platform: r.platform,
    format: r.format,
    posted_at: toSaoPauloIso(r.posted_at),
    ...metricWithReason('views', r.views, viewsReason(r.platform)),
    ...metricWithReason('likes', r.likes),
    ...metricWithReason('comments', r.comments),
    ...metricWithReason('shares', r.shares),
    score_metric: r.score_metric,
    outlier_score: round(toNumber(r.outlier_score)),
    outlier_tier: r.outlier_tier,
    topic: r.topic,
    spoken_hook: r.spoken_hook,
    hook_structure: r.hook_structure,
    visual_format: r.visual_format,
    content_structure: r.content_structure,
    duration_seconds: round(toNumber(r.duration_seconds), 1),
    analysis_status: r.analysis_status,
    url: r.url,
  }
}

/** Chave de ordenação (sempre numeric, nulo por último) de cada `sort`. */
const SORT_KEY = {
  recent: dsql`0::numeric`,
  views: dsql`coalesce(p.views, -1)::numeric`,
  comments: dsql`coalesce(p.comments, -1)::numeric`,
  outlier: dsql`coalesce(p.outlier_score, -1)::numeric`,
} as const
export type PostSort = keyof typeof SORT_KEY | 'at_day'

/** Valor do post no marco `d` da curva (`post_value_at_day`). */
const atDayValue = (d: GrowthDay) => dsql`public.post_value_at_day(p.id, ${d}::int)`

const SORT_TIME = dsql`coalesce(p.posted_at, '-infinity'::timestamptz)`

/**
 * Resumos de posts da company `companyId` (`post_with_score` + conta + análise
 * mais recente), em ordem `sort` desc com desempate por `posted_at` e `id`.
 * `after` é a chave do último item da página anterior (keyset).
 */
export async function selectPostSummaries(
  tx: Tx,
  a: {
    companyId: string
    where?: SQL[]
    sort: PostSort
    limit: number
    after?: { k: string; t: string; id: string }
    /** Com o marco: cada linha traz `at_day_value`/`at_day_ratio`; obrigatório com `sort: 'at_day'`. */
    atDay?: GrowthDay
  },
): Promise<(PostSummary & AtDayFields & { cursorKey: { k: string; t: string; id: string } })[]> {
  if (a.sort === 'at_day' && !a.atDay) throw new ActionError('invalid_body', 'passe `at_day` para ordenar por idade')
  const k = a.sort === 'at_day' ? dsql`coalesce(${atDayValue(a.atDay!)}, -1)::numeric` : SORT_KEY[a.sort]
  const atDayCols = a.atDay
    ? dsql`, ${atDayValue(a.atDay)} as at_day_value,
        (select b.baseline_median from public.post_growth_baseline(p.id) b where b.day = ${a.atDay}::int) as at_day_base`
    : dsql``
  const conds: SQL[] = [dsql`p.company_id = ${a.companyId}::uuid`, ...(a.where ?? [])]
  if (a.after) {
    conds.push(dsql`(${k}, ${SORT_TIME}, p.id) < (${a.after.k}::numeric, ${a.after.t}::timestamptz, ${a.after.id}::uuid)`)
  }
  const rows = await tx.execute<SummaryRow>(dsql`
    select
      p.id, p.account_id, acc.handle as account_handle, acc.kind as account_kind, p.platform, p.score_metric, p.format, p.posted_at,
      p.views, p.likes, p.comments, p.shares, p.outlier_score, p.outlier_tier, p.analysis_status, p.url, p.duration_seconds,
      la.topic, la.hook_structure, la.visual_format, la.content_structure, coalesce(la.spoken_hook, la.text_hook, la.slides -> 0 ->> 'text') as spoken_hook,
      ${k}::text as sort_k, ${SORT_TIME}::text as sort_t${atDayCols}
    from public.post_with_score p
    join public.account acc on acc.id = p.account_id and acc.company_id = p.company_id
    left join lateral (
      select pa.topic, pa.spoken_hook, pa.text_hook, pa.slides, pa.hook_structure, pa.visual_format, pa.content_structure
      from public.post_analysis pa
      where pa.post_id = p.id and pa.company_id = p.company_id
      order by pa.created_at desc, pa.id desc
      limit 1
    ) la on true
    where ${dsql.join(conds, dsql` and `)}
    order by ${k} desc, ${SORT_TIME} desc, p.id desc
    limit ${a.limit}
  `)
  return [...rows].map((r) => {
    const atDay: AtDayFields = {}
    if (a.atDay) {
      const value = toNumber(r.at_day_value)
      Object.assign(
        atDay,
        metricWithReason('at_day_value', value),
        metricWithReason('at_day_ratio', growthRatio(value, toNumber(r.at_day_base))),
      )
    }
    return { ...toSummary(r), ...atDay, cursorKey: { k: r.sort_k, t: r.sort_t, id: r.id } }
  })
}

const strip = <T extends PostSummary>({ cursorKey: _c, ...p }: T & { cursorKey?: unknown }): Omit<T, 'cursorKey'> => p

/** "2 viral, 3 hit" (só os tiers presentes, do maior ao menor); vazio se nenhum. */
export function tierCounts(posts: PostSummary[]): string {
  return OUTLIER_TIERS.map((t) => [t, posts.filter((p) => p.outlier_tier === t).length] as const)
    .filter(([, n]) => n > 0)
    .map(([t, n]) => `${n} ${t}`)
    .join(', ')
}

/** Uma linha por post para o texto: "@fulano reel 12/10: 6x viral, 600 views — tema". */
export function postLine(p: PostSummary): string {
  const date = p.posted_at ? p.posted_at.slice(0, 10) : 'sem data'
  const score = p.outlier_score === null ? '' : ` ${String(p.outlier_score).replace('.', ',')}x ${p.outlier_tier}`
  const reach = p.platform === 'linkedin' ? `${fmtNumber(p.likes)} curtidas` : `${fmtNumber(p.views)} views`
  const dur = p.duration_seconds === null ? null : `${Math.round(p.duration_seconds)} s`
  const dims = [p.hook_structure, p.visual_format, p.content_structure, dur].filter((v) => v !== null)
  return `- @${p.account_handle} ${p.platform}/${p.format} ${date}:${score} ${reach}${p.topic ? ` — ${p.topic}` : ''}${dims.length ? ` [${dims.join(' · ')}]` : ''} (id ${p.id})`
}

/** `since`/`until`: data (dia de São Paulo) ou data e hora ISO 8601. */
export const dateArg = (what: string) =>
  z
    .union([z.iso.datetime({ offset: true }), z.iso.date()])
    .optional()
    .describe(`${what} (ISO 8601: \`2026-10-01\` ou \`2026-10-01T09:00:00-03:00\`).`)
export const asTimestamp = (v: string) => (v.length === 10 ? `${v}T00:00:00-03:00` : v)

// ---------------------------------------------------------------------------
// list_posts
// ---------------------------------------------------------------------------

const platformFilter = platformArg
  .optional()
  .describe('Só desta rede: `instagram` ou `linkedin`. Omita para ver as duas.')

const ListPostsInput = z.object({
  account: z.string().min(1).optional().describe('Conta: id, @ do Instagram ou link `/in/` do LinkedIn.'),
  platform: platformFilter,
  kind: AccountKind.optional().describe('Tipo de conta: `own` (própria), `rival` (perfil de inspiração acompanhado) ou `reference` (perfil de inspiração só com posts analisados pelo link).'),
  format: PostFormat.optional(),
  since: dateArg('Posts publicados a partir de'),
  until: dateArg('Posts publicados antes de'),
  outlier_tier: OutlierTier.optional(),
  at_day: GrowthDayArg
    .optional()
    .describe('Idade do post em dias (1, 3, 7, 14 ou 28): só posts que já têm essa idade, cada um com o valor nesse dia (`at_day_value`) e a razão contra a conta na mesma idade (`at_day_ratio`).'),
  sort: z
    .enum(['recent', 'views', 'outlier', 'comments', 'at_day'])
    .optional()
    .describe('Ordem: `recent` (padrão), `views`, `outlier`, `comments` ou `at_day` (valor no dia `at_day`; exige `at_day`); sempre do maior para o menor.'),
  limit: limitArg,
  cursor: cursorArg,
})

const ListPostsOutput = z.object({
  posts: z.array(PostSummary.extend(AtDaySchema.shape)),
  next_cursor: z.string().nullable().describe('Passe em `cursor` para a próxima página; nulo quando acabou.'),
})

const NUMERIC = /^-?\d+(\.\d+)?$/

/** Rótulo da ordenação no cursor: `at_day:<d>` amarra o cursor ao marco. */
const cursorSort = (sort: PostSort, atDay?: GrowthDay) => (sort === 'at_day' ? `at_day:${atDay}` : sort)

function readPostsCursor(cursor: string, sort: string): { k: string; t: string; id: string } {
  const c = decodeCursor(cursor)
  const { s, k, t, id } = c
  if (s !== sort) throw new ActionError('invalid_body', `cursor é de outra ordenação (\`sort: ${s}\`)`)
  if (!k || !NUMERIC.test(k) || !id || !isUuid(id) || !t || !CURSOR_TIME.test(t)) {
    throw new ActionError('invalid_body', 'cursor inválido: use o `next_cursor` devolvido pela própria tool')
  }
  return { k, t, id }
}

export const listPostsTool: ToolDef<typeof ListPostsInput, typeof ListPostsOutput> = {
  name: 'list_posts',
  title: 'Listar posts',
  description:
    'Use para navegar pelos posts coletados do Instagram e do LinkedIn (próprios e de perfis de inspiração) com ' +
    'filtros: rede (`platform`; passe quando o usuário falar de uma rede só), conta, tipo de conta, formato, ' +
    'período, tier de outlier. Ordena por `recent`, `views`, `outlier` ou `comments`. Com `at_day` (1, 3, 7, 14 ou 28) ' +
    'cada post traz o valor naquela idade e a razão contra a conta; `sort: at_day` mostra quem estava melhor no mesmo ' +
    'dia de vida (compare pela mesma idade: posts novos ainda não terminaram de crescer). Devolve resumos ' +
    '(métricas, outlier, tema e hook), sem transcrição; para o post completo use `get_post`. ' +
    'Pagina com `cursor` (`next_cursor` da resposta anterior).',
  input: ListPostsInput,
  output: ListPostsOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const sort = args.sort ?? 'recent'
    const limit = args.limit ?? 20
    if (sort === 'at_day' && !args.at_day) throw new ActionError('invalid_body', 'passe `at_day` para ordenar por idade')
    const sortTag = cursorSort(sort, args.at_day)
    const after = args.cursor ? readPostsCursor(args.cursor, sortTag) : undefined
    return withUser(tc.deps.sql, ctx.userId, async (tx) => {
      const where: SQL[] = []
      let handle: string | null = null
      if (args.account) {
        const acc = await resolveAccountRef(tx, ctx, args.account, args.platform)
        handle = acc.handle
        where.push(dsql`p.account_id = ${acc.id}::uuid`)
      }
      if (args.platform) where.push(dsql`p.platform = ${args.platform}::public.platform`)
      if (args.kind) where.push(dsql`acc.kind = ${args.kind}::public.account_kind`)
      if (args.format) where.push(dsql`p.format = ${args.format}::public.post_format`)
      if (args.since) where.push(dsql`p.posted_at >= ${asTimestamp(args.since)}::timestamptz`)
      if (args.until) where.push(dsql`p.posted_at < ${asTimestamp(args.until)}::timestamptz`)
      if (args.outlier_tier) where.push(dsql`p.outlier_tier = ${args.outlier_tier}`)
      if (args.at_day) where.push(dsql`p.posted_at <= now() - make_interval(days => ${args.at_day}::int)`)

      const rows = await selectPostSummaries(tx, {
        companyId: ctx.companyId,
        where,
        sort,
        limit: limit + 1,
        ...(after ? { after } : {}),
        ...(args.at_day ? { atDay: args.at_day } : {}),
      })
      const page = rows.slice(0, limit)
      const last = page.at(-1)
      const next_cursor = rows.length > limit && last ? encodeCursor({ s: sortTag, ...last.cursorKey }) : null
      const posts = page.map(strip)

      const of = handle ? ` de @${handle}` : ''
      const tiers = tierCounts(posts)
      const lines = [
        `${posts.length} posts${of} (ordem: ${sort})${tiers ? `; ${tiers}` : ''}.`,
        ...posts.map(postLine),
      ]
      if (next_cursor) lines.push('Há mais: passe `next_cursor` em `cursor` para a próxima página.')
      return { summary: lines.join('\n'), data: { posts, next_cursor } }
    })
  },
}

// ---------------------------------------------------------------------------
// get_post
// ---------------------------------------------------------------------------

const GetPostInput = z.object({
  post_id: z.string().min(1).optional().describe('Id do post (de `list_posts`, `top_outliers` etc.).'),
  url: z.string().min(1).optional().describe('Link do post no Instagram (`/p/`, `/reel/`) ou no LinkedIn (`/posts/…`, `/feed/update/…`), se não tiver o id.'),
})

const Snapshot = z.object({
  captured_at: z.string(),
  ...metricFields(POST_METRICS),
  // C2 — métricas oficiais (nulas nos snapshots do Apify)
  source: z.enum(['apify', 'official']).describe('`official` = insights oficiais do Instagram (conta própria conectada).'),
  reach: z.number().nullable(),
  saves: z.number().nullable(),
  reposts: z.number().nullable(),
  follows: z.number().nullable(),
  profile_visits: z.number().nullable(),
  avg_watch_seconds: z.number().nullable(),
  total_watch_seconds: z.number().nullable(),
  skip_rate: z.number().nullable(),
})

const GrowthPointSchema = z.object({
  day: GrowthDayArg,
  value: z.number().nullable().describe('Métrica do post (`score_metric`) no marco.'),
  captured_at: z.string().nullable().describe('Quando foi o snapshot usado (São Paulo).'),
  age_hours: z.number().nullable().describe('Idade real do post no snapshot usado, em horas.'),
  missing: z
    .enum(['not_reached', 'no_snapshot', 'metric_null'])
    .nullable()
    .describe('Por que `value` é nulo: o post ainda não tem essa idade, não houve coleta na faixa do marco ou o snapshot veio sem a métrica.'),
  baseline_median: z.number().nullable().describe('Mediana da conta no mesmo marco (até 20 posts anteriores; nula com menos de 5).'),
  baseline_posts: z.number().int().describe('Quantos posts anteriores tinham o marco.'),
  ratio: z.number().nullable().describe('`value` ÷ `baseline_median`.'),
  source: z.enum(['apify', 'official']).nullable().describe('Fonte do snapshot usado: no marco 1 o Apify; nos outros, o oficial quando houver.'),
})

const Growth = z.object({ metric: ScoreMetric, points: z.array(GrowthPointSchema) })

const MISSING_PT = { not_reached: 'ainda não', no_snapshot: '— (sem coleta)', metric_null: '— (sem métrica)' } as const

/** "Curva (views): 1d 1,2 mil (0,8x) · 3d 4,5 mil (1,6x) · 7d — (sem coleta) · 14d ainda não · 28d ainda não." */
export function growthLine(g: { metric: 'views' | 'engagement'; points: GrowthPoint[] }): string | null {
  if (g.points.length === 0) return null
  const parts = g.points.map((p) => {
    if (p.missing) return `${p.day}d ${MISSING_PT[p.missing]}`
    const ratio = p.ratio === null ? '' : ` (${String(p.ratio).replace('.', ',')}x)`
    return `${p.day}d ${fmtCompact(p.value)}${ratio}`
  })
  return `Curva (${g.metric === 'engagement' ? 'engajamento' : 'views'}): ${parts.join(' · ')}.`
}

export const Analysis = z.object({
  model: z.string(),
  created_at: z.string(),
  transcript: z.string().nullable(),
  slides: z.array(z.record(z.string(), z.unknown())).nullable(),
  spoken_hook: z.string().nullable(),
  hook_framework: z.string().nullable(),
  hook_structure: z.string().nullable(),
  text_hook: z.string().nullable(),
  visual_hook_graphic: z.string().nullable(),
  visual_hook_movement: z.string().nullable(),
  visual_hook_layout: z.string().nullable(),
  visual_format: z.string().nullable(),
  audio_hook_structure: z.string().nullable(),
  audio_hook_specifics: z.string().nullable(),
  topic: z.string().nullable(),
  topic_summary: z.string().nullable(),
  content_structure: z.string().nullable(),
  cta: z.string().nullable(),
  content_type: z.string().nullable().describe('Demo, Tutorial ou Take (opinião, notícia, reação).'),
  hook_score: z.number().nullable().describe('Nota do gancho de 1 a 10 dada pela análise.'),
  strengths: z.array(z.string()).describe('O que faz o conteúdo funcionar.'),
  weaknesses: z.array(z.string()).describe('O que enfraquece ou o que melhoraria.'),
  words_per_minute: z.number().nullable().describe('Palavras faladas por minuto (vídeo).'),
  cuts_first_10s: z.number().nullable().describe('Cortes nos primeiros 10 segundos (vídeo).'),
  energy: z.string().nullable().describe('Energia do vídeo: baixa, média ou alta.'),
})

export type Analysis = z.infer<typeof Analysis>

const GetPostOutput = PostSummary.extend({
  caption: z.string().nullable(),
  thumbnail_url: z.string().nullable(),
  duration_seconds: z.number().nullable(),
  is_pinned: z.boolean(),
  metrics_updated_at: z.string().nullable(),
  analysis_error: z.string().nullable(),
  baseline_median: z.number().nullable().describe('Mediana da métrica (`score_metric`) dos 20 posts anteriores da conta.'),
  baseline_median_null_reason: NullReason.nullable(),
  snapshots: z.array(Snapshot).describe('Métricas ao longo do tempo, da mais antiga à mais recente.'),
  growth: Growth.describe('Curva do post em 1, 3, 7, 14 e 28 dias, com a razão contra a mediana da conta na mesma idade.'),
  official: OfficialPost.nullable(),
  analysis: Analysis.nullable().describe('Análise mais recente (transcrição ou slides e todos os campos).'),
})

const ANALYSIS_COLUMNS = [
  'transcript',
  'spoken_hook',
  'hook_framework',
  'hook_structure',
  'text_hook',
  'visual_hook_graphic',
  'visual_hook_movement',
  'visual_hook_layout',
  'visual_format',
  'audio_hook_structure',
  'audio_hook_specifics',
  'topic',
  'topic_summary',
  'content_structure',
  'cta',
  'content_type',
  'energy',
] as const

/** Análise mais recente do post (transcrição ou slides e todos os campos), ou nula. */
export async function readLatestAnalysis(tx: Tx, companyId: string, postId: string): Promise<Analysis | null> {
  const [an] = await tx.execute<Record<string, unknown>>(dsql`
    select model, created_at, slides, hook_score, strengths, weaknesses, words_per_minute, cuts_first_10s,
      ${dsql.raw(ANALYSIS_COLUMNS.join(', '))} from public.post_analysis
    where post_id = ${postId}::uuid and company_id = ${companyId}::uuid
    order by created_at desc, id desc limit 1
  `)
  if (!an) return null
  return {
    model: an.model as string,
    created_at: toSaoPauloIso(an.created_at as string)!,
    slides: (typeof an.slides === 'string' ? JSON.parse(an.slides) : an.slides) as Record<string, unknown>[] | null,
    ...(Object.fromEntries(ANALYSIS_COLUMNS.map((c) => [c, (an[c] as string | null) ?? null])) as Record<
      (typeof ANALYSIS_COLUMNS)[number],
      string | null
    >),
    hook_score: toNumber(an.hook_score as string | number | null),
    strengths: (an.strengths as string[] | null) ?? [],
    weaknesses: (an.weaknesses as string[] | null) ?? [],
    words_per_minute: toNumber(an.words_per_minute as string | number | null),
    cuts_first_10s: toNumber(an.cuts_first_10s as string | number | null),
  }
}

export const getPostTool: ToolDef<typeof GetPostInput, typeof GetPostOutput> = {
  name: 'get_post',
  title: 'Post completo',
  description:
    'Use quando precisar do post inteiro (Instagram ou LinkedIn) para estudar ou se inspirar: métricas e histórico ' +
    '(`snapshots`), outlier com a mediana de base, legenda e a análise completa (transcrição, slides ou texto, ' +
    'hooks, estrutura, CTA). ' +
    '`growth` traz a curva em 1/3/7/14/28 dias com a razão contra a conta na mesma idade: compare posts pela mesma idade, não pelo total. ' +
    '`official` traz os insights oficiais do Instagram (alcance, salvamentos, compartilhamentos, tempo assistido; só a conta própria conectada, até 48h de atraso). ' +
    'Passe `post_id` ou `url`. Post que não está na biblioteca → `not_found`; aí use `analyze_post_url`.',
  input: GetPostInput,
  output: GetPostOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    if (!args.post_id && !args.url) throw new ActionError('invalid_body', 'passe `post_id` ou `url`')
    let by: SQL
    if (args.post_id) {
      if (!isUuid(args.post_id)) throw new ActionError('not_found')
      by = dsql`p.id = ${args.post_id.toLowerCase()}::uuid`
    } else {
      const detected = detectPost(args.url!)
      if (!detected) throw new ActionError('invalid_url')
      // Pela url também: um post `share`/`ugcPost` guarda o id do urn e a url com o tipo real.
      by = dsql`p.platform = ${detected.platform}::public.platform and (p.external_id = ${detected.externalId} or p.url = ${detected.url})`
    }

    return withUser(tc.deps.sql, ctx.userId, async (tx) => {
      const [summary] = await selectPostSummaries(tx, { companyId: ctx.companyId, where: [by], sort: 'recent', limit: 1 })
      if (!summary) {
        throw new ActionError(
          'not_found',
          args.post_id ? 'post não está nesta company' : 'post fora da biblioteca: use `analyze_post_url` com esse link',
        )
      }
      const id = summary.id
      const [extra] = await tx.execute<{
        caption: string | null
        thumbnail_url: string | null
        duration_seconds: string | null
        is_pinned: boolean
        metrics_updated_at: string | null
        analysis_error: string | null
        baseline_median: string | null
      }>(dsql`
        select caption, thumbnail_url, duration_seconds, is_pinned, metrics_updated_at, analysis_error, baseline_median
        from public.post_with_score where id = ${id}::uuid and company_id = ${ctx.companyId}::uuid
      `)
      const snaps = await tx.execute<{
        captured_at: string
        views: number | null
        likes: number | null
        comments: number | null
        shares: number | null
        [k: string]: unknown
      }>(dsql`
        select captured_at, views, likes, comments, shares, source, reach, saves, reposts, follows, profile_visits,
          avg_watch_ms, total_watch_ms, skip_rate
        from public.post_snapshot
        where post_id = ${id}::uuid and company_id = ${ctx.companyId}::uuid
        order by captured_at asc, id asc
      `)
      const baseline = toNumber(extra!.baseline_median)
      const analysis = await readLatestAnalysis(tx, ctx.companyId, id)
      const growth = await readGrowth(tx, ctx.companyId, id)
      const data = {
        ...strip(summary),
        caption: extra!.caption,
        thumbnail_url: extra!.thumbnail_url,
        duration_seconds: toNumber(extra!.duration_seconds),
        is_pinned: extra!.is_pinned,
        metrics_updated_at: toSaoPauloIso(extra!.metrics_updated_at),
        analysis_error: extra!.analysis_error,
        ...metricWithReason('baseline_median', round(baseline)),
        snapshots: [...snaps].map((s) => ({
          captured_at: toSaoPauloIso(s.captured_at)!,
          ...metricWithReason('views', s.views, viewsReason(summary.platform)),
          ...metricWithReason('likes', s.likes),
          ...metricWithReason('comments', s.comments),
          ...metricWithReason('shares', s.shares),
          ...snapshotOfficialFields(s),
        })),
        analysis,
        growth,
        official: await readPostOfficial(tx, ctx.companyId, id, summary.format),
      }

      const curve = growthLine(growth)
      const lines = [
        `Post de @${data.account_handle} (${data.platform}/${data.format}, ${data.posted_at ?? 'sem data'}): ` +
          (data.platform === 'linkedin'
            ? `engajamento ${fmtNumber(engagementOf(data.likes, data.comments, data.shares))} (curtidas + 2×comentários + 3×compartilhamentos; o LinkedIn não expõe views), `
            : `${fmtNumber(data.views)} views, `) +
          `${fmtNumber(data.likes)} curtidas, ${fmtNumber(data.comments)} comentários.`,
        data.outlier_score === null
          ? 'Outlier: sem base suficiente (menos de 5 posts anteriores).'
          : `Outlier: ${String(data.outlier_score).replace('.', ',')}x (${data.outlier_tier}) sobre a mediana de ${fmtNumber(data.baseline_median)} ${data.score_metric === 'engagement' ? 'de engajamento' : 'views'}.`,
        ...(curve ? [curve] : []),
        ...(data.official ? [officialPostLine(data.official)] : []),
        analysis
          ? `Análise (${analysis.model}): tema "${analysis.topic ?? '—'}"; hook "${data.spoken_hook ?? '—'}"` +
            `${analysis.hook_score !== null ? ` (nota ${analysis.hook_score}/10)` : ''}.` +
            `${analysis.strengths.length ? `\nFunciona: ${analysis.strengths.join('; ')}.` : ''}` +
            `${analysis.weaknesses.length ? `\nMelhoraria: ${analysis.weaknesses.join('; ')}.` : ''}`
          : `Sem análise ainda (status ${data.analysis_status}).`,
        `${data.snapshots.length} snapshots de métricas.`,
      ]
      return { summary: lines.join('\n'), data }
    })
  },
}

// ---------------------------------------------------------------------------
// search_posts
// ---------------------------------------------------------------------------

const SearchPostsInput = z.object({
  query: z.string().trim().min(1).describe('O que procurar, em linguagem natural (ex.: "preço de clareamento").'),
  kind: AccountKind.optional().describe('Só posts de contas deste tipo.'),
  platform: platformFilter,
  limit: limitArg,
})

const SearchHit = PostSummary.extend({ similarity: z.number().describe('Similaridade de cosseno, de 0 a 1.') })
const SearchPostsOutput = z.object({ posts: z.array(SearchHit) })

export const searchPostsTool: ToolDef<typeof SearchPostsInput, typeof SearchPostsOutput> = {
  name: 'search_posts',
  title: 'Buscar posts por assunto',
  description:
    'Use para achar posts já analisados (Instagram e LinkedIn) sobre um assunto, por significado e não só por ' +
    'palavra (busca semântica sobre tema e hook). Passe `platform` para uma rede só. Bom para "o que já foi ' +
    'feito sobre X?". Devolve resumos com `similarity`.',
  input: SearchPostsInput,
  output: SearchPostsOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const hits = await searchPosts(tc.deps, ctx, {
      query: args.query,
      ...(args.kind ? { kind: args.kind } : {}),
      ...(args.platform ? { platform: args.platform } : {}),
      ...(args.limit ? { limit: args.limit } : {}),
    })
    const posts = hits.length
      ? await withUser(tc.deps.sql, ctx.userId, async (tx) => {
          const ids = hits.map((h) => h.postId)
          const rows = await selectPostSummaries(tx, {
            companyId: ctx.companyId,
            where: [dsql`p.id in (${dsql.join(ids.map((id) => dsql`${id}::uuid`), dsql`, `)})`],
            sort: 'recent',
            limit: ids.length,
          })
          const byId = new Map(rows.map((r) => [r.id, strip(r)]))
          return hits
            .filter((h) => byId.has(h.postId))
            .map((h) => ({ ...byId.get(h.postId)!, similarity: round(h.similarity, 3)! }))
        })
      : []
    const lines = [`${posts.length} posts parecidos com "${args.query}".`, ...posts.map(postLine)]
    return { summary: lines.join('\n'), data: { posts } }
  },
}

// ---------------------------------------------------------------------------
// top_outliers
// ---------------------------------------------------------------------------

const TopOutliersInput = z.object({
  kind: z.enum(['own', 'rival', 'all']).optional().describe('`own` (só os seus), `rival` (perfis de inspiração acompanhados) ou `all` (padrão, inclui os só analisados).'),
  platform: platformFilter,
  period_days: z.number().int().min(1).max(365).optional().describe('Janela em dias até hoje (padrão 30).'),
  min_tier: OutlierTier.optional().describe(
    'Tier mínimo (padrão `hit`), na ordem viral > hit > above_average > average > below_average.',
  ),
  limit: limitArg,
})

const TopOutliersOutput = z.object({ posts: z.array(PostSummary) })

export const topOutliersTool: ToolDef<typeof TopOutliersInput, typeof TopOutliersOutput> = {
  name: 'top_outliers',
  title: 'Posts que mais performaram',
  description:
    'Use para achar o que funcionou: os posts com maior outlier no período, seus ou de perfis de inspiração. No Instagram o ' +
    'outlier é views sobre a mediana da própria conta; no LinkedIn (sem views) é o engajamento ' +
    '(`score_metric`). Passe `platform` quando o usuário falar de uma rede só (ex.: "meu LinkedIn"). É o ponto ' +
    'de partida para gerar ideias. Ordenado por `outlier_score`.',
  input: TopOutliersInput,
  output: TopOutliersOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const kind = args.kind ?? 'all'
    const days = args.period_days ?? 30
    const minTier = args.min_tier ?? 'hit'
    const tiers = OUTLIER_TIERS.slice(0, OUTLIER_TIERS.indexOf(minTier) + 1)
    const where: SQL[] = [
      dsql`p.outlier_tier in (${dsql.join(tiers.map((t) => dsql`${t}`), dsql`, `)})`,
      dsql`p.posted_at >= now() - make_interval(days => ${days})`,
    ]
    if (kind !== 'all') where.push(dsql`acc.kind = ${kind}::public.account_kind`)
    if (args.platform) where.push(dsql`p.platform = ${args.platform}::public.platform`)
    const rows = await withUser(tc.deps.sql, ctx.userId, (tx) =>
      selectPostSummaries(tx, { companyId: ctx.companyId, where, sort: 'outlier', limit: args.limit ?? 20 }),
    )
    const posts = rows.map(strip)
    const who = kind === 'own' ? 'seus' : kind === 'rival' ? 'de perfis de inspiração' : 'de todas as contas'
    const tiersText = tierCounts(posts)
    const lines = [
      `${posts.length} posts ${who} com tier ≥ ${minTier} nos últimos ${days} dias${tiersText ? `; ${tiersText}` : ''}.`,
      ...posts.map(postLine),
    ]
    return { summary: lines.join('\n'), data: { posts } }
  },
}

// ---------------------------------------------------------------------------
// posting_time_performance
// ---------------------------------------------------------------------------

const TimesInput = z.object({
  account: z.string().min(1).optional().describe('Conta: id, @ do Instagram ou link `/in/` do LinkedIn. Padrão: a conta própria.'),
  platform: platformFilter.describe('Rede da conta própria quando `account` é omitido (padrão: a primeira conta própria).'),
  period_days: z.number().int().min(1).max(365).optional().describe('Janela em dias até agora (padrão 90).'),
})

const HeatCell = z.object({
  dow: z.number().int().min(0).max(6).describe('Dia da semana em São Paulo: 0 = domingo … 6 = sábado.'),
  bucket: z.number().int().min(0).max(7).describe('Faixa de 3 h em São Paulo: 0 = 0h–3h … 7 = 21h–24h.'),
  posts: z.number().int(),
  ...metricFields(['median_views', 'median_outlier'] as const),
})
const BestWindow = z.object({
  dow: z.number().int(),
  bucket: z.number().int(),
  posts: z.number().int(),
  median_outlier: z.number(),
  text: z.string().describe('Ex.: "terça 18h–21h (mediana 2,1×, 6 posts)".'),
})
const TimesOutput = z.object({
  account: z.object({ id: z.string(), handle: z.string(), kind: AccountKind }),
  period_days: z.number().int(),
  cells: z.array(HeatCell).describe('Só as células com posts: grade dia × faixa de 3 h (horário de São Paulo).'),
  best_windows: z.array(BestWindow).describe('Até 3 células com pelo menos 2 posts, pela maior mediana de outlier.'),
})

const DOW_PT = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'] as const
const windowText = (dow: number, bucket: number, score: number, posts: number) =>
  `${DOW_PT[dow]} ${bucket * 3}h–${bucket * 3 + 3}h (mediana ${String(score).replace('.', ',')}×, ${posts} posts)`

export const postingTimePerformanceTool: ToolDef<typeof TimesInput, typeof TimesOutput> = {
  name: 'posting_time_performance',
  title: 'Desempenho por horário de postagem',
  description:
    'Use para descobrir em que dias e horários os posts de uma conta do Instagram ou do LinkedIn (por padrão, a ' +
    'própria) rendem mais. Passe `platform` (ou `account`) para escolher a rede quando há conta própria nas duas. ' +
    'O LinkedIn não expõe views: lá `median_views` vem nulo e vale `median_outlier` (engajamento). ' +
    'Devolve a grade dia da semana × faixa de 3 h no horário de São Paulo (posts, mediana de views e de outlier) ' +
    'e as 3 melhores janelas em texto. Só conta janelas com pelo menos 2 posts.',
  input: TimesInput,
  output: TimesOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const days = args.period_days ?? 90
    return withUser(tc.deps.sql, ctx.userId, async (tx) => {
      let acc
      if (args.account) acc = await resolveAccountRef(tx, ctx, args.account, args.platform)
      else {
        const [own] = await tx.execute<{ id: string; platform: z.infer<typeof platformArg>; handle: string; kind: z.infer<typeof AccountKind> }>(dsql`
          select id, platform, handle, kind from public.account
          where company_id = ${ctx.companyId}::uuid and kind = 'own'
            ${args.platform ? dsql`and platform = ${args.platform}::public.platform` : dsql``}
          order by created_at, handle limit 1`)
        if (!own) throw new ActionError('not_found', 'a company não tem conta própria nessa rede; passe `account`')
        acc = own
      }
      const [range] = await tx.execute<{ from: string; to: string }>(dsql`
        select (now() - make_interval(days => ${days}))::text as "from", now()::text as "to"`)
      const { from, to } = range!
      const heat = await tx.execute<{ dow: number; bucket: number; median_score: string | null; posts: number }>(dsql`
        select dow, bucket, median_score, posts
        from public.posting_heatmap(${acc.id}::uuid, ${from}::timestamptz, ${to}::timestamptz)`)
      const views = await tx.execute<{ dow: number; bucket: number; median_views: string | null }>(dsql`
        select extract(dow from p.posted_at at time zone 'America/Sao_Paulo')::int as dow,
          (extract(hour from p.posted_at at time zone 'America/Sao_Paulo')::int / 3) as bucket,
          (percentile_cont(0.5) within group (order by p.views))::numeric as median_views
        from public.post_with_score p
        where p.account_id = ${acc.id}::uuid and p.company_id = ${ctx.companyId}::uuid
          and p.posted_at >= ${from}::timestamptz and p.posted_at < ${to}::timestamptz
        group by 1, 2`)
      const viewsOf = new Map([...views].map((v) => [`${v.dow}:${v.bucket}`, toNumber(v.median_views)]))

      const cells = [...heat]
        .map((h) => ({
          dow: h.dow,
          bucket: h.bucket,
          posts: h.posts,
          ...metricWithReason('median_views', viewsOf.get(`${h.dow}:${h.bucket}`) ?? null, viewsReason(acc.platform)),
          ...metricWithReason('median_outlier', round(toNumber(h.median_score))),
        }))
        .sort((x, y) => x.dow - y.dow || x.bucket - y.bucket)
      const best_windows = cells
        .filter((c) => c.posts >= 2 && c.median_outlier !== null)
        .sort((x, y) => y.median_outlier! - x.median_outlier! || y.posts - x.posts)
        .slice(0, 3)
        .map((c) => ({
          dow: c.dow,
          bucket: c.bucket,
          posts: c.posts,
          median_outlier: c.median_outlier!,
          text: windowText(c.dow, c.bucket, c.median_outlier!, c.posts),
        }))

      const total = cells.reduce((n, c) => n + c.posts, 0)
      const lines = [
        `@${acc.handle}, últimos ${days} dias (horário de São Paulo): ${total} posts em ${cells.length} janelas.`,
        best_windows.length
          ? `Melhores janelas (mediana do outlier, mínimo 2 posts):\n${best_windows.map((w, i) => `${i + 1}. ${w.text}`).join('\n')}`
          : 'Ainda não há janela com pelo menos 2 posts e outlier calculado para recomendar.',
      ]
      return {
        summary: lines.join('\n'),
        data: { account: { id: acc.id, handle: acc.handle, kind: acc.kind }, period_days: days, cells, best_windows },
      }
    })
  },
}

// ---------------------------------------------------------------------------
// Ações: analyze_post_url, reanalyze_post, delete_post
// ---------------------------------------------------------------------------

const AnalyzeUrlInput = z.object({
  url: z.string().min(1).describe('Link do post no Instagram (`/p/`, `/reel/`, `/tv/`) ou do LinkedIn (`/posts/…`, `/feed/update/…`), com ou sem parâmetros.'),
})
const AnalyzeUrlOutput = z.object({
  job_id: z.string().nullable().describe('Job da análise; nulo quando o post já estava analisado.'),
  already_analyzed: z.boolean(),
  post_id: z.string().nullable().describe('Id do post quando ele já está na biblioteca e analisado.'),
  analysis: Analysis.nullable().describe('A análise pronta (mesmos campos do `get_post`), quando já existia.'),
})

export const analyzePostUrlTool: ToolDef<typeof AnalyzeUrlInput, typeof AnalyzeUrlOutput> = {
  name: 'analyze_post_url',
  title: 'Analisar post por link',
  description:
    'Use quando o usuário mandar o link de um post do Instagram ou do LinkedIn para estudar (de qualquer conta). ' +
    'Se o post já está na biblioteca e analisado, devolve a análise na hora; senão coleta e analisa ' +
    '(transcrição, slides ou texto, hooks, estrutura) e depois o post aparece em `get_post`.',
  input: AnalyzeUrlInput,
  output: AnalyzeUrlOutput,
  annotations: {},
  collects: true,
  async handler(ctx, args, tc) {
    const detected = detectPost(args.url)
    if (!detected) throw new ActionError('invalid_url')
    const done = await withUser(tc.deps.sql, ctx.userId, async (tx) => {
      const [row] = await tx.execute<{ id: string }>(dsql`
        select p.id from public.post p
        where p.company_id = ${ctx.companyId}::uuid and p.platform = ${detected.platform}::public.platform
          and (p.external_id = ${detected.externalId} or p.url = ${detected.url}) and p.analysis_status = 'done'
        limit 1`)
      if (!row) return null
      const analysis = await readLatestAnalysis(tx, ctx.companyId, row.id)
      return analysis ? { postId: row.id, analysis } : null
    })
    if (done) {
      const { postId, analysis } = done
      return {
        summary:
          `Esse post já foi analisado (id ${postId}); nada foi enfileirado. Análise (${analysis.model}): ` +
          `tema "${analysis.topic ?? '—'}"; hook "${analysis.spoken_hook ?? analysis.text_hook ?? '—'}". ` +
          'Para o post completo use `get_post`.',
        data: { job_id: null, already_analyzed: true, post_id: postId, analysis },
      }
    }
    const { jobId } = await analyzePostUrl(tc.deps, ctx, detected.url)
    return {
      summary: `Análise de ${detected.url} iniciada. ${jobQueuedLine(jobId)}`,
      data: { job_id: jobId, already_analyzed: false, post_id: null, analysis: null },
    }
  },
}

const PostIdInput = z.object({ post_id: z.string().min(1).describe('Id do post (de `list_posts`, `get_post` etc.).') })
const ReanalyzeOutput = z.object({ post_id: z.string(), job_id: z.string() })

export const reanalyzePostTool: ToolDef<typeof PostIdInput, typeof ReanalyzeOutput> = {
  name: 'reanalyze_post',
  title: 'Reanalisar post',
  description:
    'Use quando a análise de um post falhou (`analysis_status: failed`) ou está incompleta e o usuário quer ' +
    'refazer. Busca a mídia de novo e substitui a análise.',
  input: PostIdInput,
  output: ReanalyzeOutput,
  annotations: {},
  collects: true,
  async handler(ctx, args, tc) {
    const { jobIds } = await reanalyzePosts(tc.deps, ctx, [args.post_id])
    const jobId = jobIds[0]!
    return {
      summary: `Reanálise do post ${args.post_id} iniciada. ${jobQueuedLine(jobId)}`,
      data: { post_id: args.post_id, job_id: jobId },
    }
  },
}

const DeletePostOutput = z.object({ post_id: z.string(), deleted: z.literal(true) })

export const deletePostTool: ToolDef<typeof PostIdInput, typeof DeletePostOutput> = {
  name: 'delete_post',
  title: 'Apagar post',
  description:
    'Use quando o usuário quiser tirar um post da biblioteca (com métricas e análise); cards que apontavam para ' +
    `ele ficam sem o post. ${CONFIRM_FIRST}`,
  input: PostIdInput,
  output: DeletePostOutput,
  annotations: { destructiveHint: true },
  async handler(ctx, args, tc) {
    const { deleted } = await deletePosts(tc.deps, ctx, [args.post_id])
    if (deleted === 0) throw new ActionError('not_found')
    return { summary: `Post ${args.post_id} apagado.`, data: { post_id: args.post_id, deleted: true as const } }
  },
}

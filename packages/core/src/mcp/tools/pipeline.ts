import { canvasExportState } from '../../actions/canvas.js'
import { cardRenderInfo } from '../../actions/carousel.js'
import { isSlideCard } from '../../actions/carousel-card.js'
import { cardEditorUrl } from '../../actions/carousel-editor.js'
import { webUrlOf } from '../../actions/deps.js'
import { sql as dsql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { withUser, type Tx } from '@repo/db'
import { ActionError, isUuid } from '../../actions/deps.js'
import {
  createPipelineCard,
  createPipelineCards,
  deletePipelineCard,
  adaptPipelineCard,
  MAX_BATCH,
  updatePipelineCard,
  type PipelineCardRow,
} from '../../actions/pipeline.js'
import type { ToolDef } from '../define.js'
import {
  CONFIRM_FIRST,
  CURSOR_TIME,
  cursorArg,
  decodeCursor,
  encodeCursor,
  fmtNumber,
  limitArg,
  metricFields,
  metricWithReason,
  platformArg,
  toSaoPauloIso,
} from '../format.js'
import { PostSummary, asTimestamp, dateArg, postLine, selectPostSummaries } from './posts.js'
import { ARCHETYPE_NAMES } from '../../research.js'
import {
  CARD_RESULT_COLUMNS,
  cardResultJoin,
  getPipelineResults,
  type ResultGroup,
  toCardResult,
  type CardResult,
  type CardResultRow,
} from '../../actions/pipeline-results.js'
import { ResearchSourceSchema, researchSourceLine } from './research.js'

// Post do Reddit que originou cards antigos (a coleta do Reddit saiu; o vínculo continua legível).
const SNIPPET_CHARS = 300

const RedditPostSummary = z.object({
  id: z.string(),
  subreddit: z.string(),
  title: z.string(),
  ...metricFields(['score', 'num_comments'] as const),
  posted_at: z.string().nullable(),
  url: z.string().nullable(),
  snippet: z.string().nullable().describe(`Início do texto do post, até ${SNIPPET_CHARS} caracteres.`),
})
type RedditPostSummary = z.infer<typeof RedditPostSummary>

type RedditRow = {
  id: string
  subreddit: string
  title: string
  score: number | null
  num_comments: number | null
  posted_at: Date | string | null
  url: string | null
  snippet: string | null
}

/** Colunas de `RedditRow` para um `select ... from public.reddit_post rp join public.subreddit s`. */
const REDDIT_COLUMNS = dsql`
  rp.id, s.name as subreddit, rp.title, rp.score, rp.num_comments, rp.posted_at, rp.url,
  nullif(left(rp.body, ${SNIPPET_CHARS}), '') as snippet`

function toRedditSummary(r: RedditRow): RedditPostSummary {
  return {
    id: r.id,
    subreddit: r.subreddit,
    title: r.title,
    ...metricWithReason('score', r.score),
    ...metricWithReason('num_comments', r.num_comments),
    posted_at: toSaoPauloIso(r.posted_at),
    url: r.url,
    snippet: r.snippet,
  }
}

const redditLine = (p: RedditPostSummary) =>
  `- r/${p.subreddit}: ${p.title} (${fmtNumber(p.score)} pontos, ${fmtNumber(p.num_comments)} comentários, id ${p.id})`

// Ideia da pesquisa do dia que originou o card: o porquê, o ângulo e os links ficam legíveis no card.
const ResearchIdeaSummary = z.object({
  id: z.string(),
  title: z.string(),
  rank: z.number().int(),
  run_date: z.string(),
  archetypes: z.array(z.number().int()),
  why: z.string(),
  angle: z.string(),
  sources: z.array(ResearchSourceSchema),
})
type ResearchIdeaSummary = z.infer<typeof ResearchIdeaSummary>

async function loadResearchIdea(tx: Tx, companyId: string, ideaId: string): Promise<ResearchIdeaSummary | null> {
  const [i] = await tx.execute<{
    id: string
    title: string
    rank: number
    run_date: string
    archetypes: number[]
    why: string
    angle: string
    item_ids: string[]
  }>(dsql`
    select i.id, i.title, i.rank, r.run_date::text as run_date, i.archetypes, i.why, i.angle, i.item_ids
    from public.research_idea i
    join public.research_run r on r.id = i.run_id and r.company_id = i.company_id
    where i.id = ${ideaId}::uuid and i.company_id = ${companyId}::uuid`)
  if (!i) return null
  const items = i.item_ids.length
    ? await tx.execute<{ id: string; source: 'x' | 'reddit' | 'web' | 'github'; url: string; title: string | null; author: string | null; metrics: Record<string, number> }>(dsql`
        select id, source, url, title, author, metrics
        from public.research_item
        where company_id = ${companyId}::uuid and id in (${dsql.join(i.item_ids.map((id) => dsql`${id}::uuid`), dsql`, `)})`)
    : []
  const byId = new Map(items.map((x) => [x.id, x]))
  const sources = i.item_ids.flatMap((id) => {
    const x = byId.get(id)
    return x ? [{ source: x.source, url: x.url, title: x.title, author: x.author, metrics: x.metrics }] : []
  })
  return { id: i.id, title: i.title, rank: i.rank, run_date: i.run_date, archetypes: i.archetypes, why: i.why, angle: i.angle, sources }
}

const researchIdeaLines = (i: ResearchIdeaSummary) => [
  `Ideia da pesquisa de origem (${i.run_date}, nº ${i.rank}): ${i.title}`,
  `Arquétipo: ${i.archetypes.map((n) => ARCHETYPE_NAMES[n] ?? `#${n}`).join(', ')}`,
  `Por que é um vídeo: ${i.why}`,
  `Ângulo sugerido: ${i.angle}`,
  ...i.sources.map((s) => `- ${researchSourceLine(s)}`),
]

const CardStatus = z.enum(['idea', 'script', 'ready', 'published'])
const CardFormat = z.enum(['reel', 'carousel', 'text', 'image', 'document', 'video'])
const CardPlatform = platformArg
const CardSource = z.enum(['own', 'rival', 'reference', 'reddit', 'free', 'research'])
const Origin = z.enum(['web', 'mcp', 'automation', 'api'])
const STATUS_PT = { idea: 'ideia', script: 'roteiro', ready: 'pronto', published: 'publicado' } as const

// A — ciclo de aprendizado: quanto rendeu o post ligado ao card.
export const CardResultSchema = z
  .object({
    post_id: z.string(),
    url: z.string().nullable(),
    posted_at: z.string().nullable(),
    score_metric: z.enum(['views', 'engagement']).describe('Métrica da rede: views no Instagram; engajamento (curtidas + 2·comentários + 3·compartilhamentos) no LinkedIn.'),
    metric_value: z.number().nullable(),
    views: z.number().nullable(),
    likes: z.number().nullable(),
    comments: z.number().nullable(),
    shares: z.number().nullable(),
    outlier_score: z.number().nullable().describe('Métrica ÷ mediana dos 20 posts anteriores da conta; nulo com menos de 5 anteriores.'),
    outlier_tier: z.enum(['viral', 'hit', 'above_average', 'average', 'below_average']).nullable(),
    maturing: z.boolean().describe('O post tem menos de 14 dias: o número ainda sobe.'),
  })
  .describe('Resultado do post publicado ligado (`published_post_id`); nulo sem post ligado.')

const DAY_MS = 86_400_000
const multiplier = (x: number) => `${x.toFixed(1).replace('.', ',')}×`

/** "3,4× hit (12.300 views)" · "3,4× medindo (230 de engajamento)" · "sem multiplicador (500 views)". */
export function resultText(r: CardResult): string {
  const score = r.outlier_score === null ? 'sem multiplicador' : multiplier(r.outlier_score)
  const tier = r.maturing ? ' medindo' : r.outlier_tier ? ` ${r.outlier_tier}` : ''
  const metric = r.score_metric === 'engagement' ? `${fmtNumber(r.metric_value)} de engajamento` : `${fmtNumber(r.views)} views`
  return `${score}${tier} (${metric})`
}

const CardItem = z.object({
  id: z.string(),
  title: z.string(),
  status: CardStatus,
  platform: CardPlatform,
  format: CardFormat,
  source_type: CardSource,
  origin: Origin,
  origin_detail: z.string().nullable(),
  parent_card_id: z.string().nullable().describe('Card do qual esta variação saiu, se houver.'),
  has_research: z.boolean().describe('Se o card tem pesquisa (veja com `get_pipeline_card`).'),
  planned_for: z.string().nullable().describe('Quando a pessoa pretende publicar (horário de São Paulo); nulo fora do calendário.'),
  updated_at: z.string(),
  result: CardResultSchema.nullable(),
})
type CardItemRow = CardResultRow & {
  id: string
  title: string
  status: z.infer<typeof CardStatus>
  platform: z.infer<typeof CardPlatform>
  format: z.infer<typeof CardFormat>
  source_type: z.infer<typeof CardSource>
  origin: z.infer<typeof Origin>
  origin_detail: string | null
  parent_card_id: string | null
  has_research: boolean
  planned_for: Date | string | null
  updated_at: Date | string
  sort_t: string
}
const toItem = (r: CardItemRow): z.infer<typeof CardItem> => ({
  id: r.id,
  title: r.title,
  status: r.status,
  platform: r.platform,
  format: r.format,
  source_type: r.source_type,
  origin: r.origin,
  origin_detail: r.origin_detail,
  parent_card_id: r.parent_card_id,
  has_research: r.has_research,
  planned_for: toSaoPauloIso(r.planned_for),
  updated_at: toSaoPauloIso(r.updated_at)!,
  result: toCardResult(r),
})

/** "03/03 09:00" a partir do ISO de São Paulo. */
const plannedLabel = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}`

const cardLine = (c: Omit<z.infer<typeof CardItem>, 'result'> & { result?: CardResult | null }) =>
  `- [${STATUS_PT[c.status]}]${c.planned_for ? ` ${plannedLabel(c.planned_for)}` : ''} ${c.title} (${c.platform}/${c.format}, fonte ${c.source_type}, id ${c.id})` +
  (c.result ? ` · rendeu ${resultText(c.result)}` : '')

// D — publicação: estado de publicação e mídia do card em `list_pipeline` e `get_pipeline_card`.
const PublishStatus = z.enum(['none', 'scheduled', 'publishing', 'published', 'failed'])
const PublishInfo = z.object({
  status: PublishStatus.describe('`none`, `scheduled` (agendado), `publishing`, `published` ou `failed`.'),
  auto_publish: z.boolean().describe('Publica sozinho no `planned_for` (agendado).'),
  planned_for: z.string().nullable(),
  error_code: z.string().nullable().describe('Por que falhou (ex.: `not_connected`, `publish_unconfirmed`).'),
  error: z.string().nullable(),
  published_at: z.string().nullable(),
  published_url: z.string().nullable().describe('Link do post na rede, depois de publicado.'),
})
const PublishFields = {
  publish: PublishInfo,
  media_count: z.number().int().describe('Arquivos de mídia prontos no card (veja com `list_card_media`).'),
}
type PublishRow = {
  publish_status: z.infer<typeof PublishStatus>
  auto_publish: boolean
  publish_error_code: string | null
  publish_error: string | null
  published_at: Date | string | null
  published_url: string | null
  media_count: number
}
const PUBLISH_COLUMNS = dsql`c.publish_status, c.auto_publish, c.publish_error_code, c.publish_error, c.published_at,
  c.published_url, (select count(*)::int from public.card_media m
    where m.card_id = c.id and m.company_id = c.company_id and m.status = 'ready') as media_count`
/** Separa as colunas de publicação da linha e devolve `{ publish, media_count }`. */
function splitPublish<T extends PublishRow & { planned_for?: Date | string | null }>(row: T) {
  const { publish_status, auto_publish, publish_error_code, publish_error, published_at, published_url, media_count, ...rest } = row
  return {
    rest,
    extra: {
      publish: {
        status: publish_status,
        auto_publish,
        planned_for: toSaoPauloIso(row.planned_for ?? null),
        error_code: publish_error_code,
        error: publish_error,
        published_at: toSaoPauloIso(published_at),
        published_url,
      },
      media_count: Number(media_count),
    },
  }
}
const PUBLISH_PT = { none: '', scheduled: ' [agendado]', publishing: ' [publicando]', published: ' [publicado na rede]', failed: ' [publicação falhou]' } as const

// ---------------------------------------------------------------------------
// list_pipeline
// ---------------------------------------------------------------------------

const ListPipelineInput = z.object({
  status: CardStatus.optional().describe('Só cards neste status: `idea`, `script`, `ready` ou `published`.'),
  platform: CardPlatform.optional().describe('Só cards desta rede: `instagram` ou `linkedin`.'),
  format: CardFormat.optional().describe('Só cards deste formato: `reel`, `carousel`, `text`, `image`, `document` ou `video`.'),
  planned_from: dateArg('Calendário: só cards planejados a partir de'),
  planned_to: dateArg('Calendário: só cards planejados antes de'),
  publish_status: PublishStatus.optional().describe('Só cards neste estado de publicação (ex.: `scheduled`, `failed`).'),
  limit: limitArg,
  cursor: cursorArg,
})
const ListCardItem = CardItem.extend(PublishFields)
const ListPipelineOutput = z.object({
  cards: z.array(ListCardItem),
  next_cursor: z.string().nullable().describe('Passe em `cursor` para a próxima página; nulo quando acabou.'),
})

export const listPipelineTool: ToolDef<typeof ListPipelineInput, typeof ListPipelineOutput> = {
  name: 'list_pipeline',
  title: 'Listar a pipeline',
  description:
    'Use para ver os cards da pipeline de conteúdo (ideia → roteiro → pronto → publicado): título, status, rede, formato, ' +
    'fonte, origem e data planejada (`planned_for`), do atualizado mais recentemente ao mais antigo. Com `planned_from`/`planned_to` ' +
    'vira o calendário: só os cards planejados no período, em ordem de data (sem paginação). Não traz o `content`; para ele use ' +
    '`get_pipeline_card`. Passe `platform` para ver só os cards do Instagram ou do LinkedIn. Pagina com `cursor`.',
  input: ListPipelineInput,
  output: ListPipelineOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const limit = args.limit ?? 20
    let after: { t: string; id: string } | undefined
    if (args.cursor) {
      const { t, id } = decodeCursor(args.cursor)
      if (!t || !CURSOR_TIME.test(t) || !id || !isUuid(id)) {
        throw new ActionError('invalid_body', 'cursor inválido: use o `next_cursor` devolvido pela própria tool')
      }
      after = { t, id }
    }
    const calendar = args.planned_from !== undefined || args.planned_to !== undefined
    if (calendar && args.cursor) throw new ActionError('invalid_body', 'o calendário (planned_from/planned_to) não pagina: aumente `limit`')
    return withUser(tc.deps.sql, ctx.userId, async (tx) => {
      const conds: SQL[] = [dsql`c.company_id = ${ctx.companyId}::uuid`]
      if (calendar) conds.push(dsql`c.planned_for is not null`)
      if (args.planned_from) conds.push(dsql`c.planned_for >= ${asTimestamp(args.planned_from)}::timestamptz`)
      if (args.planned_to) conds.push(dsql`c.planned_for < ${asTimestamp(args.planned_to)}::timestamptz`)
      if (args.status) conds.push(dsql`c.status = ${args.status}::public.card_status`)
      if (args.platform) conds.push(dsql`c.platform = ${args.platform}::public.platform`)
      if (args.format) conds.push(dsql`c.format = ${args.format}::public.card_format`)
      if (args.publish_status) conds.push(dsql`c.publish_status = ${args.publish_status}::public.card_publish_status`)
      if (after) conds.push(dsql`(c.updated_at, c.id) < (${after.t}::timestamptz, ${after.id}::uuid)`)
      const rows = [
        ...(await tx.execute<CardItemRow & PublishRow>(dsql`
          select c.id, c.title, c.status, c.platform, c.format, c.source_type, c.origin, c.origin_detail, c.parent_card_id,
            (btrim(c.research) <> '') as has_research, c.planned_for, c.updated_at, c.updated_at::text as sort_t,
            ${CARD_RESULT_COLUMNS},
            ${PUBLISH_COLUMNS}
          from public.pipeline_card c
          ${cardResultJoin('c')}
          where ${dsql.join(conds, dsql` and `)}
          order by ${calendar ? dsql`c.planned_for asc, c.id asc` : dsql`c.updated_at desc, c.id desc`}
          limit ${limit + 1}`)),
      ]
      const page = rows.slice(0, limit)
      const last = page.at(-1)
      const next_cursor = rows.length > limit && last ? encodeCursor({ t: last.sort_t, id: last.id }) : null
      const cards = page.map((r) => {
        const { rest, extra } = splitPublish(r)
        return { ...toItem(rest), ...extra }
      })
      const lines = [`${cards.length} cards na pipeline.`, ...cards.map((c) => cardLine(c) + PUBLISH_PT[c.publish.status])]
      if (next_cursor) lines.push('Há mais: passe `next_cursor` em `cursor` para a próxima página.')
      return { summary: lines.join('\n'), data: { cards, next_cursor } }
    })
  },
}

// ---------------------------------------------------------------------------
// get_pipeline_card
// ---------------------------------------------------------------------------

const GetCardInput = z.object({ card_id: z.string().min(1).describe('Id do card (de `list_pipeline`).') })
const GetCardOutput = CardItem.extend(PublishFields).extend({
  content: z.record(z.string(), z.unknown()).describe('Roteiro do card, conforme a rede e o `format`.'),
  research: z.string().describe('Pesquisa do card em markdown; vazio se não houver.'),
  children: z
    .array(z.object({ id: z.string(), title: z.string(), status: CardStatus }))
    .describe('Variações deste card (cards cujo `parent_card_id` é ele), da mais antiga à mais nova.'),
  created_at: z.string(),
  source_post_id: z.string().nullable(),
  source_reddit_post_id: z.string().nullable(),
  source_research_idea_id: z.string().nullable(),
  published_post_id: z.string().nullable(),
  source_post: PostSummary.nullable().describe('Resumo do post que originou o card, se houver.'),
  source_reddit_post: RedditPostSummary.nullable().describe('Resumo do post do Reddit que originou o card, se houver.'),
  source_research_idea: ResearchIdeaSummary.nullable().describe('Ideia da pesquisa do dia que originou o card, com porquê, ângulo e links, se houver.'),
  // E — carrossel desenhado
  render: z
    .object({
      created_at: z.string(),
      slide_count: z.number().int(),
      stale: z.boolean().describe('O texto ou o visual mudou depois de gerar: gere de novo.'),
      warnings: z.array(z.object({ slide: z.number().int(), code: z.string() })),
    })
    .nullable()
    .describe('Imagens geradas por `render_carousel` (carrossel e documento), ou null.'),
  // Editor de carrossel
  editor_url: z.string().nullable().describe('Editor do carrossel no app, para a pessoa acompanhar ao vivo; null em outros formatos.'),
  canvas: z
    .object({ pages: z.number().int(), export: z.enum(['fresh', 'stale', 'none']) })
    .nullable()
    .describe('Carrossel do Canva (app de desktop): páginas e se as imagens são do doc atual (`fresh`); null se não for do Canva.'),
})

export const getPipelineCardTool: ToolDef<typeof GetCardInput, typeof GetCardOutput> = {
  name: 'get_pipeline_card',
  title: 'Ver um card da pipeline',
  description:
    'Use para ler um card inteiro antes de escrever ou revisar o roteiro: o `content` completo e o resumo do post ' +
    '(ou do post do Reddit, ou a ideia da pesquisa do dia, com porquê, ângulo e links) que o originou. Para a análise ' +
    'completa do post de origem use `get_post`.',
  input: GetCardInput,
  output: GetCardOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    if (!isUuid(args.card_id)) throw new ActionError('not_found')
    return withUser(tc.deps.sql, ctx.userId, async (tx) => {
      const [c] = await tx.execute<
        CardItemRow & PublishRow & {
          content: Record<string, unknown>
          research: string
          created_at: Date | string
          source_post_id: string | null
          source_reddit_post_id: string | null
          source_research_idea_id: string | null
          published_post_id: string | null
          carousel_design: unknown
          canvas: unknown
          canvas_export: { hash?: string } | null
        }
      >(dsql`
        select c.id, c.title, c.status, c.platform, c.format, c.source_type, c.origin, c.origin_detail, c.parent_card_id,
          (btrim(c.research) <> '') as has_research, c.updated_at,
          c.updated_at::text as sort_t, c.content, c.research, c.created_at, c.source_post_id, c.source_reddit_post_id,
          c.source_research_idea_id, c.published_post_id, c.planned_for, c.carousel_design, c.canvas, c.canvas_export, ${CARD_RESULT_COLUMNS},
          ${PUBLISH_COLUMNS}
        from public.pipeline_card c
        ${cardResultJoin('c')}
        where c.id = ${args.card_id.toLowerCase()}::uuid and c.company_id = ${ctx.companyId}::uuid`)
      if (!c) throw new ActionError('not_found')

      const children = [
        ...(await tx.execute<{ id: string; title: string; status: z.infer<typeof CardStatus> }>(dsql`
          select c.id, c.title, c.status
          from public.pipeline_card c
          where c.parent_card_id = ${c.id}::uuid and c.company_id = ${ctx.companyId}::uuid
          order by c.created_at, c.id`)),
      ].map(({ id, title, status }) => ({ id, title, status }))

      let source_post: PostSummary | null = null
      if (c.source_post_id) {
        const [row] = await selectPostSummaries(tx, {
          companyId: ctx.companyId,
          where: [dsql`p.id = ${c.source_post_id}::uuid`],
          sort: 'recent',
          limit: 1,
        })
        if (row) {
          const { cursorKey: _k, ...p } = row
          source_post = p
        }
      }
      let source_reddit_post: RedditPostSummary | null = null
      if (c.source_reddit_post_id) {
        const [row] = await tx.execute<RedditRow>(dsql`
          select ${REDDIT_COLUMNS}
          from public.reddit_post rp
          join public.subreddit s on s.id = rp.subreddit_id and s.company_id = rp.company_id
          where rp.id = ${c.source_reddit_post_id}::uuid and rp.company_id = ${ctx.companyId}::uuid`)
        if (row) source_reddit_post = toRedditSummary(row)
      }
      const source_research_idea = c.source_research_idea_id
        ? await loadResearchIdea(tx, ctx.companyId, c.source_research_idea_id)
        : null
      const render = await cardRenderInfo(tx, ctx.companyId, { id: c.id, content: c.content, carouselDesign: c.carousel_design })
      const slideCard = isSlideCard(c)
      const editor_url = slideCard ? cardEditorUrl(webUrlOf(tc.deps), c.id) : null

      const {
        content,
        research,
        created_at,
        source_post_id,
        source_reddit_post_id,
        source_research_idea_id,
        published_post_id,
        carousel_design: _design,
        canvas: canvasDoc,
        canvas_export: canvasExport,
        ...withPublish
      } = c
      const canvas = canvasDoc
        ? {
            pages: Array.isArray((canvasDoc as { pages?: unknown[] }).pages) ? (canvasDoc as { pages: unknown[] }).pages.length : 0,
            export: canvasExportState({ canvas: canvasDoc as Record<string, unknown>, canvasExport: canvasExport as never }),
          }
        : null
      const { rest, extra } = splitPublish(withPublish)
      const item = { ...toItem(rest), ...extra }
      const result = item.result
      const lines = [
        cardLine(item) + PUBLISH_PT[item.publish.status],
        ...(result ? [`Resultado: ${resultText(result)}`] : []),
        ...(result?.maturing && result.posted_at
          ? [`O post tem ${Math.floor((Date.now() - Date.parse(result.posted_at)) / DAY_MS)} dias: o número ainda sobe.`]
          : []),
        ...(item.publish.error ? [`Publicação falhou: ${item.publish.error}`] : []),
        ...(item.publish.published_url ? [`Publicado: ${item.publish.published_url}`] : []),
        `Mídia: ${item.media_count} arquivo(s)`,
        `Conteúdo: ${Object.keys(content).length ? JSON.stringify(content) : 'vazio'}`,
        research.trim() ? `Pesquisa:\n${research}` : 'Sem pesquisa.',
        `Variações: ${children.length}`,
        ...children.map((k) => `- [${STATUS_PT[k.status]}] ${k.title} (id ${k.id})`),
        ...(source_post ? ['Post de origem:', postLine(source_post)] : []),
        ...(source_reddit_post ? ['Post do Reddit de origem:', redditLine(source_reddit_post)] : []),
        ...(source_research_idea ? researchIdeaLines(source_research_idea) : []),
        ...(!source_post && !source_reddit_post && !source_research_idea ? ['Sem post de origem.'] : []),
        ...(render ? renderLines(render) : []),
        ...(canvas
          ? [`Canva (app artify): ${canvas.pages} páginas; imagens ${canvas.export === 'fresh' ? 'atualizadas' : 'por gerar (saem quando a pessoa abre no app)'}.`]
          : editor_url
            ? [`Editor ao vivo: ${editor_url}`]
            : []),
      ]
      return {
        summary: lines.join('\n'),
        data: {
          ...item,
          content,
          research,
          children,
          created_at: toSaoPauloIso(created_at)!,
          source_post_id,
          source_reddit_post_id,
          source_research_idea_id,
          published_post_id,
          source_post,
          source_reddit_post,
          source_research_idea,
          render,
          editor_url,
          canvas,
        },
      }
    })
  },
}

const WARNING_PT: Record<string, string> = {
  title_truncated: 'título cortado, encurte o título',
  body_truncated: 'texto cortado, encurte o texto',
  cta_truncated: 'CTA cortado, encurte o CTA',
  unsupported_chars: 'caracteres que a fonte não desenha foram removidos',
  photo_missing: 'a foto do slide não baixou e o slide saiu sem foto',
}
function renderLines(r: NonNullable<Awaited<ReturnType<typeof cardRenderInfo>>>): string[] {
  return [
    `Imagens: ${r.slide_count} slides gerados${r.stale ? ' (desatualizadas: o texto ou o visual mudou; gere de novo com `render_carousel`)' : ''}.`,
    ...r.warnings.map((w) => `- slide ${w.slide}: ${WARNING_PT[w.code] ?? w.code}`),
  ]
}

// ---------------------------------------------------------------------------
// get_pipeline_results (A — ciclo de aprendizado)
// ---------------------------------------------------------------------------

const ResultGroupSchema = z.object({
  key: z.string(),
  label: z.string(),
  n: z.number().int().describe('Cards medidos no grupo.'),
  median_outlier: z.number().describe('Mediana do multiplicador sobre a mediana da conta.'),
  hits: z.number().int().describe('Cards com 2× ou mais.'),
  hit_rate: z.number(),
  small: z.boolean().describe('Menos de 3 cards: amostra pequena, não é padrão.'),
  best: z.object({ card_id: z.string(), title: z.string(), outlier_score: z.number() }).nullable(),
})

const PipelineResultsInput = z.object({
  platform: platformArg.optional().describe('Só cards desta rede; sem ela, as duas juntas.'),
  period_days: z.number().int().min(7).max(365).optional().describe('Janela pela data do post publicado; padrão 90.'),
})
const PipelineResultsOutput = z.object({
  period_days: z.number().int(),
  platform: platformArg.nullable(),
  totals: z.object({
    published: z.number().int(),
    unlinked: z.number().int().describe('Publicados sem post ligado (`published_post_id`).'),
    maturing: z.number().int().describe('Post com menos de 14 dias: fica fora das medianas.'),
    unmeasured: z.number().int().describe('Post sem multiplicador (conta com menos de 5 posts anteriores).'),
    measured: z.number().int().describe('A base das medianas.'),
  }),
  by_source: z.array(ResultGroupSchema),
  by_archetype: z.array(ResultGroupSchema),
  by_format: z.array(ResultGroupSchema),
  by_lineage: z.array(ResultGroupSchema),
})

const groupLine = (g: ResultGroup) =>
  `- ${g.label}: ${g.n} ${g.n === 1 ? 'post' : 'posts'}, mediana ${multiplier(g.median_outlier)}, ${g.hits} de ${g.n} ≥2×${g.small ? ' (amostra pequena)' : ''}`

export const getPipelineResultsTool: ToolDef<typeof PipelineResultsInput, typeof PipelineResultsOutput> = {
  name: 'get_pipeline_results',
  title: 'Resultados da pipeline',
  description:
    'Use para saber de onde vêm os acertos da pessoa: dos cards publicados com post ligado, quanto rendeu cada fonte ' +
    '(pesquisa do dia, posts próprios, inspiração, livre), cada arquétipo da pesquisa, cada formato e as variações contra ' +
    'os originais — posts, mediana do outlier e taxa de acerto (≥2×). Posts com menos de 14 dias ficam de fora das ' +
    'medianas. Só conta card com `published_post_id`: card publicado sem post ligado aparece em `unlinked`.',
  input: PipelineResultsInput,
  output: PipelineResultsOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const r = await getPipelineResults(tc.deps, ctx, {
      ...(args.platform ? { platform: args.platform } : {}),
      ...(args.period_days !== undefined ? { periodDays: args.period_days } : {}),
    })
    const t = r.totals
    const lines = [
      `${t.published} cards publicados em ${r.period_days} dias (${t.measured} medidos, ${t.maturing} medindo, ${t.unlinked} sem post ligado — ligue com \`update_pipeline_card\` e \`published_post_id\`).`,
    ]
    if (!r.platform) lines.push('Instagram e LinkedIn juntos: o multiplicador é relativo a cada conta.')
    if (t.measured === 0) {
      lines.push('Ainda não há card publicado medido; ligue os posts aos cards e volte depois de 14 dias.')
    } else {
      const sections: [string, ResultGroup[]][] = [
        ['Por fonte:', r.by_source],
        ['Por arquétipo:', r.by_archetype],
        ['Por formato:', r.by_format],
        ['Original × variação:', r.by_lineage],
      ]
      for (const [title, groups] of sections) if (groups.length) lines.push(title, ...groups.map(groupLine))
    }
    return { summary: lines.join('\n'), data: r }
  },
}

// ---------------------------------------------------------------------------
// Ações: create_pipeline_card(s), update_pipeline_card, delete_pipeline_card
// ---------------------------------------------------------------------------

const CONTENT_SHAPES =
  'Instagram. Reel: `{ spoken_hook, on_screen_hook, beats: string[], cta, recording_notes, caption }`; ' +
  'carrossel: `{ slides: [{ title, body }], cta, caption }` (`caption` é a legenda do post, pronta para colar). LinkedIn. Texto: `{ hook, body, cta, hashtags: string[] }`; ' +
  'imagem: o mesmo do texto mais `image_brief`; documento (carrossel de PDF, até 20 slides): ' +
  '`{ slides: [{ title, body }], cta, caption }`; vídeo: o mesmo do reel. ' +
  'Chaves de outro formato são recusadas (`invalid_content`).'

const contentArg = z.record(z.string(), z.unknown()).describe(`Roteiro do card. ${CONTENT_SHAPES}`)

// Criar/editar/adaptar não leem o resultado: a saída fica a de antes.
const CardOutput = CardItem.omit({ result: true }).extend({
  content: z.record(z.string(), z.unknown()),
  research: z.string(),
  created_at: z.string(),
  source_post_id: z.string().nullable(),
  source_reddit_post_id: z.string().nullable(),
  source_research_idea_id: z.string().nullable(),
  published_post_id: z.string().nullable(),
})
type CardOutput = z.infer<typeof CardOutput>

const toCard = (r: PipelineCardRow): CardOutput => ({
  id: r.id,
  title: r.title,
  status: r.status,
  platform: r.platform,
  format: r.format,
  source_type: r.sourceType,
  origin: r.origin,
  origin_detail: r.originDetail,
  parent_card_id: r.parentCardId,
  has_research: r.research.trim() !== '',
  planned_for: toSaoPauloIso(r.plannedFor),
  updated_at: toSaoPauloIso(r.updatedAt)!,
  content: (r.content ?? {}) as Record<string, unknown>,
  research: r.research,
  created_at: toSaoPauloIso(r.createdAt)!,
  source_post_id: r.sourcePostId,
  source_reddit_post_id: r.sourceRedditPostId,
  source_research_idea_id: r.sourceResearchIdeaId,
  published_post_id: r.publishedPostId,
})

const NewCardInput = z.object({
  title: z.string().min(1).describe('Título curto da ideia.'),
  platform: CardPlatform.describe('Rede do conteúdo: `instagram` ou `linkedin`. Obrigatório.'),
  format: CardFormat.describe(
    'Formato, que tem de existir na rede: Instagram `reel` ou `carousel`; LinkedIn `text`, `image`, `document` ou `video`. Outro → `invalid_format`.',
  ),
  status: CardStatus.optional().describe('Coluna inicial (padrão `idea`).'),
  source_post_id: z
    .string()
    .min(1)
    .optional()
    .describe('Post (Instagram ou LinkedIn) que inspirou o card; a fonte (`own`, `rival` ou `reference`, os dois últimos perfis de inspiração) é deduzida dele.'),
  source_research_idea_id: z
    .string()
    .min(1)
    .optional()
    .describe('Ideia da pesquisa do dia (o `id` que `get_daily_research` devolve) que originou o card; a fonte do card vira `research`. Não use junto com `source_post_id`.'),
  content: contentArg.optional(),
  research: z
    .string()
    .optional()
    .describe('Pesquisa em markdown: fatos com fonte, o que todo mundo diz, o que ninguém destaca, dá para mostrar.'),
  parent_card_id: z.string().min(1).optional().describe('Card do qual esta variação saiu.'),
  planned_for: z
    .string()
    .optional()
    .describe('Quando publicar (ISO 8601 com fuso, ex. `2026-10-27T18:00:00-03:00`); põe o card no calendário.'),
})
type NewCardInput = z.infer<typeof NewCardInput>

const toNewCard = (c: NewCardInput) => ({
  title: c.title,
  platform: c.platform,
  format: c.format,
  ...(c.status !== undefined ? { status: c.status } : {}),
  ...(c.source_post_id !== undefined ? { sourcePostId: c.source_post_id } : {}),
  ...(c.source_research_idea_id !== undefined ? { sourceResearchIdeaId: c.source_research_idea_id } : {}),
  ...(c.content !== undefined ? { content: c.content } : {}),
  ...(c.research !== undefined ? { research: c.research } : {}),
  ...(c.parent_card_id !== undefined ? { parentCardId: c.parent_card_id } : {}),
  ...(c.planned_for !== undefined ? { plannedFor: c.planned_for } : {}),
})

export const createPipelineCardTool: ToolDef<typeof NewCardInput, typeof CardOutput> = {
  name: 'create_pipeline_card',
  title: 'Criar card na pipeline',
  description:
    'Use para guardar uma ideia ou roteiro aprovado pelo usuário na pipeline (entra no topo da coluna). Passe ' +
    '`platform` (a rede do conteúdo, sempre obrigatório) e um `format` dessa rede. Ligue ao ' +
    'post (`source_post_id`) ou à ideia da pesquisa do dia (`source_research_idea_id`) que inspirou; sem nenhum, a fonte é ' +
    `livre. Guarde a pesquisa em \`research\` (markdown) e, se o card é uma variação de outro, passe o card de origem em \`parent_card_id\`. ${CONTENT_SHAPES} Para várias ideias de uma vez use \`create_pipeline_cards\`.`,
  input: NewCardInput,
  output: CardOutput,
  annotations: {},
  async handler(ctx, args, tc) {
    const row = await createPipelineCard(tc.deps, ctx, toNewCard(args))
    const c = toCard(row)
    return { summary: `Card criado: ${cardLine(c).slice(2)}`, data: c }
  },
}

const NewCardsInput = z.object({
  cards: z
    .array(NewCardInput)
    .min(1)
    .max(MAX_BATCH)
    .describe(`De 1 a ${MAX_BATCH} cards, cada um no formato de \`create_pipeline_card\`.`),
})
const NewCardsOutput = z.object({ cards: z.array(CardOutput) })

export const createPipelineCardsTool: ToolDef<typeof NewCardsInput, typeof NewCardsOutput> = {
  name: 'create_pipeline_cards',
  title: 'Criar vários cards na pipeline',
  description:
    `Use para guardar de 1 a ${MAX_BATCH} ideias aprovadas pelo usuário de uma vez (mesmos campos de ` +
    '`create_pipeline_card`); entram no topo da coluna na ordem da lista. Tudo ou nada: se um card for inválido, nenhum é criado e o erro diz o índice ' +
    '(`cards.<n>`) a corrigir; corrija e mande a lista inteira de novo.',
  input: NewCardsInput,
  output: NewCardsOutput,
  annotations: {},
  async handler(ctx, args, tc) {
    const rows = await createPipelineCards(tc.deps, ctx, args.cards.map(toNewCard))
    const cards = rows.map(toCard)
    return { summary: [`${cards.length} cards criados.`, ...cards.map(cardLine)].join('\n'), data: { cards } }
  },
}

const UpdateCardInput = z.object({
  card_id: z.string().min(1).describe('Id do card (de `list_pipeline`).'),
  title: z.string().min(1).optional(),
  status: CardStatus.optional().describe('Nova coluna: `idea`, `script`, `ready` ou `published`.'),
  content: contentArg
    .optional()
    .describe(`Merge raso: só as chaves enviadas são substituídas, as demais ficam. ${CONTENT_SHAPES}`),
  published_post_id: z
    .string()
    .min(1)
    .nullable()
    .optional()
    .describe('Post da conta própria em que o card virou conteúdo; move o card para `published`. `null` desliga.'),
  append_research: z
    .string()
    .optional()
    .describe('Acrescenta ao fim da pesquisa, separado por `---`; nunca reescreve.'),
  planned_for: z
    .string()
    .nullable()
    .optional()
    .describe('Quando publicar (ISO 8601 com fuso); `null` tira o card do calendário.'),
})

export const updatePipelineCardTool: ToolDef<typeof UpdateCardInput, typeof CardOutput> = {
  name: 'update_pipeline_card',
  title: 'Editar card da pipeline',
  description:
    'Use para escrever ou revisar o roteiro de um card, mudar o título ou movê-lo de coluna, depois que o usuário ' +
    'aprovar. O `content` faz merge raso (mande só as chaves que mudam). Quando o conteúdo for publicado, passe ' +
    '`published_post_id` com o post da conta própria: o card passa a mostrar o resultado (`result`) e entra no `get_pipeline_results`. Para somar à pesquisa do card use `append_research` (acrescenta ao fim, ' +
    'separado por `---`; a pesquisa nunca é reescrita por aqui).',
  input: UpdateCardInput,
  output: CardOutput,
  annotations: {},
  async handler(ctx, args, tc) {
    const row = await updatePipelineCard(tc.deps, ctx, args.card_id, {
      ...(args.title !== undefined ? { title: args.title } : {}),
      ...(args.status !== undefined ? { status: args.status } : {}),
      ...(args.content !== undefined ? { content: args.content } : {}),
      ...(args.published_post_id !== undefined ? { publishedPostId: args.published_post_id } : {}),
      ...(args.append_research !== undefined ? { appendResearch: args.append_research } : {}),
      ...(args.planned_for !== undefined ? { plannedFor: args.planned_for } : {}),
    })
    const c = toCard(row)
    return { summary: `Card atualizado: ${cardLine(c).slice(2)}`, data: c }
  },
}

const AdaptInput = z.object({
  card_id: z.string().min(1).describe('Id do card de origem (de `list_pipeline`).'),
  platform: CardPlatform.describe('Rede do novo card; tem de ser diferente da do card de origem.'),
  format: CardFormat.describe('Formato do novo card, dentro da rede escolhida.'),
})

export const adaptPipelineCardTool: ToolDef<typeof AdaptInput, typeof CardOutput> = {
  name: 'adapt_pipeline_card',
  title: 'Adaptar card para outra rede',
  description:
    'Use quando o usuário quiser levar uma ideia de uma rede para a outra (ex.: do Instagram para o LinkedIn): ' +
    'cria na coluna de ideias um card irmão com o mesmo título e conteúdo vazio no formato pedido. Depois ' +
    'escreva o conteúdo com `update_pipeline_card`. Mesma rede ou formato fora da rede → `invalid_format`.',
  input: AdaptInput,
  output: CardOutput,
  annotations: {},
  async handler(ctx, args, tc) {
    const row = await adaptPipelineCard(tc.deps, ctx, { cardId: args.card_id, platform: args.platform, format: args.format })
    const c = toCard(row)
    return { summary: `Card adaptado: ${cardLine(c).slice(2)}`, data: c }
  },
}

const DeleteCardInput = z.object({ card_id: z.string().min(1).describe('Id do card (de `list_pipeline`).') })
const DeleteCardOutput = z.object({ card_id: z.string(), deleted: z.literal(true) })

export const deletePipelineCardTool: ToolDef<typeof DeleteCardInput, typeof DeleteCardOutput> = {
  name: 'delete_pipeline_card',
  title: 'Apagar card da pipeline',
  description: `Use quando o usuário quiser descartar um card da pipeline. ${CONFIRM_FIRST}`,
  input: DeleteCardInput,
  output: DeleteCardOutput,
  annotations: { destructiveHint: true },
  async handler(ctx, args, tc) {
    await deletePipelineCard(tc.deps, ctx, args.card_id)
    return { summary: `Card ${args.card_id} apagado.`, data: { card_id: args.card_id, deleted: true as const } }
  },
}

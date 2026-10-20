import { sql as dsql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { withUser } from '@repo/db'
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
import { PostSummary, postLine, selectPostSummaries } from './posts.js'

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

const CardStatus = z.enum(['idea', 'script', 'ready', 'published'])
const CardFormat = z.enum(['reel', 'carousel', 'text', 'image', 'document', 'video'])
const CardPlatform = platformArg
const CardSource = z.enum(['own', 'rival', 'reference', 'reddit', 'free', 'research'])
const Origin = z.enum(['web', 'mcp', 'automation', 'api'])
const STATUS_PT = { idea: 'ideia', script: 'roteiro', ready: 'pronto', published: 'publicado' } as const

const CardItem = z.object({
  id: z.string(),
  title: z.string(),
  status: CardStatus,
  platform: CardPlatform,
  format: CardFormat,
  source_type: CardSource,
  origin: Origin,
  origin_detail: z.string().nullable(),
  updated_at: z.string(),
})
type CardItemRow = {
  id: string
  title: string
  status: z.infer<typeof CardStatus>
  platform: z.infer<typeof CardPlatform>
  format: z.infer<typeof CardFormat>
  source_type: z.infer<typeof CardSource>
  origin: z.infer<typeof Origin>
  origin_detail: string | null
  updated_at: Date | string
  sort_t: string
}
const toItem = ({ sort_t: _s, updated_at, ...r }: CardItemRow) => ({ ...r, updated_at: toSaoPauloIso(updated_at)! })

const cardLine = (c: z.infer<typeof CardItem>) =>
  `- [${STATUS_PT[c.status]}] ${c.title} (${c.platform}/${c.format}, fonte ${c.source_type}, id ${c.id})`

// ---------------------------------------------------------------------------
// list_pipeline
// ---------------------------------------------------------------------------

const ListPipelineInput = z.object({
  status: CardStatus.optional().describe('Só cards neste status: `idea`, `script`, `ready` ou `published`.'),
  platform: CardPlatform.optional().describe('Só cards desta rede: `instagram` ou `linkedin`.'),
  format: CardFormat.optional().describe('Só cards deste formato: `reel`, `carousel`, `text`, `image`, `document` ou `video`.'),
  limit: limitArg,
  cursor: cursorArg,
})
const ListPipelineOutput = z.object({
  cards: z.array(CardItem),
  next_cursor: z.string().nullable().describe('Passe em `cursor` para a próxima página; nulo quando acabou.'),
})

export const listPipelineTool: ToolDef<typeof ListPipelineInput, typeof ListPipelineOutput> = {
  name: 'list_pipeline',
  title: 'Listar a pipeline',
  description:
    'Use para ver os cards da pipeline de conteúdo (ideia → roteiro → pronto → publicado): título, status, rede, formato, ' +
    'fonte e origem, do atualizado mais recentemente ao mais antigo. Não traz o `content`; para ele use ' +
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
    return withUser(tc.deps.sql, ctx.userId, async (tx) => {
      const conds: SQL[] = [dsql`c.company_id = ${ctx.companyId}::uuid`]
      if (args.status) conds.push(dsql`c.status = ${args.status}::public.card_status`)
      if (args.platform) conds.push(dsql`c.platform = ${args.platform}::public.platform`)
      if (args.format) conds.push(dsql`c.format = ${args.format}::public.card_format`)
      if (after) conds.push(dsql`(c.updated_at, c.id) < (${after.t}::timestamptz, ${after.id}::uuid)`)
      const rows = [
        ...(await tx.execute<CardItemRow>(dsql`
          select c.id, c.title, c.status, c.platform, c.format, c.source_type, c.origin, c.origin_detail, c.updated_at,
            c.updated_at::text as sort_t
          from public.pipeline_card c
          where ${dsql.join(conds, dsql` and `)}
          order by c.updated_at desc, c.id desc
          limit ${limit + 1}`)),
      ]
      const page = rows.slice(0, limit)
      const last = page.at(-1)
      const next_cursor = rows.length > limit && last ? encodeCursor({ t: last.sort_t, id: last.id }) : null
      const cards = page.map(toItem)
      const lines = [`${cards.length} cards na pipeline.`, ...cards.map(cardLine)]
      if (next_cursor) lines.push('Há mais: passe `next_cursor` em `cursor` para a próxima página.')
      return { summary: lines.join('\n'), data: { cards, next_cursor } }
    })
  },
}

// ---------------------------------------------------------------------------
// get_pipeline_card
// ---------------------------------------------------------------------------

const GetCardInput = z.object({ card_id: z.string().min(1).describe('Id do card (de `list_pipeline`).') })
const GetCardOutput = CardItem.extend({
  content: z.record(z.string(), z.unknown()).describe('Roteiro do card, conforme a rede e o `format`.'),
  created_at: z.string(),
  source_post_id: z.string().nullable(),
  source_reddit_post_id: z.string().nullable(),
  published_post_id: z.string().nullable(),
  source_post: PostSummary.nullable().describe('Resumo do post que originou o card, se houver.'),
  source_reddit_post: RedditPostSummary.nullable().describe('Resumo do post do Reddit que originou o card, se houver.'),
})

export const getPipelineCardTool: ToolDef<typeof GetCardInput, typeof GetCardOutput> = {
  name: 'get_pipeline_card',
  title: 'Ver um card da pipeline',
  description:
    'Use para ler um card inteiro antes de escrever ou revisar o roteiro: o `content` completo e o resumo do post ' +
    '(ou do post do Reddit) que o originou. Para a análise completa do post de origem use `get_post`.',
  input: GetCardInput,
  output: GetCardOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    if (!isUuid(args.card_id)) throw new ActionError('not_found')
    return withUser(tc.deps.sql, ctx.userId, async (tx) => {
      const [c] = await tx.execute<
        CardItemRow & {
          content: Record<string, unknown>
          created_at: Date | string
          source_post_id: string | null
          source_reddit_post_id: string | null
          published_post_id: string | null
        }
      >(dsql`
        select c.id, c.title, c.status, c.platform, c.format, c.source_type, c.origin, c.origin_detail, c.updated_at,
          c.updated_at::text as sort_t, c.content, c.created_at, c.source_post_id, c.source_reddit_post_id,
          c.published_post_id
        from public.pipeline_card c
        where c.id = ${args.card_id.toLowerCase()}::uuid and c.company_id = ${ctx.companyId}::uuid`)
      if (!c) throw new ActionError('not_found')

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

      const { content, created_at, source_post_id, source_reddit_post_id, published_post_id, ...rest } = c
      const item = toItem(rest)
      const lines = [
        cardLine(item),
        `Conteúdo: ${Object.keys(content).length ? JSON.stringify(content) : 'vazio'}`,
        ...(source_post ? ['Post de origem:', postLine(source_post)] : []),
        ...(source_reddit_post ? ['Post do Reddit de origem:', redditLine(source_reddit_post)] : []),
        ...(!source_post && !source_reddit_post ? ['Sem post de origem.'] : []),
      ]
      return {
        summary: lines.join('\n'),
        data: {
          ...item,
          content,
          created_at: toSaoPauloIso(created_at)!,
          source_post_id,
          source_reddit_post_id,
          published_post_id,
          source_post,
          source_reddit_post,
        },
      }
    })
  },
}

// ---------------------------------------------------------------------------
// Ações: create_pipeline_card(s), update_pipeline_card, delete_pipeline_card
// ---------------------------------------------------------------------------

const CONTENT_SHAPES =
  'Instagram. Reel: `{ spoken_hook, on_screen_hook, beats: string[], cta, recording_notes }`; ' +
  'carrossel: `{ slides: [{ title, body }], cta }`. LinkedIn. Texto: `{ hook, body, cta, hashtags: string[] }`; ' +
  'imagem: o mesmo do texto mais `image_brief`; documento (carrossel de PDF, até 20 slides): ' +
  '`{ slides: [{ title, body }], cta, caption }`; vídeo: o mesmo do reel. ' +
  'Chaves de outro formato são recusadas (`invalid_content`).'

const contentArg = z.record(z.string(), z.unknown()).describe(`Roteiro do card. ${CONTENT_SHAPES}`)

const CardOutput = CardItem.extend({
  content: z.record(z.string(), z.unknown()),
  created_at: z.string(),
  source_post_id: z.string().nullable(),
  source_reddit_post_id: z.string().nullable(),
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
  updated_at: toSaoPauloIso(r.updatedAt)!,
  content: (r.content ?? {}) as Record<string, unknown>,
  created_at: toSaoPauloIso(r.createdAt)!,
  source_post_id: r.sourcePostId,
  source_reddit_post_id: r.sourceRedditPostId,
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
  source_reddit_post_id: z
    .string()
    .min(1)
    .optional()
    .describe('Post do Reddit que inspirou o card (não use junto com `source_post_id`).'),
  content: contentArg.optional(),
})
type NewCardInput = z.infer<typeof NewCardInput>

const toNewCard = (c: NewCardInput) => ({
  title: c.title,
  platform: c.platform,
  format: c.format,
  ...(c.status !== undefined ? { status: c.status } : {}),
  ...(c.source_post_id !== undefined ? { sourcePostId: c.source_post_id } : {}),
  ...(c.source_reddit_post_id !== undefined ? { sourceRedditPostId: c.source_reddit_post_id } : {}),
  ...(c.content !== undefined ? { content: c.content } : {}),
})

export const createPipelineCardTool: ToolDef<typeof NewCardInput, typeof CardOutput> = {
  name: 'create_pipeline_card',
  title: 'Criar card na pipeline',
  description:
    'Use para guardar uma ideia ou roteiro aprovado pelo usuário na pipeline (entra no topo da coluna). Passe ' +
    '`platform` (a rede do conteúdo, sempre obrigatório) e um `format` dessa rede. Ligue ao ' +
    'post (`source_post_id`) ou ao post do Reddit (`source_reddit_post_id`) que inspirou; sem nenhum, a fonte é ' +
    `livre. ${CONTENT_SHAPES} Para várias ideias de uma vez use \`create_pipeline_cards\`.`,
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
})

export const updatePipelineCardTool: ToolDef<typeof UpdateCardInput, typeof CardOutput> = {
  name: 'update_pipeline_card',
  title: 'Editar card da pipeline',
  description:
    'Use para escrever ou revisar o roteiro de um card, mudar o título ou movê-lo de coluna, depois que o usuário ' +
    'aprovar. O `content` faz merge raso (mande só as chaves que mudam). Quando o conteúdo for publicado, passe ' +
    '`published_post_id` com o post da conta própria.',
  input: UpdateCardInput,
  output: CardOutput,
  annotations: { idempotentHint: true },
  async handler(ctx, args, tc) {
    const row = await updatePipelineCard(tc.deps, ctx, args.card_id, {
      ...(args.title !== undefined ? { title: args.title } : {}),
      ...(args.status !== undefined ? { status: args.status } : {}),
      ...(args.content !== undefined ? { content: args.content } : {}),
      ...(args.published_post_id !== undefined ? { publishedPostId: args.published_post_id } : {}),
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

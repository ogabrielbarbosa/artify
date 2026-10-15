import { sql as dsql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { withUser } from '@repo/db'
import { ActionError, isUuid } from '../../actions/deps.js'
import type { ToolDef } from '../define.js'
import { CURSOR_TIME, cursorArg, decodeCursor, encodeCursor, limitArg, toSaoPauloIso } from '../format.js'
import { PostSummary, postLine, selectPostSummaries } from './posts.js'
import { REDDIT_COLUMNS, RedditPostSummary, redditLine, toRedditSummary, type RedditRow } from './reddit.js'

const CardStatus = z.enum(['idea', 'script', 'ready', 'published'])
const CardFormat = z.enum(['reel', 'carousel'])
const CardSource = z.enum(['own', 'rival', 'reference', 'reddit', 'free'])
const Origin = z.enum(['web', 'mcp', 'automation', 'api'])
const STATUS_PT = { idea: 'ideia', script: 'roteiro', ready: 'pronto', published: 'publicado' } as const

const CardItem = z.object({
  id: z.string(),
  title: z.string(),
  status: CardStatus,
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
  format: z.infer<typeof CardFormat>
  source_type: z.infer<typeof CardSource>
  origin: z.infer<typeof Origin>
  origin_detail: string | null
  updated_at: Date | string
  sort_t: string
}
const toItem = ({ sort_t: _s, updated_at, ...r }: CardItemRow) => ({ ...r, updated_at: toSaoPauloIso(updated_at)! })

const cardLine = (c: z.infer<typeof CardItem>) =>
  `- [${STATUS_PT[c.status]}] ${c.title} (${c.format}, fonte ${c.source_type}, id ${c.id})`

// ---------------------------------------------------------------------------
// list_pipeline
// ---------------------------------------------------------------------------

const ListPipelineInput = z.object({
  status: CardStatus.optional().describe('Só cards neste status: `idea`, `script`, `ready` ou `published`.'),
  format: CardFormat.optional().describe('Só cards deste formato: `reel` ou `carousel`.'),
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
    'Use para ver os cards da pipeline de conteúdo (ideia → roteiro → pronto → publicado): título, status, formato, ' +
    'fonte e origem, do atualizado mais recentemente ao mais antigo. Não traz o `content`; para ele use ' +
    '`get_pipeline_card`. Pagina com `cursor`.',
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
      if (args.format) conds.push(dsql`c.format = ${args.format}::public.card_format`)
      if (after) conds.push(dsql`(c.updated_at, c.id) < (${after.t}::timestamptz, ${after.id}::uuid)`)
      const rows = [
        ...(await tx.execute<CardItemRow>(dsql`
          select c.id, c.title, c.status, c.format, c.source_type, c.origin, c.origin_detail, c.updated_at,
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
  content: z.record(z.string(), z.unknown()).describe('Roteiro do card: reel ou carrossel, conforme o `format`.'),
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
        select c.id, c.title, c.status, c.format, c.source_type, c.origin, c.origin_detail, c.updated_at,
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

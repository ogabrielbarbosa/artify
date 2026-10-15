import { sql as dsql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { withUser } from '@repo/db'
import { ActionError, isUuid } from '../../actions/deps.js'
import { addSubreddit, removeSubreddit, syncRedditNow } from '../../actions/reddit.js'
import type { ToolDef } from '../define.js'
import {
  CONFIRM_FIRST,
  CURSOR_TIME,
  cursorArg,
  decodeCursor,
  encodeCursor,
  fmtNumber,
  jobQueuedLine,
  limitArg,
  metricFields,
  metricWithReason,
  toSaoPauloIso,
} from '../format.js'
import { resolveSubredditRef } from '../refs.js'
import { asTimestamp, dateArg } from './posts.js'

export const SNIPPET_CHARS = 300

export const RedditPostSummary = z.object({
  id: z.string(),
  subreddit: z.string(),
  title: z.string(),
  ...metricFields(['score', 'num_comments'] as const),
  posted_at: z.string().nullable(),
  url: z.string().nullable(),
  snippet: z.string().nullable().describe(`Início do texto do post, até ${SNIPPET_CHARS} caracteres.`),
})
export type RedditPostSummary = z.infer<typeof RedditPostSummary>

export type RedditRow = {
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
export const REDDIT_COLUMNS = dsql`
  rp.id, s.name as subreddit, rp.title, rp.score, rp.num_comments, rp.posted_at, rp.url,
  nullif(left(rp.body, ${SNIPPET_CHARS}), '') as snippet`

export function toRedditSummary(r: RedditRow): RedditPostSummary {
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

export const redditLine = (p: RedditPostSummary) =>
  `- r/${p.subreddit}: ${p.title} (${fmtNumber(p.score)} pontos, ${fmtNumber(p.num_comments)} comentários, id ${p.id})`

const ListRedditInput = z.object({
  subreddit: z.string().min(1).optional().describe('Subreddit: id ou nome (com ou sem `r/`).'),
  since: dateArg('Posts publicados a partir de').describe(
    'Posts publicados a partir de (ISO 8601: `2026-10-01` ou `2026-10-01T09:00:00-03:00`). Padrão: últimas 24 horas.',
  ),
  min_score: z.number().int().optional().describe('Só posts com pelo menos esta pontuação.'),
  limit: limitArg,
  cursor: cursorArg,
})
const ListRedditOutput = z.object({
  posts: z.array(RedditPostSummary),
  next_cursor: z.string().nullable().describe('Passe em `cursor` para a próxima página; nulo quando acabou.'),
})

export const listRedditPostsTool: ToolDef<typeof ListRedditInput, typeof ListRedditOutput> = {
  name: 'list_reddit_posts',
  title: 'Listar posts do Reddit',
  description:
    'Use para ver o que está em alta nos subreddits acompanhados (fonte de ideias de pauta): título, subreddit, ' +
    'pontuação, comentários, data, link e um trecho do texto. Por padrão só as últimas 24 horas; ordena do mais ' +
    'recente para o mais antigo. Pagina com `cursor`.',
  input: ListRedditInput,
  output: ListRedditOutput,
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
      const conds: SQL[] = [dsql`rp.company_id = ${ctx.companyId}::uuid`]
      conds.push(
        args.since
          ? dsql`rp.posted_at >= ${asTimestamp(args.since)}::timestamptz`
          : dsql`rp.posted_at >= now() - interval '24 hours'`,
      )
      let sub: string | null = null
      if (args.subreddit) {
        const s = await resolveSubredditRef(tx, ctx, args.subreddit)
        sub = s.name
        conds.push(dsql`rp.subreddit_id = ${s.id}::uuid`)
      }
      if (args.min_score !== undefined) conds.push(dsql`rp.score >= ${args.min_score}`)
      if (after) conds.push(dsql`(rp.posted_at, rp.id) < (${after.t}::timestamptz, ${after.id}::uuid)`)

      const rows = await tx.execute<RedditRow & { sort_t: string }>(dsql`
        select ${REDDIT_COLUMNS}, rp.posted_at::text as sort_t
        from public.reddit_post rp
        join public.subreddit s on s.id = rp.subreddit_id and s.company_id = rp.company_id
        where ${dsql.join(conds, dsql` and `)}
        order by rp.posted_at desc, rp.id desc
        limit ${limit + 1}`)
      const all = [...rows] as (RedditRow & { sort_t: string })[]
      const page = all.slice(0, limit)
      const last = page.at(-1)
      const next_cursor =
        all.length > limit && last ? encodeCursor({ t: last.sort_t, id: last.id }) : null
      const posts = page.map(({ sort_t: _s, ...r }) => toRedditSummary(r))

      const lines = [
        `${posts.length} posts do Reddit${sub ? ` em r/${sub}` : ''}.`,
        ...posts.map(redditLine),
      ]
      if (next_cursor) lines.push('Há mais: passe `next_cursor` em `cursor` para a próxima página.')
      return { summary: lines.join('\n'), data: { posts, next_cursor } }
    })
  },
}

// ---------------------------------------------------------------------------
// Ações: add_subreddit, remove_subreddit, sync_reddit
// ---------------------------------------------------------------------------

const SubredditItem = z.object({
  id: z.string(),
  name: z.string(),
  is_active: z.boolean(),
  origin: z.enum(['web', 'mcp', 'automation', 'api']),
  origin_detail: z.string().nullable(),
})

const AddSubredditInput = z.object({
  name: z.string().min(1).describe('Nome do subreddit (com ou sem `r/`) ou o link dele.'),
})
const AddSubredditOutput = z.object({ subreddit: SubredditItem })

export const addSubredditTool: ToolDef<typeof AddSubredditInput, typeof AddSubredditOutput> = {
  name: 'add_subreddit',
  title: 'Seguir subreddit',
  description:
    'Use quando o usuário quiser acompanhar um subreddit como fonte de pautas. Os posts em alta entram na ' +
    'próxima coleta diária; para coletar já, chame `sync_reddit` depois.',
  input: AddSubredditInput,
  output: AddSubredditOutput,
  annotations: {},
  async handler(ctx, args, tc) {
    const row = await addSubreddit(tc.deps, ctx, args.name)
    return {
      summary: `Seguindo r/${row.name} (id ${row.id}). Os posts entram na próxima coleta; para já, use \`sync_reddit\`.`,
      data: {
        subreddit: {
          id: row.id,
          name: row.name,
          is_active: row.isActive,
          origin: row.origin,
          origin_detail: row.originDetail,
        },
      },
    }
  },
}

const RemoveSubredditInput = z.object({
  subreddit: z.string().min(1).describe('Subreddit: id ou nome (com ou sem `r/`).'),
})
const RemoveSubredditOutput = z.object({ subreddit_id: z.string(), name: z.string(), deleted: z.literal(true) })

export const removeSubredditTool: ToolDef<typeof RemoveSubredditInput, typeof RemoveSubredditOutput> = {
  name: 'remove_subreddit',
  title: 'Deixar de seguir subreddit',
  description:
    'Use quando o usuário não quiser mais um subreddit como fonte. Apaga o subreddit e os posts dele já ' +
    `coletados. ${CONFIRM_FIRST}`,
  input: RemoveSubredditInput,
  output: RemoveSubredditOutput,
  annotations: { destructiveHint: true },
  async handler(ctx, args, tc) {
    const sub = await withUser(tc.deps.sql, ctx.userId, (tx) => resolveSubredditRef(tx, ctx, args.subreddit))
    await removeSubreddit(tc.deps, ctx, sub.id)
    return {
      summary: `Deixou de seguir r/${sub.name}; os posts coletados dele foram apagados.`,
      data: { subreddit_id: sub.id, name: sub.name, deleted: true as const },
    }
  },
}

const SyncRedditInput = z.object({})
const SyncRedditOutput = z.object({ job_id: z.string() })

export const syncRedditTool: ToolDef<typeof SyncRedditInput, typeof SyncRedditOutput> = {
  name: 'sync_reddit',
  title: 'Coletar o Reddit agora',
  description:
    'Use para buscar agora os posts em alta dos subreddits ativos (sem esperar a coleta diária), por exemplo ' +
    'logo depois de `add_subreddit`. Depois leia com `list_reddit_posts`.',
  input: SyncRedditInput,
  output: SyncRedditOutput,
  annotations: {},
  collects: true,
  async handler(ctx, _args, tc) {
    const { jobId } = await syncRedditNow(tc.deps, ctx)
    return { summary: `Coleta do Reddit iniciada. ${jobQueuedLine(jobId)}`, data: { job_id: jobId } }
  },
}

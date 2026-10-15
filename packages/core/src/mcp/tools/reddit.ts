import { sql as dsql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { withUser } from '@repo/db'
import { ActionError, isUuid } from '../../actions/deps.js'
import type { ToolDef } from '../define.js'
import {
  CURSOR_TIME,
  cursorArg,
  decodeCursor,
  encodeCursor,
  fmtNumber,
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

import type { Sql } from '@repo/db'
import type { IgComment, IgMedia } from '@repo/integrations'
import { authorHash } from './filter.js'

/** Texto guardado do comentário. */
export const COMMENT_TEXT_MAX = 1000

/**
 * Grava (conexão privilegiada) os comentários já filtrados de uma mídia. Sem
 * username nem id do autor: só o hash. Já existente → atualiza as curtidas.
 * Devolve quantos foram gravados ou atualizados.
 */
export async function saveComments(
  sql: Sql,
  a: { companyId: string; accountId: string; media: IgMedia; postId: string | null; comments: IgComment[] },
): Promise<number> {
  if (a.comments.length === 0) return 0
  const rows = a.comments.map((c) => ({
    company_id: a.companyId,
    account_id: a.accountId,
    platform: 'instagram',
    external_id: c.id,
    parent_external_id: c.parentId,
    media_id: a.media.id,
    post_id: a.postId,
    text: [...c.text].slice(0, COMMENT_TEXT_MAX).join(''),
    like_count: c.likeCount,
    author_hash: authorHash(a.companyId, c),
    commented_at: c.timestamp.toISOString(),
  }))
  const out = await sql`
    insert into public.audience_comment ${sql(rows)}
    on conflict (company_id, platform, external_id)
    do update set like_count = excluded.like_count, post_id = coalesce(public.audience_comment.post_id, excluded.post_id)
    returning id`
  return out.length
}

/** `post.id` da conta por shortcode (`post.external_id` é o shortcode, no Apify e na publicação). */
export async function postIdsByShortcode(sql: Sql, accountId: string, shortcodes: string[]): Promise<Map<string, string>> {
  const list = shortcodes.filter(Boolean)
  if (list.length === 0) return new Map()
  const rows = await sql<{ id: string; external_id: string }[]>`
    select id, external_id from public.post where account_id = ${accountId} and external_id in ${sql(list)}`
  return new Map(rows.map((r) => [r.external_id, r.id]))
}

/** Liga ao post os comentários (e os estados) de mídia que ainda não tinha linha em `post`. */
export async function linkOrphanComments(sql: Sql, accountId: string): Promise<number> {
  await sql`
    update public.comment_media_state s set post_id = p.id
    from public.post p
    where s.account_id = ${accountId} and s.post_id is null
      and p.account_id = s.account_id and p.external_id = s.shortcode`
  const rows = await sql`
    update public.audience_comment c set post_id = s.post_id
    from public.comment_media_state s
    where c.account_id = ${accountId} and c.post_id is null
      and s.account_id = c.account_id and s.media_id = c.media_id and s.post_id is not null
    returning c.id`
  return rows.length
}

export type MediaState = { commentsCount: number | null; collectedAt: Date }

export async function mediaState(sql: Sql, accountId: string): Promise<Map<string, MediaState>> {
  const rows = await sql<{ media_id: string; comments_count: number | null; collected_at: Date }[]>`
    select media_id, comments_count, collected_at from public.comment_media_state where account_id = ${accountId}`
  return new Map(
    rows.map((r) => [r.media_id, { commentsCount: r.comments_count, collectedAt: new Date(r.collected_at) }]),
  )
}

export async function saveMediaState(
  sql: Sql,
  a: { companyId: string; accountId: string; media: IgMedia; postId: string | null; at?: Date },
): Promise<void> {
  const at = (a.at ?? new Date()).toISOString()
  await sql`
    insert into public.comment_media_state (account_id, media_id, company_id, shortcode, post_id, comments_count, collected_at)
    values (${a.accountId}, ${a.media.id}, ${a.companyId}, ${a.media.shortcode || null}, ${a.postId},
      ${a.media.commentsCount}, ${at})
    on conflict (account_id, media_id) do update set
      shortcode = excluded.shortcode, post_id = coalesce(excluded.post_id, public.comment_media_state.post_id),
      comments_count = excluded.comments_count, collected_at = excluded.collected_at`
}

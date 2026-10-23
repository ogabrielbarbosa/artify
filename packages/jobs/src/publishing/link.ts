import { sql as dsql } from 'drizzle-orm'
import type { Platform } from '@repo/db'

type Executor = { execute(query: ReturnType<typeof dsql>): Promise<unknown> }

/**
 * Liga ao card `published` sem `published_post_id` (mesma rede, conta própria)
 * o post com `posted_at` entre `published_at - 10 min` e `+ 60 min` e os
 * primeiros 200 caracteres do texto iguais (espaços normalizados). É como o
 * post publicado no LinkedIn (que o Apify traz com outro id) encontra o card.
 */
export async function linkPublishedCards(
  tx: Executor,
  a: { companyId: string; accountId: string; platform: Platform },
): Promise<number> {
  const res = (await tx.execute(dsql`
    with candidates as (
      select distinct on (c.id) c.id as card_id, p.id as post_id
      from public.pipeline_card c
      join public.post p
        on p.company_id = c.company_id and p.platform = c.platform and p.account_id = ${a.accountId}
      where c.company_id = ${a.companyId} and c.platform = ${a.platform}
        and c.publish_status = 'published' and c.published_post_id is null and c.published_at is not null
        and exists (select 1 from public.account ac where ac.id = ${a.accountId} and ac.kind = 'own')
        and p.posted_at between c.published_at - interval '10 minutes' and c.published_at + interval '60 minutes'
        and left(btrim(regexp_replace(coalesce(p.caption, ''), '\\s+', ' ', 'g')), 200) = c.publish_state->>'textPrefix'
        and not exists (select 1 from public.pipeline_card c2 where c2.published_post_id = p.id)
      order by c.id, abs(extract(epoch from p.posted_at - c.published_at))
    )
    update public.pipeline_card c set published_post_id = cand.post_id
    from candidates cand where c.id = cand.card_id
    returning c.id`)) as unknown as unknown[] | { rowCount?: number; length?: number }
  return Array.isArray(res) ? res.length : Number((res as { rowCount?: number }).rowCount ?? 0)
}

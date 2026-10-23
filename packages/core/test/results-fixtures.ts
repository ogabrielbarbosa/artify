import { randomUUID } from 'node:crypto'
import { adminSql, creatorFor } from '@repo/db/testing'

// A — ciclo de aprendizado: posts próprios com outlier e cards publicados, para os testes de resultado.

export async function ownAccount(companyId: string, platform: 'instagram' | 'linkedin' = 'instagram'): Promise<string> {
  const [row] = await adminSql<{ id: string }[]>`
    insert into public.account (company_id, creator_id, kind, platform, handle, origin)
    values (${companyId}, ${await creatorFor(companyId, 'own')}, 'own', ${platform}, ${`own${randomUUID().slice(0, 8)}`}, 'web')
    returning id`
  return row!.id
}

/** Insere um post; métrica = views (Instagram) ou curtidas (LinkedIn). */
export async function insertPost(
  companyId: string,
  accountId: string,
  platform: 'instagram' | 'linkedin',
  daysAgo: number,
  metric: number,
): Promise<string> {
  const [p] = await adminSql<{ id: string }[]>`
    insert into public.post (company_id, account_id, platform, external_id, format, posted_at, views, likes, comments, shares, url)
    values (${companyId}, ${accountId}, ${platform}, ${randomUUID()}, ${platform === 'linkedin' ? 'text' : 'reel'},
      now() - make_interval(days => ${daysAgo}), ${platform === 'linkedin' ? null : metric},
      ${platform === 'linkedin' ? metric : 10}, 0, 0, ${`https://post.test/${randomUUID().slice(0, 8)}`})
    returning id`
  return p!.id
}

/** 5 posts antigos (200+ dias) com métrica 1000: base para o outlier dos posts seguintes. */
export async function baseline(companyId: string, accountId: string, platform: 'instagram' | 'linkedin' = 'instagram') {
  for (let i = 0; i < 5; i++) await insertPost(companyId, accountId, platform, 200 + i, 1000)
}

export async function card(
  companyId: string,
  o: {
    title?: string
    status?: 'idea' | 'script' | 'ready' | 'published'
    platform?: 'instagram' | 'linkedin'
    format?: string
    sourceType?: string
    publishedPostId?: string | null
    parentCardId?: string | null
    researchIdeaId?: string | null
    updatedDaysAgo?: number
    plannedInDays?: number | null
  } = {},
): Promise<string> {
  const platform = o.platform ?? 'instagram'
  const [r] = await adminSql<{ id: string }[]>`
    insert into public.pipeline_card (company_id, title, status, platform, format, source_type, published_post_id,
      parent_card_id, source_research_idea_id, content, origin, updated_at, planned_for)
    values (${companyId}, ${o.title ?? 'Card'}, ${o.status ?? 'published'}, ${platform},
      ${o.format ?? (platform === 'linkedin' ? 'text' : 'reel')}, ${o.sourceType ?? 'free'}, ${o.publishedPostId ?? null},
      ${o.parentCardId ?? null}, ${o.researchIdeaId ?? null}, ${adminSql.json({})}, 'mcp',
      now() - make_interval(days => ${o.updatedDaysAgo ?? 0}),
      ${o.plannedInDays === undefined || o.plannedInDays === null ? null : adminSql`now() + make_interval(days => ${o.plannedInDays})`})
    returning id`
  return r!.id
}

export async function researchIdea(companyId: string, archetypes: number[]): Promise<string> {
  const [run] = await adminSql<{ id: string }[]>`
    insert into public.research_run (company_id, run_date, plan, source_stats, evaluated_count, model, origin)
    values (${companyId}, current_date - ${Math.floor(Math.random() * 3000)}::int, ${adminSql.json({})}, ${adminSql.json({})}, 1, 'm', 'automation') returning id`
  const [idea] = await adminSql<{ id: string }[]>`
    insert into public.research_idea (company_id, run_id, rank, title, archetypes, decision, why, angle, item_ids)
    values (${companyId}, ${run!.id}, 1, 'Ideia', ${archetypes}, 'make', 'porque', 'ângulo', '{}') returning id`
  return idea!.id
}

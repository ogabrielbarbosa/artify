import { sql as dsql, type SQL } from 'drizzle-orm'
import { createServiceDb, type Platform, type Sql } from '@repo/db'
import { BRIEF_MATURE_DAYS, BRIEF_MIN_POSTS, BRIEF_WINDOW_DAYS } from '../config.js'
import type { BriefInput, BriefPost, OutlierTierName } from './aggregate.js'

const DAY_MS = 86_400_000
const iso = (d: Date) => d.toISOString()

/** Limites da janela: posts entre `now − 90 d` e `now − 14 d`; mais novos que isso estão "medindo". */
function window(now: Date) {
  return {
    from: iso(new Date(now.getTime() - BRIEF_WINDOW_DAYS * DAY_MS)),
    mature: iso(new Date(now.getTime() - BRIEF_MATURE_DAYS * DAY_MS)),
    now: iso(now),
  }
}

/**
 * Post elegível (a mesma regra no cron e no handler): de conta `own` ativa,
 * maduro e dentro da janela, com outlier e com análise vigente (a mais recente).
 */
function eligibleSql(now: Date, columns: SQL, where: SQL): SQL {
  const w = window(now)
  return dsql`
    select ${columns}
    from public.post_with_score ps
    join public.account a on a.id = ps.account_id and a.company_id = ps.company_id
    join lateral (
      select pa.model, pa.hook_structure, pa.visual_format, pa.content_structure, pa.topic,
        pa.spoken_hook, pa.text_hook, pa.hook_framework
      from public.post_analysis pa
      where pa.post_id = ps.id and pa.company_id = ps.company_id
      order by pa.created_at desc
      limit 1
    ) pa on true
    where a.kind = 'own' and a.status = 'active'
      and ps.posted_at >= ${w.from}::timestamptz and ps.posted_at <= ${w.mature}::timestamptz
      and ps.outlier_score is not null
      and ps.analysis_status = 'done'
      and ${where}`
}

type Row = {
  post_id: string
  url: string | null
  format: string
  caption: string | null
  posted_at: Date | string
  duration_seconds: number | string | null
  metric_value: number | string | null
  outlier_score: number | string
  outlier_tier: OutlierTierName
  model: string
  hook_structure: string | null
  visual_format: string | null
  content_structure: string | null
  topic: string | null
  spoken_hook: string | null
  text_hook: string | null
  hook_framework: string | null
}

const num = (v: number | string | null) => (v === null ? null : Number(v))

/** Posts elegíveis de uma company numa rede, com a análise vigente, e quantos ficaram de fora por serem recentes. */
export async function loadBriefPosts(sql: Sql, companyId: string, platform: Platform, now: Date): Promise<BriefInput> {
  const db = createServiceDb(sql)
  const rows = await db.execute<Row>(
    eligibleSql(
      now,
      dsql`ps.id as post_id, ps.url, ps.format::text as format, ps.caption, ps.posted_at, ps.duration_seconds,
        public.post_score_metric(ps.platform, ps.views, ps.likes, ps.comments, ps.shares) as metric_value,
        ps.outlier_score, ps.outlier_tier, pa.*`,
      dsql`ps.company_id = ${companyId}::uuid and ps.platform = ${platform}::public.platform`,
    ),
  )
  const w = window(now)
  const [m] = await db.execute<{ n: number }>(dsql`
    select count(*)::int as n
    from public.post p
    join public.account a on a.id = p.account_id and a.company_id = p.company_id
    where p.company_id = ${companyId}::uuid and p.platform = ${platform}::public.platform
      and a.kind = 'own' and a.status = 'active'
      and p.posted_at > ${w.mature}::timestamptz and p.posted_at <= ${w.now}::timestamptz`)
  const posts: BriefPost[] = [...rows].map((r) => ({
    postId: r.post_id,
    url: r.url,
    format: r.format,
    caption: r.caption,
    postedAt: new Date(r.posted_at),
    durationSeconds: num(r.duration_seconds),
    metricValue: num(r.metric_value),
    outlierScore: Number(r.outlier_score),
    outlierTier: r.outlier_tier,
    model: r.model,
    hookStructure: r.hook_structure,
    visualFormat: r.visual_format,
    contentStructure: r.content_structure,
    topic: r.topic,
    spokenHook: r.spoken_hook,
    textHook: r.text_hook,
    hookFramework: r.hook_framework,
  }))
  return { posts, maturingCount: m?.n ?? 0 }
}

/** Companies com pelo menos `BRIEF_MIN_POSTS` posts elegíveis em alguma rede. */
export async function eligibleBriefCompanies(sql: Sql, now: Date): Promise<string[]> {
  const rows = await createServiceDb(sql).execute<{ company_id: string }>(dsql`
    select distinct e.company_id from (
      ${eligibleSql(now, dsql`ps.company_id, ps.platform`, dsql`true`)}
    ) e
    group by e.company_id, e.platform
    having count(*) >= ${BRIEF_MIN_POSTS}`)
  return [...rows].map((r) => r.company_id)
}

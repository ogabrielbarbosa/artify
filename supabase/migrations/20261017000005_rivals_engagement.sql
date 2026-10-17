-- rivals_summary: mediana da métrica de score da rede do rival.
-- LinkedIn não tem views (median_views é sempre nula); median_score_metric usa
-- post_score_metric (instagram = views; linkedin = likes + 2*comments + 3*shares)
-- e score_metric diz qual é ('views' | 'engagement'). median_views fica por compatibilidade.

drop function public.rivals_summary(uuid, timestamptz, timestamptz, public.platform);

create function public.rivals_summary(
  p_company_id uuid, p_from timestamptz, p_to timestamptz, p_platform public.platform default null
)
returns table (
  account_id uuid,
  handle text,
  display_name text,
  avatar_path text,
  followers int,
  followers_growth int,
  posts int,
  median_views numeric,
  median_score_metric numeric,
  score_metric text,
  platform public.platform
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    a.id,
    a.handle,
    a.display_name,
    a.avatar_path,
    f.now_followers,
    f.now_followers - f.start_followers,
    m.posts,
    m.median_views,
    m.median_score_metric,
    case when a.platform = 'linkedin' then 'engagement' else 'views' end,
    a.platform
  from public.account a
  cross join lateral (
    select
      (select s.followers from public.account_snapshot s
       where s.account_id = a.id and s.followers is not null and s.captured_at <= p_to
       order by s.captured_at desc limit 1) as now_followers,
      coalesce(
        (select s.followers from public.account_snapshot s
         where s.account_id = a.id and s.followers is not null and s.captured_at <= p_from
         order by s.captured_at desc limit 1),
        (select s.followers from public.account_snapshot s
         where s.account_id = a.id and s.followers is not null
           and s.captured_at > p_from and s.captured_at <= p_to
         order by s.captured_at asc limit 1)
      ) as start_followers
  ) f
  cross join lateral (
    select
      count(*)::int as posts,
      (percentile_cont(0.5) within group (order by p.views))::numeric as median_views,
      (percentile_cont(0.5) within group (
        order by public.post_score_metric(p.platform, p.views, p.likes, p.comments, p.shares)
      ))::numeric as median_score_metric
    from public.post p
    where p.account_id = a.id
      and p.posted_at >= p_from
      and p.posted_at < p_to
  ) m
  where a.company_id = p_company_id
    and a.kind = 'rival'
    and (p_platform is null or a.platform = p_platform)
  order by a.handle;
$$;

revoke all on function public.rivals_summary(uuid, timestamptz, timestamptz, public.platform) from public, anon, authenticated, app_user;
grant execute on function public.rivals_summary(uuid, timestamptz, timestamptz, public.platform) to authenticated, app_user;

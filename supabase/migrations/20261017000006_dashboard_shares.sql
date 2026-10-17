-- dashboard_summary expõe shares (e prev_shares): o engajamento do LinkedIn é
-- likes + 2*comments + 3*shares, a mesma métrica do score.

drop function public.dashboard_summary(uuid, timestamptz, timestamptz, public.platform);

create function public.dashboard_summary(
  p_account_id uuid, p_from timestamptz, p_to timestamptz, p_platform public.platform default null
)
returns table (
  followers_now int,
  followers_start int,
  views bigint,
  likes bigint,
  comments bigint,
  shares bigint,
  prev_views bigint,
  prev_likes bigint,
  prev_comments bigint,
  prev_shares bigint,
  posts int
)
language sql
stable
security invoker
set search_path = ''
as $$
  with scope as (
    select a.id
    from public.account a
    where (a.id = p_account_id
           or (a.creator_id is not null
               and a.creator_id = (select x.creator_id from public.account x where x.id = p_account_id)))
      and (p_platform is null or a.platform = p_platform)
  ),
  f as (
    select
      sum((select s.followers from public.account_snapshot s
           where s.account_id = sc.id and s.followers is not null and s.captured_at <= p_to
           order by s.captured_at desc limit 1))::int as now_followers,
      sum(coalesce(
        (select s.followers from public.account_snapshot s
         where s.account_id = sc.id and s.followers is not null and s.captured_at <= p_from
         order by s.captured_at desc limit 1),
        (select s.followers from public.account_snapshot s
         where s.account_id = sc.id and s.followers is not null
           and s.captured_at > p_from and s.captured_at <= p_to
         order by s.captured_at asc limit 1)
      ))::int as start_followers
    from scope sc
  ),
  m as (
    select
      sum(p.views) filter (where p.posted_at >= p_from) as views,
      sum(p.likes) filter (where p.posted_at >= p_from) as likes,
      sum(p.comments) filter (where p.posted_at >= p_from) as comments,
      sum(p.shares) filter (where p.posted_at >= p_from) as shares,
      sum(p.views) filter (where p.posted_at < p_from) as prev_views,
      sum(p.likes) filter (where p.posted_at < p_from) as prev_likes,
      sum(p.comments) filter (where p.posted_at < p_from) as prev_comments,
      sum(p.shares) filter (where p.posted_at < p_from) as prev_shares,
      (count(*) filter (where p.posted_at >= p_from))::int as posts
    from public.post p
    where p.account_id in (select id from scope)
      and p.posted_at >= p_from - (p_to - p_from)
      and p.posted_at < p_to
  )
  select f.now_followers, f.start_followers, m.views, m.likes, m.comments, m.shares,
         m.prev_views, m.prev_likes, m.prev_comments, m.prev_shares, m.posts
  from f cross join m;
$$;

revoke all on function public.dashboard_summary(uuid, timestamptz, timestamptz, public.platform) from public, anon, authenticated, app_user;
grant execute on function public.dashboard_summary(uuid, timestamptz, timestamptz, public.platform) to authenticated, app_user;

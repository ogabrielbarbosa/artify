-- Multiplataforma: score por rede e filtro de plataforma nas funções do frontend.
--
-- Métrica do score: instagram = views; linkedin = likes + 2*comments + 3*shares
-- (nula só se likes, comments e shares forem todos nulos). Score = métrica /
-- mediana da mesma métrica nos 20 posts anteriores da conta (regra de antes).

create function public.post_score_metric(
  p_platform public.platform, p_views int, p_likes int, p_comments int, p_shares int
) returns numeric
language sql
immutable
set search_path = ''
as $$
  select case
    when p_platform = 'linkedin' then
      case when p_likes is null and p_comments is null and p_shares is null then null
           else (coalesce(p_likes, 0) + 2 * coalesce(p_comments, 0) + 3 * coalesce(p_shares, 0))::numeric end
    else p_views::numeric
  end;
$$;

revoke all on function public.post_score_metric(public.platform, int, int, int, int) from public, anon;
grant execute on function public.post_score_metric(public.platform, int, int, int, int) to authenticated, app_user;

-- posting_heatmap lê a view; sai antes e volta depois.
drop function public.posting_heatmap(uuid, timestamptz, timestamptz);
drop view public.post_with_score;

create view public.post_with_score
with (security_invoker = true) as
select
  p.*,
  b.baseline_median,
  case
    when m.v is null or b.prior_count < 5 or b.baseline_median is null or b.baseline_median = 0 then null
    else m.v / b.baseline_median
  end as outlier_score,
  case
    when m.v is null or b.prior_count < 5 or b.baseline_median is null or b.baseline_median = 0 then null
    when m.v / b.baseline_median >= 5 then 'viral'
    when m.v / b.baseline_median >= 2 then 'hit'
    when m.v / b.baseline_median >= 1.5 then 'above_average'
    when m.v / b.baseline_median >= 0.5 then 'average'
    else 'below_average'
  end as outlier_tier,
  case when p.platform = 'linkedin' then 'engagement' else 'views' end as score_metric
from public.post p
cross join lateral (
  select public.post_score_metric(p.platform, p.views, p.likes, p.comments, p.shares) as v
) m
left join lateral (
  select
    count(*) as prior_count,
    (percentile_cont(0.5) within group (order by w.v))::numeric as baseline_median
  from (
    select public.post_score_metric(q.platform, q.views, q.likes, q.comments, q.shares) as v
    from public.post q
    where q.account_id = p.account_id
      and public.post_score_metric(q.platform, q.views, q.likes, q.comments, q.shares) is not null
      and q.posted_at is not null
      and p.posted_at is not null
      and (q.posted_at, q.id) < (p.posted_at, p.id)
    order by q.posted_at desc, q.id desc
    limit 20
  ) w
) b on true;

revoke all on public.post_with_score from public, anon, authenticated, app_user;
grant select on public.post_with_score to authenticated, app_user;

-- ---------------------------------------------------------------------------
-- Funções do frontend com p_platform (nulo = todas as redes).
-- p_account_id continua sendo uma conta; o escopo é a pessoa dela (mesmo
-- creator_id) nas redes pedidas. Conta sem creator (reference) fica só ela.
-- ---------------------------------------------------------------------------

drop function public.dashboard_summary(uuid, timestamptz, timestamptz);
drop function public.followers_series(uuid, timestamptz, timestamptz);
drop function public.rivals_summary(uuid, timestamptz, timestamptz);
drop function public.search_posts(uuid, extensions.vector, public.account_kind, int);

create function public.dashboard_summary(
  p_account_id uuid, p_from timestamptz, p_to timestamptz, p_platform public.platform default null
)
returns table (
  followers_now int,
  followers_start int,
  views bigint,
  likes bigint,
  comments bigint,
  prev_views bigint,
  prev_likes bigint,
  prev_comments bigint,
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
      sum(p.views) filter (where p.posted_at < p_from) as prev_views,
      sum(p.likes) filter (where p.posted_at < p_from) as prev_likes,
      sum(p.comments) filter (where p.posted_at < p_from) as prev_comments,
      (count(*) filter (where p.posted_at >= p_from))::int as posts
    from public.post p
    where p.account_id in (select id from scope)
      and p.posted_at >= p_from - (p_to - p_from)
      and p.posted_at < p_to
  )
  select f.now_followers, f.start_followers, m.views, m.likes, m.comments,
         m.prev_views, m.prev_likes, m.prev_comments, m.posts
  from f cross join m;
$$;

-- Um ponto por dia (de São Paulo) e rede: o último snapshot do dia.
create function public.followers_series(
  p_account_id uuid, p_from timestamptz, p_to timestamptz, p_platform public.platform default null
)
returns table (day date, followers int, platform public.platform)
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct on (1, 3)
    (s.captured_at at time zone 'America/Sao_Paulo')::date,
    s.followers,
    a.platform
  from public.account_snapshot s
  join public.account a on a.id = s.account_id
  where (a.id = p_account_id
         or (a.creator_id is not null
             and a.creator_id = (select x.creator_id from public.account x where x.id = p_account_id)))
    and (p_platform is null or a.platform = p_platform)
    and s.followers is not null
    and s.captured_at >= p_from
    and s.captured_at < p_to
  order by 1, 3, s.captured_at desc;
$$;

create function public.posting_heatmap(
  p_account_id uuid, p_from timestamptz, p_to timestamptz, p_platform public.platform default null
)
returns table (dow int, bucket int, median_score numeric, posts int)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    extract(dow from p.posted_at at time zone 'America/Sao_Paulo')::int,
    (extract(hour from p.posted_at at time zone 'America/Sao_Paulo')::int / 3),
    (percentile_cont(0.5) within group (order by p.outlier_score))::numeric,
    count(*)::int
  from public.post_with_score p
  join public.account a on a.id = p.account_id
  where (a.id = p_account_id
         or (a.creator_id is not null
             and a.creator_id = (select x.creator_id from public.account x where x.id = p_account_id)))
    and (p_platform is null or a.platform = p_platform)
    and p.posted_at >= p_from
    and p.posted_at < p_to
  group by 1, 2;
$$;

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
  median_views numeric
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
    m.median_views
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
      (percentile_cont(0.5) within group (order by p.views))::numeric as median_views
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

create function public.search_posts(
  p_company_id uuid,
  p_embedding extensions.vector(1536),
  p_kind public.account_kind,
  p_limit int,
  p_platform public.platform default null
)
returns table (post_id uuid, similarity double precision)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.post_id, r.similarity
  from (
    select distinct on (p.id)
      p.id as post_id,
      1 - (pa.embedding operator(extensions.<=>) p_embedding) as similarity
    from public.post_analysis pa
    join public.post p on p.id = pa.post_id
    join public.account a on a.id = p.account_id
    where p.company_id = p_company_id
      and p.analysis_status = 'done'
      and pa.embedding is not null
      and (p_kind is null or a.kind = p_kind)
      and (p_platform is null or p.platform = p_platform)
    order by p.id, pa.embedding operator(extensions.<=>) p_embedding
  ) r
  order by r.similarity desc, r.post_id
  limit p_limit;
$$;

-- ---------------------------------------------------------------------------
-- admin_companies: seguidores somam as contas own de todas as redes; own_handle
-- / own_status vêm de uma conta só (a mais antiga), sem duplicar a company.
-- ---------------------------------------------------------------------------

drop function public.admin_companies();

create function public.admin_companies()
returns table (
  company_id uuid,
  name text,
  owner_email text,
  created_at timestamptz,
  own_handle text,
  own_status public.account_status,
  rivals int,
  posts int,
  last_job_at timestamptz,
  owner_last_sign_in_at timestamptz,
  own_followers int
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'admin_companies: apenas platform admin'
      using errcode = '42501';
  end if;

  return query
  select
    c.id,
    c.name,
    u.email::text,
    c.created_at,
    own.handle,
    own.status,
    (select count(*)::int from public.account r where r.company_id = c.id and r.kind = 'rival'),
    (select count(*)::int from public.post p where p.company_id = c.id),
    (select max(j.created_at) from public.job j where j.company_id = c.id),
    u.last_sign_in_at,
    (select sum((select s.followers from public.account_snapshot s
                 where s.account_id = oa.id and s.followers is not null
                 order by s.captured_at desc limit 1))::int
     from public.account oa where oa.company_id = c.id and oa.kind = 'own')
  from public.company c
  left join lateral (
    select cu.profile_id from public.company_user cu
    where cu.company_id = c.id and cu.role = 'owner'
    order by cu.created_at, cu.profile_id
    limit 1
  ) o on true
  left join auth.users u on u.id = o.profile_id
  left join lateral (
    select oa.handle, oa.status from public.account oa
    where oa.company_id = c.id and oa.kind = 'own'
    order by oa.created_at, oa.id
    limit 1
  ) own on true
  order by c.created_at desc, c.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants (iguais aos de antes: leituras para authenticated e app_user;
-- admin_companies para authenticated e app_user, com a checagem de superadmin).
-- ---------------------------------------------------------------------------

revoke all on function public.dashboard_summary(uuid, timestamptz, timestamptz, public.platform) from public, anon, authenticated, app_user;
revoke all on function public.followers_series(uuid, timestamptz, timestamptz, public.platform) from public, anon, authenticated, app_user;
revoke all on function public.posting_heatmap(uuid, timestamptz, timestamptz, public.platform) from public, anon, authenticated, app_user;
revoke all on function public.rivals_summary(uuid, timestamptz, timestamptz, public.platform) from public, anon, authenticated, app_user;
revoke all on function public.search_posts(uuid, extensions.vector, public.account_kind, int, public.platform) from public, anon, authenticated, app_user;
revoke all on function public.admin_companies() from public, anon, authenticated, app_user;

grant execute on function public.dashboard_summary(uuid, timestamptz, timestamptz, public.platform) to authenticated, app_user;
grant execute on function public.followers_series(uuid, timestamptz, timestamptz, public.platform) to authenticated, app_user;
grant execute on function public.posting_heatmap(uuid, timestamptz, timestamptz, public.platform) to authenticated, app_user;
grant execute on function public.rivals_summary(uuid, timestamptz, timestamptz, public.platform) to authenticated, app_user;
grant execute on function public.search_posts(uuid, extensions.vector, public.account_kind, int, public.platform) to authenticated, app_user;
grant execute on function public.admin_companies() to authenticated, app_user;

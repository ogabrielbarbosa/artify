-- Preferência de fonte (C2). Com o Instagram conectado, o mesmo post (ou conta)
-- tem snapshots do Apify e oficiais lado a lado.
-- * Curva do post: no marco 1 prefere o Apify (o oficial chega com até 48 h de
--   atraso e sai baixo); nos outros marcos prefere o oficial. Dentro da fonte, o
--   mais recente da faixa. post_growth devolve também a fonte usada.
-- * Seguidores por dia: dentro do dia de SP, o oficial vence o Apify.
-- Só muda a ordem de escolha; sem oficial, tudo fica como antes.

drop function public.post_growth(uuid[]);

create function public.post_growth(p_post_ids uuid[])
returns table (
  post_id uuid,
  day int,
  reached boolean,
  captured_at timestamptz,
  value numeric,
  views int,
  likes int,
  comments int,
  shares int,
  source text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    p.id,
    d.day,
    p.posted_at + make_interval(days => d.day) <= now(),
    s.captured_at,
    case when s.captured_at is null then null
         else public.post_score_metric(p.platform, s.views, s.likes, s.comments, s.shares) end,
    s.views,
    s.likes,
    s.comments,
    s.shares,
    s.source
  from public.post p
  cross join unnest(array[1, 3, 7, 14, 28]) as d(day)
  left join lateral (
    select ps.captured_at, ps.views, ps.likes, ps.comments, ps.shares, ps.source
    from public.post_snapshot ps
    where ps.post_id = p.id
      and ps.captured_at > p.posted_at + make_interval(days => d.day) - public.post_growth_tolerance(d.day)
      and ps.captured_at <= p.posted_at + make_interval(days => d.day)
    order by (ps.source = case when d.day = 1 then 'apify' else 'official' end) desc, ps.captured_at desc
    limit 1
  ) s on true
  where p.id = any(p_post_ids)
    and p.posted_at is not null
  order by p.id, d.day;
$$;

create or replace function public.post_value_at_day(p_post_id uuid, p_day int) returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select public.post_score_metric(p.platform, ps.views, ps.likes, ps.comments, ps.shares)
  from public.post p
  join public.post_snapshot ps on ps.post_id = p.id
  where p.id = p_post_id
    and p.posted_at is not null
    and ps.captured_at > p.posted_at + make_interval(days => p_day) - public.post_growth_tolerance(p_day)
    and ps.captured_at <= p.posted_at + make_interval(days => p_day)
  order by (ps.source = case when p_day = 1 then 'apify' else 'official' end) desc, ps.captured_at desc
  limit 1;
$$;

create or replace function public.followers_series(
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
  order by 1, 3, (s.source = 'official') desc, s.captured_at desc;
$$;

create or replace function public.followers_daily(
  p_account_id uuid, p_from timestamptz, p_to timestamptz, p_platform public.platform default null
)
returns table (day date, platform public.platform, followers int, net int, days_since_previous int)
language sql
stable
security invoker
set search_path = ''
as $$
  with scope as (
    select a.id, a.platform
    from public.account a
    where (a.id = p_account_id
           or (a.creator_id is not null
               and a.creator_id = (select x.creator_id from public.account x where x.id = p_account_id)))
      and (p_platform is null or a.platform = p_platform)
  ),
  daily as (
    select distinct on (1, 2)
      (s.captured_at at time zone 'America/Sao_Paulo')::date as day,
      sc.platform,
      s.followers
    from public.account_snapshot s
    join scope sc on sc.id = s.account_id
    where s.followers is not null
      and s.captured_at >= p_from
      and s.captured_at < p_to
    order by 1, 2, (s.source = 'official') desc, s.captured_at desc
  ),
  prior as (
    select distinct on (2)
      (s.captured_at at time zone 'America/Sao_Paulo')::date as day,
      sc.platform,
      s.followers
    from public.account_snapshot s
    join scope sc on sc.id = s.account_id
    where s.followers is not null
      and s.captured_at < p_from
      and (s.captured_at at time zone 'America/Sao_Paulo')::date < (p_from at time zone 'America/Sao_Paulo')::date
    order by 2, (s.captured_at at time zone 'America/Sao_Paulo')::date desc, (s.source = 'official') desc, s.captured_at desc
  ),
  points as (
    select d.day, d.platform, d.followers, false as is_prior from daily d
    union all
    select p.day, p.platform, p.followers, true from prior p
  ),
  w as (
    select
      pt.*,
      lag(pt.followers) over (partition by pt.platform order by pt.day) as prev_followers,
      lag(pt.day) over (partition by pt.platform order by pt.day) as prev_day
    from points pt
  )
  select w.day, w.platform, w.followers, (w.followers - w.prev_followers)::int, (w.day - w.prev_day)::int
  from w
  where not w.is_prior
  order by w.day, w.platform;
$$;

revoke all on function public.post_growth(uuid[]) from public, anon;
grant execute on function public.post_growth(uuid[]) to authenticated, app_user;

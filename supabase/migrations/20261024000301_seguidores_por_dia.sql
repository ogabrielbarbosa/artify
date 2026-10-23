-- Seguidores líquidos por dia (C1). Mesmo escopo do followers_series (a conta e
-- as da mesma pessoa, nas redes pedidas): um ponto por dia de São Paulo e rede
-- (o último snapshot do dia), com o líquido contra o ponto anterior com dado.
-- O ponto anterior ao período (de um dia de SP antes do primeiro dia do
-- período) entra só para o primeiro dia ter líquido. days_since_previous > 1
-- quando faltou coleta. followers_series fica como está. Só soma.

create function public.followers_daily(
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
    order by 1, 2, s.captured_at desc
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
    order by 2, s.captured_at desc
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

revoke all on function public.followers_daily(uuid, timestamptz, timestamptz, public.platform) from public, anon;
grant execute on function public.followers_daily(uuid, timestamptz, timestamptz, public.platform) to authenticated, app_user;

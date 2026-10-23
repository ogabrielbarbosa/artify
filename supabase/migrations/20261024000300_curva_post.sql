-- Curva do post (C1): o valor do post em 1, 3, 7, 14 e 28 dias de vida e a base
-- da própria conta na mesma idade.
--
-- Ponto do marco d: o post_snapshot mais recente com captured_at em
-- (posted_at + d − tolerância(d), posted_at + d]. Sem snapshot na faixa, nulo
-- (nunca o número de outro dia). Valor = post_score_metric (views no Instagram,
-- engajamento no LinkedIn). Base do marco: mediana do valor no marco dos até 20
-- posts anteriores da mesma conta que têm o ponto; nula com menos de 5.
-- Só soma: nenhum objeto existente muda.

create function public.post_growth_tolerance(p_day int) returns interval
language sql
immutable
set search_path = ''
as $$
  select case p_day
    when 1 then interval '1 day'
    when 3 then interval '1 day'
    when 7 then interval '2 days'
    when 14 then interval '3 days'
    when 28 then interval '5 days'
  end;
$$;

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
  shares int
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
    s.shares
  from public.post p
  cross join unnest(array[1, 3, 7, 14, 28]) as d(day)
  left join lateral (
    select ps.captured_at, ps.views, ps.likes, ps.comments, ps.shares
    from public.post_snapshot ps
    where ps.post_id = p.id
      and ps.captured_at > p.posted_at + make_interval(days => d.day) - public.post_growth_tolerance(d.day)
      and ps.captured_at <= p.posted_at + make_interval(days => d.day)
    order by ps.captured_at desc
    limit 1
  ) s on true
  where p.id = any(p_post_ids)
    and p.posted_at is not null
  order by p.id, d.day;
$$;

create function public.post_value_at_day(p_post_id uuid, p_day int) returns numeric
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
  order by ps.captured_at desc
  limit 1;
$$;

create function public.post_growth_baseline(p_post_id uuid)
returns table (day int, baseline_median numeric, posts int)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    d.day,
    case when count(w.v) >= 5 then (percentile_cont(0.5) within group (order by w.v))::numeric end,
    count(w.v)::int
  from unnest(array[1, 3, 7, 14, 28]) as d(day)
  left join lateral (
    select x.v
    from (
      select public.post_value_at_day(q.id, d.day) as v, q.posted_at, q.id
      from public.post p
      join public.post q on q.account_id = p.account_id
      where p.id = p_post_id
        and p.posted_at is not null
        and q.posted_at is not null
        and (q.posted_at, q.id) < (p.posted_at, p.id)
    ) x
    where x.v is not null
    order by x.posted_at desc, x.id desc
    limit 20
  ) w on true
  group by d.day
  order by d.day;
$$;

revoke all on function public.post_growth_tolerance(int) from public, anon;
revoke all on function public.post_growth(uuid[]) from public, anon;
revoke all on function public.post_value_at_day(uuid, int) from public, anon;
revoke all on function public.post_growth_baseline(uuid) from public, anon;

grant execute on function public.post_growth_tolerance(int) to authenticated, app_user;
grant execute on function public.post_growth(uuid[]) to authenticated, app_user;
grant execute on function public.post_value_at_day(uuid, int) to authenticated, app_user;
grant execute on function public.post_growth_baseline(uuid) to authenticated, app_user;

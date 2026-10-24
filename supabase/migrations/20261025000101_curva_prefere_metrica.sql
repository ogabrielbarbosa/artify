-- F — desempate do marco da curva: dentro da fonte preferida, o snapshot com a
-- métrica do score vence o mais recente sem ela. O motivo foi o sync da conta
-- conectada (`official_basic`), que no post que já existe vem sem views (só o post
-- novo pede insights) e, por ser o mais recente da faixa, apagava o valor do marco.
-- Muda o resultado também fora do F: em qualquer conta (Apify, LinkedIn, rivais)
-- cujo snapshot mais recente da faixa tenha a métrica nula (ex.: curtidas ocultas,
-- coleta parcial), o marco passa a usar o anterior com valor em vez de ficar nulo
-- (`metric_null`). Nenhum dado muda: só recria as duas funções (mesma assinatura e
-- grants).

create or replace function public.post_growth(p_post_ids uuid[])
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
    order by (ps.source = case when d.day = 1 then 'apify' else 'official' end) desc,
      (public.post_score_metric(p.platform, ps.views, ps.likes, ps.comments, ps.shares) is not null) desc,
      ps.captured_at desc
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
  order by (ps.source = case when p_day = 1 then 'apify' else 'official' end) desc,
    (public.post_score_metric(p.platform, ps.views, ps.likes, ps.comments, ps.shares) is not null) desc,
    ps.captured_at desc
  limit 1;
$$;

revoke all on function public.post_growth(uuid[]) from public, anon;
grant execute on function public.post_growth(uuid[]) to authenticated, app_user;

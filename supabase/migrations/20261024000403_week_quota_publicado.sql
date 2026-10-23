-- D — A cota da semana (função de B, 20261024000200_*) passa a contar primeiro
-- `pipeline_card.published_at` (a data real da publicação pelo autor.ai).
-- Só recria se a função de B existir: na ordem de merge (B antes de D) ela
-- existe; num banco sem B esta migration não faz nada. Corpo igual ao de B
-- (conferido com a função aplicada em 2026-10-23), mudando só o `coalesce` do `published`.
do $migration$
begin
  if to_regprocedure('public.week_quota(uuid)') is null then
    raise notice 'week_quota ausente (migration de B não aplicada): nada a fazer';
    return;
  end if;

  execute $fn$
    create or replace function public.week_quota(p_company uuid)
    returns table (week_start date, week_end date, target int, planned int, published int)
    language sql
    stable
    security invoker
    set search_path = ''
    as $body$
      with w as (
        select
          date_trunc('week', now() at time zone 'America/Sao_Paulo') as local_start
      ), b as (
        select
          local_start::date as week_start,
          (local_start::date + 6) as week_end,
          local_start at time zone 'America/Sao_Paulo' as from_ts,
          (local_start + interval '7 days') at time zone 'America/Sao_Paulo' as to_ts
        from w
      )
      select
        b.week_start,
        b.week_end,
        (select case bp.weekly_videos when '1' then 1 when '2-3' then 2 when '4-6' then 4 when 'daily' then 7 end
           from public.business_profile bp where bp.company_id = p_company) as target,
        (select count(*)::int from public.pipeline_card c
           where c.company_id = p_company and c.status <> 'published'
             and c.planned_for >= b.from_ts and c.planned_for < b.to_ts) as planned,
        (select count(*)::int from public.pipeline_card c
           left join public.post p on p.id = c.published_post_id
           where c.company_id = p_company and c.status = 'published'
             and coalesce(c.published_at, p.posted_at, c.planned_for) >= b.from_ts
             and coalesce(c.published_at, p.posted_at, c.planned_for) < b.to_ts) as published
      from b;
    $body$
  $fn$;
  execute 'grant execute on function public.week_quota(uuid) to authenticated, app_user';
end
$migration$;

-- A foto da conta vem do Storage (bucket `avatars`, pelo `avatar_path`): sai a URL antiga do CDN
-- do Instagram, que expirava. O rivals_summary devolvia a coluna, então é recriado com o caminho.

drop function public.rivals_summary(uuid, timestamptz, timestamptz);

alter table public.account drop column avatar_url;

-- Uma linha por conta rival da company (com ou sem posts no período).
-- followers_growth = seguidores no fim - no início (mesma regra do dashboard).
create function public.rivals_summary(p_company_id uuid, p_from timestamptz, p_to timestamptz)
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
  order by a.handle;
$$;

revoke all on function public.rivals_summary(uuid, timestamptz, timestamptz) from public, anon, authenticated, app_user;
grant execute on function public.rivals_summary(uuid, timestamptz, timestamptz) to authenticated, app_user;

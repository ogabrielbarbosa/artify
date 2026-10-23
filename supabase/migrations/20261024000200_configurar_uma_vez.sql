-- B — Configurar uma vez (spec 2026-10-23-b-configurar-uma-vez-design.md).
-- Só soma: o código antigo ignora as colunas, o kind novo e a função.

-- Guia de voz no perfil de negócio -------------------------------------------
alter table public.business_profile
  add column voice_guide text,
  add column voice_guide_source text,
  add column voice_guide_updated_at timestamptz,
  add column voice_guide_post_count int not null default 0,
  add constraint business_profile_voice_guide_check check (char_length(voice_guide) <= 4000),
  add constraint business_profile_voice_guide_source_check check (voice_guide_source in ('auto', 'manual'));

-- A pessoa edita o texto e a fonte; o contador de posts é só do worker (conexão privilegiada).
grant update (voice_guide, voice_guide_source, voice_guide_updated_at) on public.business_profile to app_user;

-- O grant de insert é da tabela inteira e o Drizzle lista todas as colunas no insert:
-- revogar a coluna quebraria o upsert do core. No insert do app_user o contador volta a 0.
create function public.business_profile_guard_post_count()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'app_user' then
    new.voice_guide_post_count := 0;
  end if;
  return new;
end;
$$;

create trigger business_profile_guard_post_count
  before insert on public.business_profile
  for each row execute function public.business_profile_guard_post_count();

-- Jobs: lista única de kinds (roadmap, "Alinhamento final", item 7) -----------
alter table public.job drop constraint job_kind_check;
alter table public.job add constraint job_kind_check
  check (kind in ('ingest_account', 'sync_account', 'analyze_url', 'sync_reddit', 'reanalyze_post', 'sync_profile',
                  'research_day', 'voice_guide', 'publish_card', 'collect_comments', 'render_carousel'));

-- Cota da semana --------------------------------------------------------------
-- Semana de segunda 00:00 a domingo 23:59:59 em São Paulo. Meta = piso da faixa de weekly_videos.
-- Lê só o que a RLS do chamador deixa: company invisível → zeros e meta nula.
create function public.week_quota(p_company uuid)
returns table (week_start date, week_end date, target int, planned int, published int)
language sql
stable
security invoker
set search_path = ''
as $$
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
         and coalesce(p.posted_at, c.planned_for) >= b.from_ts
         and coalesce(p.posted_at, c.planned_for) < b.to_ts) as published
  from b;
$$;

revoke all on function public.week_quota(uuid) from public, anon;
grant execute on function public.week_quota(uuid) to authenticated, app_user;

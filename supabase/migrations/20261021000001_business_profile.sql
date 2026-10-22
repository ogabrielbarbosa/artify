-- Perfil de negócio: 1:1 com company (company_id é a chave primária).
-- O nicho continua em public.company.niche; aqui ficam as respostas do onboarding.
-- Sem linha = perfil vazio (todas as companies existentes começam assim).

create table public.business_profile (
  company_id uuid primary key references public.company (id) on delete cascade,
  what_you_do text,
  market text,
  offers text[] not null default '{}',
  cta_kind text,
  cta_detail text,
  publish_platforms text[] not null default '{}',
  tools text[] not null default '{}',
  audience text,
  pains text[] not null default '{}',
  desires text[] not null default '{}',
  pillars text[] not null default '{}',
  tones text[] not null default '{}',
  goals text[] not null default '{}',
  always_do text[] not null default '{}',
  never_do text[] not null default '{}',
  stage text,
  weekly_videos text,
  current_situation text,
  story text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id) on delete set null,

  constraint business_profile_what_you_do_check check (char_length(what_you_do) <= 500),
  constraint business_profile_audience_check check (char_length(audience) <= 500),
  constraint business_profile_current_situation_check check (char_length(current_situation) <= 1000),
  constraint business_profile_story_check check (char_length(story) <= 1000),
  constraint business_profile_cta_detail_check check (char_length(cta_detail) <= 200),
  constraint business_profile_market_check check (market in ('b2c', 'b2b', 'both')),
  constraint business_profile_cta_kind_check
    check (cta_kind in ('link_bio', 'dm_keyword', 'site', 'whatsapp', 'follow')),
  constraint business_profile_stage_check
    check (stage in ('starting', 'growing', 'scaling', 'established')),
  constraint business_profile_weekly_videos_check check (weekly_videos in ('1', '2-3', '4-6', 'daily')),
  constraint business_profile_offers_check check (cardinality(offers) <= 10),
  constraint business_profile_publish_platforms_check check (cardinality(publish_platforms) <= 6),
  constraint business_profile_tools_check check (cardinality(tools) <= 30),
  constraint business_profile_pains_check check (cardinality(pains) <= 5),
  constraint business_profile_desires_check check (cardinality(desires) <= 5),
  constraint business_profile_pillars_check check (cardinality(pillars) <= 5),
  constraint business_profile_tones_check check (cardinality(tones) <= 3),
  constraint business_profile_goals_check check (cardinality(goals) <= 5),
  constraint business_profile_always_do_check check (cardinality(always_do) <= 10),
  constraint business_profile_never_do_check check (cardinality(never_do) <= 10)
);

alter table public.business_profile enable row level security;

grant select on public.business_profile to authenticated, app_user;
grant insert on public.business_profile to app_user;
grant update (
  what_you_do, market, offers, cta_kind, cta_detail, publish_platforms, tools, audience,
  pains, desires, pillars, tones, goals, always_do, never_do, stage, weekly_videos,
  current_situation, story, updated_at, updated_by
) on public.business_profile to app_user;

create policy business_profile_select on public.business_profile
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

create policy business_profile_insert on public.business_profile
  for insert to app_user
  with check (
    company_id in (select public.current_company_ids())
    and (updated_by is null or updated_by = (select public.current_profile_id()))
  );

create policy business_profile_update on public.business_profile
  for update to app_user
  using (
    company_id in (select public.current_company_ids())
    and (updated_by is null or updated_by = (select public.current_profile_id()))
  )
  with check (
    company_id in (select public.current_company_ids())
    and (updated_by is null or updated_by = (select public.current_profile_id()))
  );

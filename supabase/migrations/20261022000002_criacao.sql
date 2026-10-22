-- Criação de conteúdo completa: data planejada no card, brief de desempenho
-- guardado e análise de post mais rica (ritmo, nota do hook, pontos fortes e
-- fracos). Só soma: código antigo ignora as colunas e a tabela novas.

-- ---------------------------------------------------------------------------
-- pipeline_card.planned_for: quando a pessoa pretende publicar (calendário).
-- ---------------------------------------------------------------------------

alter table public.pipeline_card add column planned_for timestamptz;

create index pipeline_card_planned_for_idx
  on public.pipeline_card (company_id, planned_for)
  where planned_for is not null;

grant update (planned_for) on public.pipeline_card to app_user;

-- ---------------------------------------------------------------------------
-- content_brief: o "brief para roteiro" de uma rede (o que funciona na conta),
-- versionado. Cada gravação é uma linha nova; vale a mais recente por rede.
-- ---------------------------------------------------------------------------

create table public.content_brief (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  platform public.platform not null,
  body text not null check (char_length(body) between 1 and 20000),
  period_days integer check (period_days between 1 and 365),
  origin public.origin not null,
  origin_detail text,
  created_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (company_id, id)
);

create index content_brief_company_platform_idx
  on public.content_brief (company_id, platform, created_at desc);

alter table public.content_brief enable row level security;

grant select on public.content_brief to authenticated, app_user;
grant insert on public.content_brief to app_user;

create policy content_brief_select on public.content_brief
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

create policy content_brief_insert on public.content_brief
  for insert to app_user
  with check (
    company_id in (select public.current_company_ids())
    and (created_by is null or created_by = (select public.current_profile_id()))
  );

-- ---------------------------------------------------------------------------
-- post_analysis: tipo de conteúdo, ritmo, nota do hook e avaliação (só workers
-- escrevem; leitura segue o grant da tabela).
-- ---------------------------------------------------------------------------

alter table public.post_analysis
  add column content_type text,
  add column words_per_minute numeric,
  add column cuts_first_10s integer,
  add column energy text,
  add column hook_score smallint check (hook_score between 1 and 10),
  add column strengths text[],
  add column weaknesses text[];

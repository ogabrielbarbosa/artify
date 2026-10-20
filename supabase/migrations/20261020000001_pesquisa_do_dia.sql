-- Pesquisa do dia: run diária por company com itens coletados e o Top 10 de
-- ideias. Só os workers escrevem (conexão de serviço); authenticated e app_user
-- só leem, presos à RLS por company.

create type public.research_source as enum ('x', 'reddit', 'web', 'github');

create table public.research_run (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  job_id uuid references public.job (id) on delete set null,
  run_date date not null,
  plan jsonb not null,
  source_stats jsonb not null,
  evaluated_count integer not null,
  skipped_repeats integer not null default 0,
  also_noted jsonb not null default '[]',
  model text not null,
  origin public.origin not null,
  origin_detail text,
  created_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (company_id, id)
);

create index research_run_company_date_idx
  on public.research_run (company_id, run_date desc, created_at desc);

-- Um job grava no máximo uma run (o store apaga por job_id antes de inserir).
create unique index research_run_job_id_key
  on public.research_run (job_id) where job_id is not null;

create table public.research_item (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  run_id uuid not null,
  source public.research_source not null,
  url text not null,
  title text,
  body text,
  author text,
  metrics jsonb not null default '{}',
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, run_id) references public.research_run (company_id, id) on delete cascade
);

create index research_item_run_id_idx on public.research_item (run_id);

create table public.research_idea (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  run_id uuid not null,
  rank smallint not null check (rank between 1 and 10),
  title text not null,
  archetypes smallint[] not null,
  decision text not null check (decision in ('make', 'maybe')),
  why text not null,
  angle text not null,
  item_ids uuid[] not null,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (run_id, rank),
  foreign key (company_id, run_id) references public.research_run (company_id, id) on delete cascade
);

create index research_idea_company_created_idx on public.research_idea (company_id, created_at desc);

-- Card criado a partir de uma ideia. `alter type ... add value` não é usado
-- nesta migration, então pode rodar na mesma transação.
alter type public.card_source add value 'research';

alter table public.pipeline_card add column source_research_idea_id uuid;
alter table public.pipeline_card add constraint pipeline_card_source_research_idea_fk
  foreign key (company_id, source_research_idea_id)
  references public.research_idea (company_id, id) on delete set null (source_research_idea_id);
create index pipeline_card_source_research_idea_id_idx on public.pipeline_card (source_research_idea_id);

-- No máximo uma fonte por card.
alter table public.pipeline_card add constraint pipeline_card_single_source
  check (num_nonnulls(source_post_id, source_reddit_post_id, source_research_idea_id) <= 1);

grant update (source_research_idea_id) on public.pipeline_card to app_user;

-- Jobs
alter table public.job drop constraint job_kind_check;
alter table public.job add constraint job_kind_check
  check (kind in ('ingest_account', 'sync_account', 'analyze_url', 'sync_reddit', 'reanalyze_post', 'sync_profile', 'research_day'));

-- Grants e RLS: só leitura para quem não é worker.
revoke all on public.research_run, public.research_item, public.research_idea
  from anon, authenticated, app_user;
grant select on public.research_run, public.research_item, public.research_idea
  to authenticated, app_user;

alter table public.research_run enable row level security;
alter table public.research_item enable row level security;
alter table public.research_idea enable row level security;

create policy research_run_select on public.research_run
  for select to authenticated, app_user using (company_id in (select public.current_company_ids()));
create policy research_item_select on public.research_item
  for select to authenticated, app_user using (company_id in (select public.current_company_ids()));
create policy research_idea_select on public.research_idea
  for select to authenticated, app_user using (company_id in (select public.current_company_ids()));

alter publication supabase_realtime add table public.research_run;

-- Os workers de sync_reddit saem junto com este deploy: o que estiver na fila ou
-- rodando não terá quem feche, e a UI o mostraria em andamento para sempre.
update public.job
  set status = 'failed', error = 'sync_reddit removido', finished_at = now()
  where kind = 'sync_reddit' and status in ('queued', 'running');

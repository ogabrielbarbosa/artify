-- Domínio: contas, métricas, posts, análise, Reddit, pipeline, jobs e auditoria
-- do MCP. Toda tabela tem company_id + RLS via current_company_ids(), e toda
-- referência entre tabelas de domínio é composta (company_id, x_id) -> x(company_id, id),
-- então uma linha nunca aponta para dado de outra company.
--
-- FKs compostas anuláveis usam `on delete set null (x_id)`: apagar o alvo zera só
-- o id, nunca o company_id da linha que aponta.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

create type public.platform as enum ('instagram');
create type public.account_kind as enum ('own', 'rival', 'reference');
create type public.account_status as enum ('active', 'not_found', 'paused');
create type public.post_format as enum ('reel', 'carousel', 'image');
create type public.card_status as enum ('idea', 'script', 'ready', 'published');
create type public.card_format as enum ('reel', 'carousel');
create type public.card_source as enum ('own', 'rival', 'reference', 'reddit', 'free');
create type public.job_status as enum ('queued', 'running', 'succeeded', 'failed');
create type public.analysis_status as enum ('pending', 'done', 'failed');
create type public.origin as enum ('web', 'mcp', 'automation', 'api');

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------

create table public.account (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  kind public.account_kind not null,
  platform public.platform not null default 'instagram',
  handle text not null,
  external_id text,
  display_name text,
  avatar_url text,
  status public.account_status not null default 'active',
  last_synced_at timestamptz,
  origin public.origin not null,
  origin_detail text,
  created_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, platform, handle)
);

-- No máximo uma conta própria por company.
create unique index account_one_own_per_company on public.account (company_id) where kind = 'own';

create table public.account_snapshot (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  account_id uuid not null,
  captured_at timestamptz not null,
  followers int,
  following int,
  post_count int,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, account_id) references public.account (company_id, id) on delete cascade
);

create index account_snapshot_account_captured_idx on public.account_snapshot (account_id, captured_at);

create table public.job (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  kind text not null check (kind in ('ingest_account', 'sync_account', 'analyze_url', 'sync_reddit')),
  status public.job_status not null default 'queued',
  progress int not null default 0,
  total int,
  error text,
  account_id uuid,
  started_at timestamptz,
  finished_at timestamptz,
  origin public.origin not null,
  origin_detail text,
  created_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, account_id) references public.account (company_id, id) on delete set null (account_id)
);

create index job_account_id_idx on public.job (account_id);

create table public.post (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  account_id uuid not null,
  platform public.platform not null default 'instagram',
  external_id text not null,
  format public.post_format not null,
  url text,
  thumbnail_url text,
  caption text,
  posted_at timestamptz,
  duration_seconds numeric,
  is_pinned boolean not null default false,
  views int,
  likes int,
  comments int,
  shares int,
  metrics_updated_at timestamptz,
  analysis_status public.analysis_status not null default 'pending',
  analysis_error text,
  first_job_id uuid,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, platform, external_id),
  foreign key (company_id, account_id) references public.account (company_id, id) on delete cascade,
  foreign key (company_id, first_job_id) references public.job (company_id, id) on delete set null (first_job_id)
);

create index post_account_posted_idx on public.post (account_id, posted_at);
create index post_first_job_id_idx on public.post (first_job_id);

create table public.post_snapshot (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  post_id uuid not null,
  captured_at timestamptz not null,
  views int,
  likes int,
  comments int,
  shares int,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, post_id) references public.post (company_id, id) on delete cascade
);

create index post_snapshot_post_captured_idx on public.post_snapshot (post_id, captured_at);

create table public.post_analysis (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  post_id uuid not null,
  model text not null,
  transcript text,
  slides jsonb,
  spoken_hook text,
  hook_framework text,
  hook_structure text,
  text_hook text,
  visual_hook_graphic text,
  visual_hook_movement text,
  visual_hook_layout text,
  visual_format text,
  audio_hook_structure text,
  audio_hook_specifics text,
  topic text,
  topic_summary text,
  content_structure text,
  cta text,
  embedding extensions.vector(1536),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (post_id, model),
  foreign key (company_id, post_id) references public.post (company_id, id) on delete cascade
);

create index post_analysis_embedding_idx on public.post_analysis
  using hnsw (embedding extensions.vector_cosine_ops);

create table public.subreddit (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  name text not null,
  is_active boolean not null default true,
  origin public.origin not null,
  origin_detail text,
  created_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, name)
);

create table public.reddit_post (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  subreddit_id uuid not null,
  external_id text not null,
  title text not null,
  body text,
  score int,
  num_comments int,
  url text,
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, external_id),
  foreign key (company_id, subreddit_id) references public.subreddit (company_id, id) on delete cascade
);

create index reddit_post_subreddit_id_idx on public.reddit_post (subreddit_id);

create table public.pipeline_card (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  status public.card_status not null default 'idea',
  format public.card_format not null default 'reel',
  title text not null,
  source_type public.card_source not null default 'free',
  source_post_id uuid,
  source_reddit_post_id uuid,
  content jsonb not null default '{}',
  published_post_id uuid,
  position double precision not null default 0,
  updated_at timestamptz not null default now(),
  origin public.origin not null,
  origin_detail text,
  created_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, source_post_id)
    references public.post (company_id, id) on delete set null (source_post_id),
  foreign key (company_id, source_reddit_post_id)
    references public.reddit_post (company_id, id) on delete set null (source_reddit_post_id),
  foreign key (company_id, published_post_id)
    references public.post (company_id, id) on delete set null (published_post_id)
);

create index pipeline_card_source_post_id_idx on public.pipeline_card (source_post_id);
create index pipeline_card_source_reddit_post_id_idx on public.pipeline_card (source_reddit_post_id);
create index pipeline_card_published_post_id_idx on public.pipeline_card (published_post_id);

-- profile_id vira null se o usuário for apagado: o registro de uso fica.
create table public.mcp_audit_log (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  profile_id uuid references public.profile (id) on delete set null,
  client_id text,
  client_name text,
  tool text not null,
  created_at timestamptz not null default now(),
  unique (company_id, id)
);

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------

create function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Só roda como trigger; ninguém chama direto.
revoke all on function public.set_updated_at() from public, anon, authenticated, app_user;

create trigger pipeline_card_set_updated_at
  before update on public.pipeline_card
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Grants: authenticated (web) só lê; app_user (core) escreve só o que é do
-- usuário; o resto vem dos workers (conexão privilegiada). anon não recebe nada.
-- ---------------------------------------------------------------------------

revoke all on
  public.account, public.account_snapshot, public.job, public.post, public.post_snapshot,
  public.post_analysis, public.subreddit, public.reddit_post, public.pipeline_card,
  public.mcp_audit_log
from anon, authenticated, app_user;

grant select on
  public.account, public.account_snapshot, public.job, public.post, public.post_snapshot,
  public.post_analysis, public.subreddit, public.reddit_post, public.pipeline_card,
  public.mcp_audit_log
to authenticated, app_user;

grant insert, delete on public.account, public.subreddit, public.pipeline_card to app_user;

-- Update só nas colunas editáveis: id, company_id, created_at, created_by, origin
-- e origin_detail ficam como foram gravados no insert. Em account, external_id,
-- display_name, avatar_url e last_synced_at são do worker (vêm da coleta).
grant update (kind, platform, handle, status) on public.account to app_user;
grant update (name, is_active) on public.subreddit to app_user;
grant update (
  status, format, title, source_type, source_post_id, source_reddit_post_id, content,
  published_post_id, position, updated_at
) on public.pipeline_card to app_user;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.account enable row level security;
alter table public.account_snapshot enable row level security;
alter table public.job enable row level security;
alter table public.post enable row level security;
alter table public.post_snapshot enable row level security;
alter table public.post_analysis enable row level security;
alter table public.subreddit enable row level security;
alter table public.reddit_post enable row level security;
alter table public.pipeline_card enable row level security;
alter table public.mcp_audit_log enable row level security;

-- Escrita pelo usuário: tudo pela company; o insert também exige created_by nulo
-- ou o próprio usuário. No update, autoria e origem não mudam (grants por coluna).
create policy account_select on public.account
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

create policy account_insert on public.account
  for insert to app_user
  with check (
    company_id in (select public.current_company_ids())
    and (created_by is null or created_by = (select public.current_profile_id()))
  );

create policy account_update on public.account
  for update to app_user
  using (company_id in (select public.current_company_ids()))
  with check (company_id in (select public.current_company_ids()));

create policy account_delete on public.account
  for delete to app_user
  using (company_id in (select public.current_company_ids()));

create policy subreddit_select on public.subreddit
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

create policy subreddit_insert on public.subreddit
  for insert to app_user
  with check (
    company_id in (select public.current_company_ids())
    and (created_by is null or created_by = (select public.current_profile_id()))
  );

create policy subreddit_update on public.subreddit
  for update to app_user
  using (company_id in (select public.current_company_ids()))
  with check (company_id in (select public.current_company_ids()));

create policy subreddit_delete on public.subreddit
  for delete to app_user
  using (company_id in (select public.current_company_ids()));

create policy pipeline_card_select on public.pipeline_card
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

create policy pipeline_card_insert on public.pipeline_card
  for insert to app_user
  with check (
    company_id in (select public.current_company_ids())
    and (created_by is null or created_by = (select public.current_profile_id()))
  );

create policy pipeline_card_update on public.pipeline_card
  for update to app_user
  using (company_id in (select public.current_company_ids()))
  with check (company_id in (select public.current_company_ids()));

create policy pipeline_card_delete on public.pipeline_card
  for delete to app_user
  using (company_id in (select public.current_company_ids()));

-- Só worker escreve; usuário lê.
create policy account_snapshot_select on public.account_snapshot
  for select to authenticated, app_user using (company_id in (select public.current_company_ids()));

create policy job_select on public.job
  for select to authenticated, app_user using (company_id in (select public.current_company_ids()));

create policy post_select on public.post
  for select to authenticated, app_user using (company_id in (select public.current_company_ids()));

create policy post_snapshot_select on public.post_snapshot
  for select to authenticated, app_user using (company_id in (select public.current_company_ids()));

create policy post_analysis_select on public.post_analysis
  for select to authenticated, app_user using (company_id in (select public.current_company_ids()));

create policy reddit_post_select on public.reddit_post
  for select to authenticated, app_user using (company_id in (select public.current_company_ids()));

-- Auditoria: escrita pelo servidor MCP com conexão privilegiada.
create policy mcp_audit_log_select on public.mcp_audit_log
  for select to authenticated, app_user using (company_id in (select public.current_company_ids()));

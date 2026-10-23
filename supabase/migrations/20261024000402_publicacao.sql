-- D — Publicação do card (agendar, publicar agora, cancelar).
-- As transições de publish_status são do worker: passam só pelo JobsPort
-- (conexão privilegiada, update condicional). O app_user não recebe grant de
-- update nessas colunas. Só soma.

create type public.card_publish_status as enum ('none', 'scheduled', 'publishing', 'published', 'failed');

alter table public.pipeline_card
  add column publish_status public.card_publish_status not null default 'none',
  add column auto_publish boolean not null default false,
  add column publish_error text,
  add column publish_error_code text,
  add column external_container_id text,
  add column publish_state jsonb not null default '{}'::jsonb,
  add column publish_lease_until timestamptz,
  add column publish_job_id uuid,
  add column publish_requested_by uuid references public.profile (id) on delete set null,
  add column publish_requested_at timestamptz,
  add column published_at timestamptz,
  add column published_external_id text,
  add column published_url text;

alter table public.pipeline_card
  add constraint pipeline_card_publish_job_fkey foreign key (company_id, publish_job_id)
    references public.job (company_id, id) on delete set null (publish_job_id),
  add constraint pipeline_card_scheduled_check
    check (publish_status <> 'scheduled' or (auto_publish and planned_for is not null));

create index pipeline_card_scheduled_idx on public.pipeline_card (planned_for) where publish_status = 'scheduled';
create index pipeline_card_publish_job_id_idx on public.pipeline_card (publish_job_id);
create index pipeline_card_published_at_idx on public.pipeline_card (company_id, published_at) where published_at is not null;

-- Lista única de kinds (a mesma em toda migration que recria o check: B, D e E).
alter table public.job drop constraint job_kind_check;
alter table public.job add constraint job_kind_check
  check (kind in ('ingest_account', 'sync_account', 'analyze_url', 'sync_reddit', 'reanalyze_post', 'sync_profile',
    'research_day', 'voice_guide', 'publish_card', 'collect_comments', 'render_carousel'));

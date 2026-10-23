-- E — Comentários como fonte de ideia. Só Instagram, só contas `own` com
-- conexão oficial (D). O comentário cru fica no mínimo (sem autor em claro) e
-- por 90 dias, visível só aos workers; as perguntas agregadas ficam. Só soma.

create table public.audience_question (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  platform public.platform not null,
  text text not null,
  kind text not null,
  mentions integer not null default 0,
  likes integer not null default 0,
  first_seen timestamptz not null,
  last_seen timestamptz not null,
  examples jsonb not null default '[]'::jsonb,
  post_ids uuid[] not null default '{}',
  status text not null default 'open',
  used_card_id uuid,
  status_changed_at timestamptz,
  status_changed_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint audience_question_company_id_id_key unique (company_id, id),
  constraint audience_question_used_card_fkey foreign key (company_id, used_card_id)
    references public.pipeline_card (company_id, id) on delete set null (used_card_id),
  constraint audience_question_text_check check (char_length(text) between 1 and 300),
  constraint audience_question_kind_check check (kind in ('question', 'request', 'objection', 'praise')),
  constraint audience_question_status_check check (status in ('open', 'used', 'dismissed')),
  constraint audience_question_used_card_check check (used_card_id is null or status = 'used')
);

create index audience_question_list_idx
  on public.audience_question (company_id, status, mentions desc, last_seen desc);
create index audience_question_used_card_id_idx on public.audience_question (used_card_id);

create trigger audience_question_updated_at
  before update on public.audience_question
  for each row execute function public.set_updated_at();

create table public.audience_comment (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  account_id uuid not null,
  platform public.platform not null,
  external_id text not null,
  parent_external_id text,
  media_id text not null,
  post_id uuid,
  text text not null,
  like_count integer not null default 0,
  author_hash text not null,
  commented_at timestamptz not null,
  collected_at timestamptz not null default now(),
  clustered_at timestamptz,
  question_id uuid references public.audience_question (id) on delete set null,

  constraint audience_comment_external_key unique (company_id, platform, external_id),
  constraint audience_comment_account_fkey foreign key (company_id, account_id)
    references public.account (company_id, id) on delete cascade,
  constraint audience_comment_post_fkey foreign key (company_id, post_id)
    references public.post (company_id, id) on delete set null (post_id),
  constraint audience_comment_platform_check check (platform = 'instagram'),
  constraint audience_comment_text_check check (char_length(text) <= 1000)
);

create index audience_comment_unclustered_idx on public.audience_comment (company_id, clustered_at)
  where clustered_at is null;
create index audience_comment_commented_at_idx on public.audience_comment (commented_at);
create index audience_comment_post_id_idx on public.audience_comment (post_id);
create index audience_comment_account_id_idx on public.audience_comment (account_id);
create index audience_comment_question_id_idx on public.audience_comment (question_id);

create table public.comment_media_state (
  account_id uuid not null,
  media_id text not null,
  company_id uuid not null references public.company (id) on delete cascade,
  shortcode text,
  post_id uuid,
  comments_count integer,
  collected_at timestamptz not null default now(),

  primary key (account_id, media_id),
  constraint comment_media_state_account_fkey foreign key (company_id, account_id)
    references public.account (company_id, id) on delete cascade,
  constraint comment_media_state_post_fkey foreign key (company_id, post_id)
    references public.post (company_id, id) on delete set null (post_id)
);

create index comment_media_state_company_id_idx on public.comment_media_state (company_id);
create index comment_media_state_post_id_idx on public.comment_media_state (post_id);

-- Grants: cru e estado só para os workers (conexão privilegiada); perguntas
-- lidas pela company e com status editável pelo app_user.
revoke all on public.audience_comment from anon, authenticated, app_user;
revoke all on public.comment_media_state from anon, authenticated, app_user;
revoke all on public.audience_question from anon, authenticated, app_user;
grant select on public.audience_question to authenticated, app_user;
grant update (status, used_card_id, status_changed_at, status_changed_by) on public.audience_question to app_user;

alter table public.audience_comment enable row level security;
alter table public.comment_media_state enable row level security;
alter table public.audience_question enable row level security;

create policy audience_question_select on public.audience_question
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

create policy audience_question_update on public.audience_question
  for update to app_user
  using (company_id in (select public.current_company_ids()))
  with check (
    company_id in (select public.current_company_ids())
    and (status_changed_by is null or status_changed_by = (select public.current_profile_id()))
  );

-- Um `collect_comments` na fila ou rodando por conta (clique duplo vira o mesmo job).
create unique index job_collect_comments_active_key on public.job (account_id)
  where kind = 'collect_comments' and status in ('queued', 'running');

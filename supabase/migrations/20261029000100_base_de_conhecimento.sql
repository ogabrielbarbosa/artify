-- Base de conhecimento (spec 2026-10-29-base-de-conhecimento-design.md): artigos, PDFs e páginas que
-- a pessoa guarda por link ou enviando o PDF. Cada item é lido uma vez pelo worker `collect_knowledge`.
-- O app_user só cria o pedido e apaga; todo o resto é escrito pelos workers.

create table public.knowledge_item (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  input text not null,
  url text,
  status text not null default 'processing',
  error text,
  duplicate_of_id uuid references public.knowledge_item (id) on delete set null,
  kind text,
  title text,
  authors text[] not null default '{}',
  year integer,
  venue text,
  doi text,
  abstract text,
  content text,
  content_chars integer,
  content_truncated boolean not null default false,
  no_text boolean not null default false,
  file_path text,
  file_bytes bigint,
  content_sha256 text,
  embedding extensions.vector(1536),
  job_id uuid references public.job (id) on delete set null,
  origin public.origin not null,
  origin_detail text,
  created_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),
  processed_at timestamptz,

  constraint knowledge_item_input_check check (input in ('url', 'upload')),
  constraint knowledge_item_status_check check (status in ('processing', 'ready', 'failed')),
  constraint knowledge_item_kind_check check (kind in ('pdf', 'html')),
  constraint knowledge_item_url_check check (input = 'upload' or url is not null),
  constraint knowledge_item_file_path_key unique (file_path)
);

create index knowledge_item_company_idx on public.knowledge_item (company_id, created_at desc);
create unique index knowledge_item_sha_key on public.knowledge_item (company_id, content_sha256) where status = 'ready';
create index knowledge_item_embedding_idx on public.knowledge_item using hnsw (embedding extensions.vector_cosine_ops);

revoke all on public.knowledge_item from anon, authenticated, app_user;
grant select on public.knowledge_item to authenticated, app_user;
grant insert (id, company_id, input, url, file_path, origin, origin_detail, created_by) on public.knowledge_item to app_user;
grant delete on public.knowledge_item to app_user;

alter table public.knowledge_item enable row level security;

create policy knowledge_item_select on public.knowledge_item
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

create policy knowledge_item_insert on public.knowledge_item
  for insert to app_user
  with check (
    company_id in (select public.current_company_ids())
    and status = 'processing'
    and (created_by is null or created_by = (select public.current_profile_id()))
  );

create policy knowledge_item_delete on public.knowledge_item
  for delete to app_user
  using (company_id in (select public.current_company_ids()));

-- Lixeira: apagar o item joga o arquivo aqui; a rotina `card_media_cleanup` apaga o objeto do Storage.
create table public.knowledge_file_trash (
  path text primary key,
  purge_after timestamptz not null default now() + interval '2 hours'
);
revoke all on public.knowledge_file_trash from anon, authenticated, app_user;
alter table public.knowledge_file_trash enable row level security;
create index knowledge_file_trash_purge_idx on public.knowledge_file_trash (purge_after);

create function public.knowledge_item_trash_file()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.file_path is not null then
    insert into public.knowledge_file_trash (path, purge_after) values (old.file_path, now() + interval '2 hours')
    on conflict (path) do update set purge_after = greatest(public.knowledge_file_trash.purge_after, excluded.purge_after);
  end if;
  return old;
end;
$$;
revoke all on function public.knowledge_item_trash_file() from public, anon, authenticated, app_user;

create trigger knowledge_item_trash_file
  after delete on public.knowledge_item
  for each row execute function public.knowledge_item_trash_file();

-- Busca por significado nos itens prontos da company (lê como o chamador).
create function public.search_knowledge(
  p_company_id uuid,
  p_embedding extensions.vector(1536),
  p_limit int
)
returns table (item_id uuid, similarity double precision)
language sql
stable
security invoker
set search_path = ''
as $$
  select k.id as item_id, 1 - (k.embedding operator(extensions.<=>) p_embedding) as similarity
  from public.knowledge_item k
  where k.company_id = p_company_id
    and k.status = 'ready'
    and k.embedding is not null
  order by k.embedding operator(extensions.<=>) p_embedding, k.id
  limit p_limit;
$$;
revoke all on function public.search_knowledge(uuid, extensions.vector, int) from public, anon, authenticated, app_user;
grant execute on function public.search_knowledge(uuid, extensions.vector, int) to authenticated, app_user;

alter table public.job drop constraint job_kind_check;
alter table public.job add constraint job_kind_check
  check (kind in ('ingest_account', 'sync_account', 'analyze_url', 'sync_reddit', 'reanalyze_post', 'sync_profile',
    'research_day', 'voice_guide', 'publish_card', 'collect_comments', 'render_carousel', 'collect_knowledge'));

-- Bucket privado: upload do PDF por URL assinada da api; o worker grava e lê com a service role.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('knowledge-files', 'knowledge-files', false, 52428800, array['application/pdf', 'text/html'])
on conflict (id) do nothing;

-- D — Mídia do card (vídeo, imagens, PDF) no bucket privado `card-media`.
-- O navegador sobe direto ao Storage com URL assinada pela api; a linha nasce
-- `pending` e vira `ready` depois de a api conferir tamanho e tipo. Limite de
-- 50 MB (Supabase Free): vídeo maior é comprimido no navegador. Só soma.

create type public.card_media_kind as enum ('video', 'image', 'document');

create table public.card_media (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  card_id uuid not null,
  kind public.card_media_kind not null,
  path text not null,
  mime text not null,
  bytes bigint not null,
  width integer,
  height integer,
  duration_seconds numeric,
  position smallint not null default 0,
  status text not null default 'pending',
  origin public.origin not null,
  origin_detail text,
  created_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),

  constraint card_media_path_key unique (path),
  constraint card_media_company_id_id_key unique (company_id, id),
  constraint card_media_card_fkey foreign key (company_id, card_id)
    references public.pipeline_card (company_id, id) on delete cascade,
  constraint card_media_mime_check
    check (mime in ('video/mp4', 'video/quicktime', 'image/jpeg', 'image/png', 'application/pdf')),
  constraint card_media_bytes_check check (bytes > 0),
  constraint card_media_status_check check (status in ('pending', 'ready'))
);

create index card_media_card_position_idx on public.card_media (card_id, position);
create index card_media_pending_idx on public.card_media (created_at) where status = 'pending';

revoke all on public.card_media from anon, authenticated, app_user;
grant select on public.card_media to authenticated, app_user;
grant insert, delete on public.card_media to app_user;
grant update (position, status, bytes, width, height, duration_seconds) on public.card_media to app_user;

alter table public.card_media enable row level security;

create policy card_media_select on public.card_media
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

create policy card_media_insert on public.card_media
  for insert to app_user
  with check (
    company_id in (select public.current_company_ids())
    and (created_by is null or created_by = (select public.current_profile_id()))
  );

create policy card_media_update on public.card_media
  for update to app_user
  using (company_id in (select public.current_company_ids()))
  with check (company_id in (select public.current_company_ids()));

create policy card_media_delete on public.card_media
  for delete to app_user
  using (company_id in (select public.current_company_ids()));

-- Lixeira: o objeto do Storage sai mesmo quando a linha some por cascade
-- (card ou company apagados). Só a rotina card_media_cleanup lê e apaga.
create table public.card_media_trash (
  path text primary key,
  deleted_at timestamptz not null default now()
);
revoke all on public.card_media_trash from anon, authenticated, app_user;
alter table public.card_media_trash enable row level security;

create function public.card_media_to_trash()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.card_media_trash (path) values (old.path) on conflict (path) do nothing;
  return old;
end;
$$;
revoke all on function public.card_media_to_trash() from public, anon, authenticated, app_user;

create trigger card_media_to_trash
  after delete on public.card_media
  for each row execute function public.card_media_to_trash();

-- Bucket privado; escrita só pela service role (packages/jobs assina os uploads e apaga).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('card-media', 'card-media', false, 52428800,
  array['video/mp4', 'video/quicktime', 'image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do nothing;

-- Leitura (pré-visualização no web com URL assinada pelo próprio usuário).
create policy card_media_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'card-media'
    and (storage.foldername(name))[1] in (select c::text from public.current_company_ids() as c)
  );

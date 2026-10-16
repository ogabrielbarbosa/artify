-- Perfil da conta: bio, verificado, foto no Storage e o job sync_profile.
-- As colunas novas são do worker (vêm da coleta): sem grant de update ao app_user.

alter table public.account
  add column bio text,
  add column external_url text,
  add column is_verified boolean not null default false,
  add column is_business boolean not null default false,
  add column category text,
  add column avatar_path text,
  add column avatar_source_id text;

alter table public.account_snapshot
  add column display_name text,
  add column bio text,
  add column external_url text,
  add column is_verified boolean not null default false,
  add column is_business boolean not null default false,
  add column category text,
  add column avatar_path text;

alter table public.job drop constraint job_kind_check;
alter table public.job add constraint job_kind_check
  check (kind in ('ingest_account', 'sync_account', 'analyze_url', 'sync_reddit', 'reanalyze_post', 'sync_profile'));

-- Fotos de perfil: bucket público, só imagem, até 5 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

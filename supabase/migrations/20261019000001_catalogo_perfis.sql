-- Catálogo global de perfis: uma linha por perfil de rede social, sem company_id.
-- Toda account (own, rival, reference; de qualquer company) aponta para a sua.
-- O catálogo só cresce: a linha fica quando a conta ou a company somem.
-- RLS ligada sem policy e sem grant: só o banco (trigger) e os workers leem e escrevem.

create table public.social_profile (
  id uuid primary key default gen_random_uuid(),
  platform public.platform not null,
  handle text not null,
  external_id text,
  display_name text,
  avatar_path text,
  followers integer,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (platform, handle)
);

create unique index social_profile_external_id on public.social_profile (platform, external_id)
  where external_id is not null;

alter table public.social_profile enable row level security;
revoke all on public.social_profile from public, anon, authenticated, app_user;

-- Sem grant de update ao app_user: só o trigger e o worker escrevem.
alter table public.account
  add column social_profile_id uuid references public.social_profile (id) on delete set null;

create index account_social_profile_id on public.account (social_profile_id);

-- ---------------------------------------------------------------------------
-- Backfill (antes do trigger). Um perfil por (platform, coalesce(external_id, handle)),
-- com external_id vazio ('') tratado como nulo e os dados da conta sincronizada
-- mais recentemente do grupo. Os grupos com external_id entram primeiro: se um
-- grupo sem external_id cair no mesmo (platform, handle), ele é absorvido pelo
-- com external_id.
-- ---------------------------------------------------------------------------
with ranked as (
  select
    a.platform, a.handle, nullif(a.external_id, '') as external_id, a.display_name, a.avatar_path,
    row_number() over (
      partition by a.platform, nullif(a.external_id, '') is not null, coalesce(nullif(a.external_id, ''), a.handle)
      order by a.last_synced_at desc nulls last, a.created_at desc
    ) as rn
  from public.account a
)
insert into public.social_profile (platform, handle, external_id, display_name, avatar_path)
select platform, handle, external_id, display_name, avatar_path
from ranked
where rn = 1
order by (external_id is null), handle
on conflict (platform, handle) do nothing;

update public.account a
set social_profile_id = coalesce(
  (select sp.id from public.social_profile sp
    where sp.platform = a.platform and sp.external_id = nullif(a.external_id, '')),
  (select sp.id from public.social_profile sp
    where sp.platform = a.platform and sp.handle = a.handle)
);

-- ---------------------------------------------------------------------------
-- Trigger: toda account nova (ou com handle/rede trocados) liga ao perfil do
-- catálogo, criando a linha se faltar. Cobre web, MCP, onboarding e análise
-- por link sem mexer no core.
-- ---------------------------------------------------------------------------
create function public.link_social_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.social_profile (platform, handle)
  values (new.platform, new.handle)
  on conflict (platform, handle) do update set last_seen_at = now()
  returning id into new.social_profile_id;
  return new;
end;
$$;

revoke execute on function public.link_social_profile() from public, anon, authenticated, app_user;

create trigger account_link_social_profile
  before insert or update of handle, platform on public.account
  for each row execute function public.link_social_profile();

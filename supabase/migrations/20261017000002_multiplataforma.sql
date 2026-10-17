-- Multiplataforma (2/2): creator (a pessoa), contas por rede, platform_data e
-- card por rede.

create type public.creator_kind as enum ('own', 'rival');

-- ---------------------------------------------------------------------------
-- creator: a pessoa; cada conta (rede) pertence a um creator.
-- ---------------------------------------------------------------------------

create table public.creator (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  kind public.creator_kind not null,
  display_name text not null,
  notes text,
  origin public.origin not null,
  origin_detail text,
  created_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id)
);

-- No máximo um creator próprio por company.
create unique index creator_one_own_per_company on public.creator (company_id) where kind = 'own';

create trigger creator_set_updated_at
  before update on public.creator
  for each row execute function public.set_updated_at();

revoke all on public.creator from anon, authenticated, app_user;
grant select on public.creator to authenticated, app_user;
grant insert, delete on public.creator to app_user;
grant update (display_name, notes, updated_at) on public.creator to app_user;

alter table public.creator enable row level security;

create policy creator_select on public.creator
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

create policy creator_insert on public.creator
  for insert to app_user
  with check (
    company_id in (select public.current_company_ids())
    and (created_by is null or created_by = (select public.current_profile_id()))
  );

create policy creator_update on public.creator
  for update to app_user
  using (company_id in (select public.current_company_ids()))
  with check (company_id in (select public.current_company_ids()));

create policy creator_delete on public.creator
  for delete to app_user
  using (company_id in (select public.current_company_ids()));

-- ---------------------------------------------------------------------------
-- Colunas novas (ainda sem constraints)
-- ---------------------------------------------------------------------------

alter table public.account
  add column creator_id uuid,
  add column platform_data jsonb not null default '{}';

alter table public.account_snapshot add column platform_data jsonb not null default '{}';
alter table public.post add column platform_data jsonb not null default '{}';

-- FK composta, como no resto do domínio: a conta nunca aponta para creator de outra company.
alter table public.account
  add constraint account_creator_fk foreign key (company_id, creator_id)
  references public.creator (company_id, id) on delete cascade;

create index account_creator_id_idx on public.account (creator_id);

-- ---------------------------------------------------------------------------
-- Backfill: cada conta own/rival vira um creator (id = account.id).
-- Idempotente: só contas own/rival sem creator.
-- ---------------------------------------------------------------------------

create function public._backfill_creators()
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.creator (id, company_id, kind, display_name, origin, origin_detail, created_by, created_at)
  select a.id, a.company_id, a.kind::text::public.creator_kind, coalesce(a.display_name, a.handle),
         a.origin, a.origin_detail, a.created_by, a.created_at
  from public.account a
  where a.kind <> 'reference' and a.creator_id is null
  on conflict (id) do nothing;

  update public.account set creator_id = id where kind <> 'reference' and creator_id is null;
$$;

revoke all on function public._backfill_creators() from public, anon, authenticated, app_user;

select public._backfill_creators();

-- ---------------------------------------------------------------------------
-- Regras da conta
-- ---------------------------------------------------------------------------

alter table public.account add constraint account_creator_required
  check ((kind = 'reference') = (creator_id is null));

create function public.account_kind_matches_creator()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  creator_kind public.creator_kind;
begin
  if new.creator_id is null then
    return new;
  end if;
  select c.kind into creator_kind from public.creator c
    where c.id = new.creator_id and c.company_id = new.company_id;
  if creator_kind is null or creator_kind::text is distinct from new.kind::text then
    raise exception 'account_kind_matches_creator: kind da conta (%) difere do creator', new.kind;
  end if;
  return new;
end;
$$;

revoke all on function public.account_kind_matches_creator() from public, anon, authenticated, app_user;

create trigger account_kind_matches_creator
  before insert or update of kind, creator_id on public.account
  for each row execute function public.account_kind_matches_creator();

drop index public.account_one_own_per_company;
create unique index account_one_own_per_platform on public.account (company_id, platform) where kind = 'own';
create unique index account_one_per_creator_platform on public.account (creator_id, platform);

grant update (creator_id, kind) on public.account to app_user;

-- ---------------------------------------------------------------------------
-- Card por rede
-- ---------------------------------------------------------------------------

alter table public.pipeline_card
  add column platform public.platform,
  add column sibling_group_id uuid;

update public.pipeline_card set platform = 'instagram';

-- Default 'instagram' como em account/post: o código que ainda não conhece a rede segue valendo.
alter table public.pipeline_card
  alter column platform set default 'instagram',
  alter column platform set not null;

alter table public.pipeline_card add constraint pipeline_card_format_by_platform check (
  (platform = 'instagram' and format::text in ('reel', 'carousel'))
  or (platform = 'linkedin' and format::text in ('text', 'image', 'document', 'video'))
);

create index pipeline_card_sibling_group_id_idx on public.pipeline_card (sibling_group_id);

grant update (platform, sibling_group_id) on public.pipeline_card to app_user;

-- ---------------------------------------------------------------------------
-- Tipo de mídia do post, por rede e formato.
-- ---------------------------------------------------------------------------

create function public.post_media_kind(p_platform public.platform, p_format public.post_format)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_format::text in ('reel', 'video') then 'video'
    when p_format::text in ('carousel', 'image', 'document') then 'slides'
    else 'text'
  end;
$$;

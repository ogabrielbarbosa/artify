-- Tenancy: profile, company, company_user, admin_access_log, funções de acesso,
-- trigger de cadastro e RLS. Toda tabela de domínio depois usa current_company_ids().
--
-- Papéis: `authenticated` (PostgREST/web/Realtime) só lê; `app_user` é o papel que
-- o `core` assume em `withUser` (mesmas claims do JWT) e é o único que escreve
-- como usuário. Workers usam a conexão privilegiada. Coluna nova editável pelo
-- usuário precisa de `grant update (col) ... to app_user`.

create extension if not exists vector with schema extensions;

-- Papel é global ao cluster: sobrevive a `db reset`, por isso a criação é idempotente.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_user') then
    create role app_user nologin noinherit;
  end if;
end;
$$;
-- Só quem conecta como postgres (api, mcp) faz `set role app_user`; o authenticator
-- do PostgREST não é membro, então um JWT com role app_user é recusado.
grant app_user to postgres;
grant usage on schema public, extensions to app_user;

-- anon não tem acesso a nada em public, nem ao que for criado depois.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke all on functions from anon;
-- O default do Supabase dá a authenticated arwdDxtm em toda tabela nova de public.
-- TRUNCATE ignora a RLS; REFERENCES e TRIGGER também não são para o app.
alter default privileges in schema public revoke truncate, references, trigger on tables from authenticated, anon, app_user;
-- authenticated só lê: escrita de usuário é do app_user, com grant explícito.
alter default privileges in schema public revoke insert, update, delete on tables from authenticated;
-- Funções nascem executáveis por PUBLIC (default global, não por schema), o que
-- deixaria anon executá-las; quem precisa recebe grant explícito ou o default do
-- Supabase para authenticated.
alter default privileges revoke execute on functions from public;

create type public.company_role as enum ('owner', 'admin', 'member');

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------

create table public.profile (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  name text,
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.company (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  niche text,
  created_at timestamptz not null default now()
);

create table public.company_user (
  company_id uuid not null references public.company (id) on delete cascade,
  profile_id uuid not null references public.profile (id) on delete cascade,
  role public.company_role not null,
  created_at timestamptz not null default now(),
  primary key (company_id, profile_id)
);

create index company_user_profile_id_idx on public.company_user (profile_id);

-- admin_profile_id vira null se o admin for apagado: o registro de acesso fica.
create table public.admin_access_log (
  id uuid primary key default gen_random_uuid(),
  admin_profile_id uuid references public.profile (id) on delete set null,
  company_id uuid not null references public.company (id) on delete cascade,
  action text not null,
  created_at timestamptz not null default now()
);

create index admin_access_log_company_id_idx on public.admin_access_log (company_id);

-- ---------------------------------------------------------------------------
-- Funções de acesso (security definer, search_path vazio)
-- ---------------------------------------------------------------------------

-- auth.uid() para as policies. O app_user não tem usage no schema auth (dono é o
-- supabase_admin, e o postgres não pode conceder), então as policies chamam este
-- wrapper, que roda como dono e lê as mesmas claims da transação.
create function public.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid();
$$;

create function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_platform_admin from public.profile p where p.id = auth.uid()),
    false
  );
$$;

create function public.current_company_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id from public.company c where public.is_platform_admin()
  union
  select cu.company_id from public.company_user cu where cu.profile_id = auth.uid();
$$;

create function public.log_admin_access(p_company_id uuid, p_action text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'log_admin_access: apenas platform admin'
      using errcode = '42501';
  end if;
  insert into public.admin_access_log (admin_profile_id, company_id, action)
  values (auth.uid(), p_company_id, p_action);
end;
$$;

-- ---------------------------------------------------------------------------
-- Cadastro: auth.users -> profile + company + owner, na mesma transação
-- ---------------------------------------------------------------------------

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid;
begin
  insert into public.profile (id, email, name)
  values (new.id, new.email, nullif(btrim(new.raw_user_meta_data ->> 'name'), ''));

  insert into public.company (name)
  values (
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'company_name'), ''),
      nullif(split_part(new.email, '@', 1), ''),
      'Minha company'
    )
  )
  returning id into v_company_id;

  insert into public.company_user (company_id, profile_id, role)
  values (v_company_id, new.id, 'owner');

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Grants: authenticated lê, app_user lê e escreve o que é do usuário, anon nada
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated, app_user;
revoke all on all functions in schema public from public, anon, authenticated, app_user;

grant select on public.profile, public.company, public.company_user, public.admin_access_log
  to authenticated, app_user;

grant update (name) on public.profile to app_user;
grant update (name, niche) on public.company to app_user;

grant execute on function public.current_profile_id() to authenticated, app_user;
grant execute on function public.is_platform_admin() to authenticated, app_user;
grant execute on function public.current_company_ids() to authenticated, app_user;
-- Grava auditoria: só o core (app_user).
grant execute on function public.log_admin_access(uuid, text) to app_user;
-- handle_new_user só roda como trigger.

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.profile enable row level security;
alter table public.company enable row level security;
alter table public.company_user enable row level security;
alter table public.admin_access_log enable row level security;

create policy profile_select on public.profile
  for select to authenticated, app_user
  using (id = (select public.current_profile_id()) or (select public.is_platform_admin()));

create policy profile_update_self on public.profile
  for update to app_user
  using (id = (select public.current_profile_id()))
  with check (id = (select public.current_profile_id()));

create policy company_select on public.company
  for select to authenticated, app_user
  using (id in (select public.current_company_ids()));

create policy company_update on public.company
  for update to app_user
  using (
    (select public.is_platform_admin())
    or exists (
      select 1 from public.company_user cu
      where cu.company_id = company.id
        and cu.profile_id = (select public.current_profile_id())
        and cu.role in ('owner', 'admin')
    )
  )
  with check (
    (select public.is_platform_admin())
    or exists (
      select 1 from public.company_user cu
      where cu.company_id = company.id
        and cu.profile_id = (select public.current_profile_id())
        and cu.role in ('owner', 'admin')
    )
  );

-- Sem policy de insert/update/delete: membros só mudam no MVP via conexão privilegiada.
create policy company_user_select on public.company_user
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

-- Escrita só via log_admin_access().
create policy admin_access_log_select on public.admin_access_log
  for select to authenticated, app_user
  using ((select public.is_platform_admin()));

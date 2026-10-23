-- D — Conexão oficial (Instagram API with Instagram Login e LinkedIn OAuth).
-- Uma conexão por company e rede, ligada à conta `own`. O token é cifrado
-- (AES-256-GCM) por packages/jobs; só a conexão privilegiada escreve e lê o
-- segredo. authenticated/app_user leem só as colunas sem segredo (grant por
-- coluna) e a view platform_connection_public. Só soma.

create table public.platform_connection (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  platform public.platform not null,
  account_id uuid not null,
  external_user_id text not null,
  app_scoped_user_id text,
  username text,
  display_name text,
  scopes text[] not null default '{}',
  token_ciphertext text,
  token_key_id text,
  refresh_token_ciphertext text,
  expires_at timestamptz,
  refresh_expires_at timestamptz,
  last_refreshed_at timestamptz,
  status text not null default 'active',
  revoked_reason text,
  last_error text,
  last_error_at timestamptz,
  revoked_at timestamptz,
  connected_by uuid references public.profile (id) on delete set null,
  connected_at timestamptz not null default now(),
  origin public.origin not null,
  origin_detail text,
  created_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint platform_connection_company_platform_key unique (company_id, platform),
  constraint platform_connection_company_id_id_key unique (company_id, id),
  constraint platform_connection_account_fkey foreign key (company_id, account_id)
    references public.account (company_id, id) on delete cascade,
  constraint platform_connection_status_check check (status in ('active', 'expired', 'revoked', 'error')),
  constraint platform_connection_revoked_reason_check
    check (revoked_reason in ('user', 'provider', 'data_deletion'))
);

create index platform_connection_status_expires_idx on public.platform_connection (status, expires_at);
create index platform_connection_app_scoped_idx on public.platform_connection (platform, app_scoped_user_id);
create index platform_connection_account_id_idx on public.platform_connection (account_id);
create index platform_connection_external_user_idx on public.platform_connection (platform, external_user_id);

create trigger platform_connection_set_updated_at
  before update on public.platform_connection
  for each row execute function public.set_updated_at();

revoke all on public.platform_connection from anon, authenticated, app_user;
-- Só as colunas sem segredo; token_ciphertext, refresh_token_ciphertext e token_key_id ficam fora.
grant select (id, company_id, platform, account_id, external_user_id, username, display_name,
  scopes, expires_at, refresh_expires_at, last_refreshed_at, status, revoked_reason, last_error,
  last_error_at, revoked_at, connected_by, connected_at, created_at, updated_at)
  on public.platform_connection to authenticated, app_user;

alter table public.platform_connection enable row level security;
create policy platform_connection_select on public.platform_connection
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));
-- Sem insert/update/delete para ninguém além da conexão privilegiada (packages/jobs).

create view public.platform_connection_public with (security_invoker = true) as
select
  pc.id,
  pc.company_id,
  pc.platform,
  pc.account_id,
  pc.external_user_id,
  pc.username,
  pc.display_name,
  pc.scopes,
  case when pc.status = 'active' and pc.expires_at is not null and pc.expires_at <= now() then 'expired'
       else pc.status end as status,
  pc.expires_at,
  pc.last_refreshed_at,
  pc.last_error,
  pc.last_error_at,
  (pc.status = 'active' and pc.expires_at is not null and pc.expires_at > now()
    and pc.expires_at < now() + interval '7 days') as expiring_soon,
  (pc.status = 'active' and (pc.expires_at is null or pc.expires_at > now())
    and ((pc.platform = 'instagram' and 'instagram_business_content_publish' = any (pc.scopes))
      or (pc.platform = 'linkedin' and 'w_member_social' = any (pc.scopes)))) as can_publish,
  (pc.platform = 'instagram' and pc.status = 'active' and (pc.expires_at is null or pc.expires_at > now())
    and 'instagram_business_manage_insights' = any (pc.scopes)) as can_read_insights,
  (pc.platform = 'instagram' and pc.status = 'active' and (pc.expires_at is null or pc.expires_at > now())
    and 'instagram_business_manage_comments' = any (pc.scopes)) as can_manage_comments,
  pc.connected_by,
  p.name as connected_by_name,
  pc.connected_at,
  pc.updated_at
from public.platform_connection pc
left join public.profile p on p.id = pc.connected_by;

revoke all on public.platform_connection_public from anon, authenticated, app_user;
grant select on public.platform_connection_public to authenticated, app_user;

-- LinkedIn só com o botão (spec 2026-10-25-linkedin-so-oauth-design.md). O OIDC não devolve o
-- endereço do perfil: a conexão do LinkedIn nasce sem conta (account_id nulo) e o worker
-- match_linkedin_profile acha o perfil pela foto. Só soma.

alter table public.platform_connection alter column account_id drop not null;

alter table public.platform_connection
  add column picture_url text,
  add column profile_status text,
  add column profile_candidates jsonb,
  add constraint platform_connection_account_required check (account_id is not null or platform = 'linkedin'),
  add constraint platform_connection_profile_status_check
    check (profile_status in ('searching', 'matched', 'needs_confirmation'));

grant select (picture_url, profile_status, profile_candidates) on public.platform_connection to authenticated, app_user;

-- Colunas novas no fim (create or replace view só aceita acrescentar).
create or replace view public.platform_connection_public with (security_invoker = true) as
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
  pc.updated_at,
  pc.picture_url,
  pc.profile_status,
  pc.profile_candidates
from public.platform_connection pc
left join public.profile p on p.id = pc.connected_by;

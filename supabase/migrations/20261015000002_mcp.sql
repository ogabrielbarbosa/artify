-- Auditoria do MCP: cada tools/call grava uma linha (nunca os argumentos).
-- A gravação é do apps/mcp, como o usuário (app_user): só para si e para uma
-- company em que ele está. Leitura continua como antes; update/delete não.

alter table public.mcp_audit_log
  add column duration_ms int,
  add column error_code text;

grant insert on public.mcp_audit_log to app_user;

create policy mcp_audit_log_insert on public.mcp_audit_log
  for insert to app_user
  with check (
    profile_id = (select public.current_profile_id())
    and company_id in (select public.current_company_ids())
  );

-- Limite de coletas por minuto: conta os jobs do usuário recém-criados.
create index job_created_by_created_at_idx on public.job (created_by, created_at);

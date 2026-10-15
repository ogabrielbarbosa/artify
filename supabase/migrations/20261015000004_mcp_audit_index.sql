-- Histórico de uso por app conectado (Ajustes → Apps conectados): as consultas
-- filtram por usuário e cliente OAuth e ordenam pela data.
create index mcp_audit_log_profile_client_created_idx
  on public.mcp_audit_log (profile_id, client_id, created_at);

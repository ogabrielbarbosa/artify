-- A — Ciclo de aprendizado (spec 2026-10-23-a-ciclo-de-aprendizado-design.md).
-- Só soma: código antigo ignora a coluna e o índice.

-- Brief automático: impressão digital dos posts que o geraram (só os workers gravam;
-- o insert do core não envia a coluna, e app_user não tem update nela).
alter table public.content_brief add column input_fingerprint text;

-- Card parado: get_workspace procura por company e updated_at nas colunas abertas.
create index pipeline_card_open_updated_idx
  on public.pipeline_card (company_id, updated_at)
  where status in ('idea', 'script', 'ready');

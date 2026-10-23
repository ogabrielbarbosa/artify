-- D — correções de segurança (revisão de 2026-10-23). Só soma.
--
-- 1. Lixeira da mídia com prazo: o objeto sai do Storage só depois que a URL de
--    upload assinada (2 h) venceu. Assim, um upload recusado (ou uma linha
--    `pending` apagada) que o navegador reenvia pela URL ainda válida também é
--    apagado na rodada seguinte, em vez de ficar órfão no bucket.
alter table public.card_media_trash
  add column purge_after timestamptz not null default (now() + interval '2 hours');

create or replace function public.card_media_to_trash()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.card_media_trash (path, purge_after) values (old.path, now() + interval '2 hours')
  on conflict (path) do update set purge_after = greatest(public.card_media_trash.purge_after, excluded.purge_after);
  return old;
end;
$$;
revoke all on function public.card_media_to_trash() from public, anon, authenticated, app_user;

create index card_media_trash_purge_idx on public.card_media_trash (purge_after);

-- 2. Pedidos de exclusão de dados da Meta: o código de confirmação e o status
--    ficam guardados para a URL de status responder. Sem grants: só a api,
--    pela conexão privilegiada, lê e escreve.
create table public.data_deletion_request (
  confirmation_code text primary key,
  platform public.platform not null,
  connections integer not null default 0,
  status text not null default 'completed',
  requested_at timestamptz not null default now(),
  completed_at timestamptz,

  constraint data_deletion_request_status_check check (status in ('pending', 'completed'))
);
revoke all on public.data_deletion_request from anon, authenticated, app_user;
alter table public.data_deletion_request enable row level security;

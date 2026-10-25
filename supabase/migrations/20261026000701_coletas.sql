-- I — coletas: cancelar (cooperativo) e itens brutos de cada coleta de posts.
-- Spec: docs/superpowers/specs/2026-10-24-i-coletas-detalhe-e-cancelar-design.md

-- Quem cancelou e quando ---------------------------------------------------------
alter table public.job
  add column canceled_at timestamptz,
  add column canceled_by uuid references public.profile (id) on delete set null;

-- Progresso: job cancelado congela (não soma nem muda de status). O resto segue
-- como em 20261014000001_coleta.sql. Devolve nulo se o job não existe ou foi cancelado.
create or replace function public.increment_job_progress(p_job_id uuid)
returns public.job
language sql
set search_path = public
as $$
  update public.job
  set progress = progress + 1,
      status = case
        when status in ('queued', 'running') and total is not null and progress + 1 >= total
          then 'succeeded'::public.job_status
        when status = 'queued' then 'running'::public.job_status
        else status
      end,
      started_at = case
        when status in ('queued', 'running') then coalesce(started_at, now())
        else started_at
      end,
      finished_at = case
        when status in ('queued', 'running') and total is not null and progress + 1 >= total
          then now()
        else finished_at
      end
  where id = p_job_id and status <> 'canceled'
  returning *;
$$;

revoke execute on function public.increment_job_progress(uuid) from public, anon, authenticated, app_user;

-- Cancela um job na fila ou rodando; nulo se já fechou. Só packages/jobs chama
-- (conexão privilegiada); o pg-boss é cancelado à parte, pelo worker.
create function public.cancel_job(p_job_id uuid, p_profile uuid)
returns public.job
language sql
set search_path = public
as $$
  update public.job
  set status = 'canceled',
      canceled_at = now(),
      canceled_by = p_profile,
      finished_at = now()
  where id = p_job_id and status in ('queued', 'running')
  returning *;
$$;

revoke execute on function public.cancel_job(uuid, uuid) from public, anon, authenticated, app_user;

-- Itens da coleta ---------------------------------------------------------------
-- Um por item que a rede devolveu, com o bruto e o destino. Só os workers gravam;
-- a análise de cada post não mora aqui (a tela junta `post.analysis_status`).
create table public.job_item (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  job_id uuid not null,
  position int not null,
  external_id text,
  post_id uuid,
  fate text not null,
  raw jsonb not null,
  source text not null,
  created_at timestamptz not null default now(),

  constraint job_item_job_fkey foreign key (company_id, job_id)
    references public.job (company_id, id) on delete cascade,
  constraint job_item_post_fkey foreign key (company_id, post_id)
    references public.post (company_id, id) on delete set null (post_id),
  constraint job_item_fate_check check (fate in ('new', 'existing', 'skipped_old', 'skipped_pinned')),
  constraint job_item_source_check check (source in ('apify', 'official'))
);

create index job_item_job_idx on public.job_item (job_id, position);
create index job_item_created_idx on public.job_item (created_at);
create index job_item_post_id_idx on public.job_item (post_id);

revoke all on public.job_item from anon, authenticated, app_user;
grant select on public.job_item to authenticated, app_user;

alter table public.job_item enable row level security;

create policy job_item_select on public.job_item
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

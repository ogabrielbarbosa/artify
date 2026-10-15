-- Coleta: realtime de job/post, progresso atômico de job, normalização de
-- handle/subreddit e endurecimento dos default privileges.

-- ---------------------------------------------------------------------------
-- Realtime: o web acompanha jobs e posts novos (RLS continua valendo).
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table public.job, public.post;

-- ---------------------------------------------------------------------------
-- Progresso atômico de job
-- ---------------------------------------------------------------------------

-- Um único UPDATE: o lock da linha serializa chamadas concorrentes, e em READ
-- COMMITTED cada uma reavalia sobre o valor já incrementado, então só a que
-- alcança `total` fecha o job. Só mexe no status de job queued/running; com
-- `total` nulo conta sem fechar. Devolve nulo se o job não existe.
create function public.increment_job_progress(p_job_id uuid)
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
  where id = p_job_id
  returning *;
$$;

-- Só packages/jobs (conexão privilegiada) chama. Nem o default do Supabase
-- (que dá execute a anon/authenticated/service_role) nem app_user.
revoke execute on function public.increment_job_progress(uuid) from public, anon, authenticated, app_user;

-- ---------------------------------------------------------------------------
-- Normalização: o worker e a UI gravam handle/subreddit já canônicos.
-- ---------------------------------------------------------------------------

alter table public.account
  add constraint account_handle_normalized check (handle = lower(handle) and handle !~ '^@');
alter table public.subreddit
  add constraint subreddit_name_normalized check (name = lower(name) and name !~ '^/?r/');

-- ---------------------------------------------------------------------------
-- Default privileges: MAINTAIN (PG17) e sequências.
-- ---------------------------------------------------------------------------

alter default privileges in schema public revoke maintain on tables from authenticated, anon, app_user;
alter default privileges in schema public revoke all on sequences from authenticated, anon, app_user;

-- O default do Supabase já deu MAINTAIN nas tabelas existentes.
revoke maintain on all tables in schema public from authenticated, anon, app_user;

-- Métricas oficiais do Instagram (C2). O job official_insights (packages/jobs,
-- conexão privilegiada) grava post_snapshot/account_snapshot com
-- source = 'official' para a conta own de Instagram conectada; o Apify segue
-- gravando com source = 'apify' (séries só crescem, as duas fontes lado a lado).
-- Só soma: nenhuma coluna existente muda e nenhum grant de escrita é criado
-- (authenticated/app_user já leem as duas tabelas; as colunas novas vêm junto).

alter table public.post_snapshot
  add column source text not null default 'apify',
  add column reach int,
  add column saves int,
  add column reposts int,
  add column follows int,
  add column profile_visits int,
  add column avg_watch_ms int,
  add column total_watch_ms bigint,
  add column skip_rate numeric,
  add constraint post_snapshot_source_check check (source in ('apify', 'official'));

alter table public.account_snapshot
  add column source text not null default 'apify',
  add constraint account_snapshot_source_check check (source in ('apify', 'official'));

-- Última vez que o oficial gravou as métricas do post: por 72 h o sync do Apify
-- não as sobrescreve (packages/jobs/src/store/posts.ts).
alter table public.post add column official_metrics_at timestamptz;

create index post_snapshot_official_idx
  on public.post_snapshot (post_id, captured_at desc)
  where source = 'official';

-- O snapshot oficial mais recente de cada post. Contrato que o brief semanal (A) lê.
create view public.post_latest_official with (security_invoker = true) as
select distinct on (s.post_id)
  s.company_id,
  s.post_id,
  s.captured_at,
  s.views,
  s.likes,
  s.comments,
  s.shares,
  s.reach,
  s.saves,
  s.reposts,
  s.follows,
  s.profile_visits,
  s.avg_watch_ms,
  s.total_watch_ms,
  s.skip_rate
from public.post_snapshot s
where s.source = 'official'
order by s.post_id, s.captured_at desc, s.id desc;

revoke all on public.post_latest_official from public, anon;
grant select on public.post_latest_official to authenticated, app_user;

-- Resumo oficial da conta: posts publicados em [p_from, p_to) com snapshot oficial.
-- Sempre uma linha (posts_with_data = 0 sem dado).
create function public.official_summary(p_account_id uuid, p_from timestamptz, p_to timestamptz)
returns table (
  posts_with_data int,
  reach bigint,
  saves bigint,
  shares bigint,
  follows bigint,
  profile_visits bigint,
  median_reach numeric,
  median_avg_watch_ms numeric,
  last_captured_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    count(*)::int,
    sum(o.reach)::bigint,
    sum(o.saves)::bigint,
    sum(o.shares)::bigint,
    sum(o.follows)::bigint,
    sum(o.profile_visits)::bigint,
    (percentile_cont(0.5) within group (order by o.reach))::numeric,
    (percentile_cont(0.5) within group (order by o.avg_watch_ms))::numeric,
    max(o.captured_at)
  from public.post p
  join public.post_latest_official o on o.post_id = p.id
  where p.account_id = p_account_id
    and p.posted_at >= p_from
    and p.posted_at < p_to;
$$;

revoke all on function public.official_summary(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.official_summary(uuid, timestamptz, timestamptz) to authenticated, app_user;

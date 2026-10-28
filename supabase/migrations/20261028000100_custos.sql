-- Custos de IA (Gemini) e Apify: um evento por chamada paga, atribuído à company e ao conteúdo.
-- Spec: docs/superpowers/specs/2026-10-28-custos-design.md
-- Só os workers gravam (conexão privilegiada); só o superadmin lê, pelas funções admin_usage_*.

create table public.usage_event (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  -- Company apagada mantém o custo ("Company apagada").
  company_id uuid references public.company (id) on delete set null,
  provider text not null check (provider in ('gemini', 'apify')),
  operation text not null check (operation in ('structured', 'search', 'embed', 'actor')),
  -- Modelo do Gemini ou actorId do Apify.
  sku text not null,
  input_tokens int not null default 0,
  -- candidates + thoughts: o Gemini cobra os dois como saída.
  output_tokens int not null default 0,
  cached_tokens int not null default 0,
  search_queries int not null default 0,
  -- Apify: `usageTotalUsd` do run. Gemini: nulo (sai de usage_price na leitura).
  cost_usd numeric(12, 6),
  external_id text,
  -- Fila do pg-boss que rodava (nulo = fora de job).
  queue text,
  boss_job_id uuid,
  -- Sem FK: o custo sobrevive ao job, post ou conta apagados.
  job_id uuid,
  post_id uuid,
  account_id uuid,
  -- post_media_kind do post_id no momento do insert (video | slides | text).
  content_kind text
);

create index usage_event_created_idx on public.usage_event (created_at);
create index usage_event_company_created_idx on public.usage_event (company_id, created_at);

alter table public.usage_event enable row level security;
revoke all on public.usage_event from public, anon, authenticated, app_user;

-- Preço por unidade (1 token ou 1 busca), vigente a partir de valid_from. Preço novo = linha nova:
-- o custo é recalculado na leitura, então corrigir o preço não perde o histórico.
create table public.usage_price (
  provider text not null check (provider in ('gemini', 'apify')),
  sku text not null,
  kind text not null check (kind in ('input', 'output', 'cached', 'search')),
  usd_per_unit numeric(18, 12) not null,
  valid_from timestamptz not null,
  primary key (provider, sku, kind, valid_from)
);

alter table public.usage_price enable row level security;
revoke all on public.usage_price from public, anon, authenticated, app_user;

-- Preços do gemini-3.8-flash vieram de fonte secundária em 2026-10-28 (o Gabriel confere em
-- ai.google.dev/pricing): input 0,75/M, output 3,75/M, busca 14/1.000, cache a 10% do input.
insert into public.usage_price (provider, sku, kind, usd_per_unit, valid_from) values
  ('gemini', 'gemini-3.8-flash', 'input', 0.75 / 1e6, '2026-01-01'),
  ('gemini', 'gemini-3.8-flash', 'output', 3.75 / 1e6, '2026-01-01'),
  ('gemini', 'gemini-3.8-flash', 'cached', 0.075 / 1e6, '2026-01-01'),
  ('gemini', 'gemini-3.8-flash', 'search', 14.0 / 1e3, '2026-01-01'),
  ('gemini', 'gemini-embedding-2', 'input', 0.20 / 1e6, '2026-01-01');

-- Preço vigente de (provider, sku, kind) em `at`; nulo se não há.
create function public.usage_unit_price(p_provider text, p_sku text, p_kind text, p_at timestamptz)
returns numeric
language sql
stable
set search_path = ''
as $$
  select p.usd_per_unit from public.usage_price p
  where p.provider = p_provider and p.sku = p_sku and p.kind = p_kind and p.valid_from <= p_at
  order by p.valid_from desc
  limit 1;
$$;

-- Cada evento com o custo final, a categoria de conteúdo e a unidade da média.
create view public.usage_cost with (security_invoker = true) as
select
  e.id,
  e.created_at,
  e.company_id,
  e.provider,
  (timezone('America/Sao_Paulo', e.created_at))::date as day,
  date_trunc('month', timezone('America/Sao_Paulo', e.created_at))::date as month,
  case
    when e.provider = 'apify' then e.cost_usd
    when e.operation = 'embed' then
      e.input_tokens * public.usage_unit_price(e.provider, e.sku, 'input', e.created_at)
    else
      -- Tokens em cache saem do input e pagam o preço de cache. Componente sem uso não exige preço.
      greatest(e.input_tokens - e.cached_tokens, 0)
        * public.usage_unit_price(e.provider, e.sku, 'input', e.created_at)
      + e.output_tokens * public.usage_unit_price(e.provider, e.sku, 'output', e.created_at)
      + case when e.cached_tokens = 0 then 0
          else e.cached_tokens * public.usage_unit_price(e.provider, e.sku, 'cached', e.created_at) end
      + case when e.search_queries = 0 then 0
          else e.search_queries * public.usage_unit_price(e.provider, e.sku, 'search', e.created_at) end
  end as cost_usd,
  case
    when e.queue in ('analyze_post', 'reanalyze_post') then 'post_' || coalesce(e.content_kind, 'text')
    when e.queue in ('ingest_account', 'sync_account', 'sync_profile', 'official_insights') then 'account_collect'
    when e.queue = 'research_day' then 'research'
    when e.queue = 'analyze_url' then 'analyze_url'
    when e.queue = 'voice_guide' then 'voice_guide'
    when e.queue = 'weekly_brief_company' then 'weekly_brief'
    when e.queue = 'collect_comments' then 'comments'
    when e.queue = 'match_linkedin_profile' then 'linkedin_match'
    when e.queue = 'embed_hooks' then 'hook_library'
    else 'other'
  end as category,
  case
    when e.queue in ('analyze_post', 'reanalyze_post') and e.post_id is not null then e.post_id
    else coalesce(e.job_id, e.boss_job_id, e.id)
  end as unit_id
from public.usage_event e;

revoke all on public.usage_cost from public, anon, authenticated, app_user;

-- Meses com gasto, mais novo primeiro. p_company nulo = todas.
create function public.admin_usage_months(p_company uuid default null)
returns table (month date, total_usd numeric, ai_usd numeric, apify_usd numeric, unpriced_events int)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'admin_usage_months: apenas platform admin' using errcode = '42501';
  end if;
  return query
  select c.month,
         coalesce(sum(c.cost_usd), 0),
         coalesce(sum(c.cost_usd) filter (where c.provider = 'gemini'), 0),
         coalesce(sum(c.cost_usd) filter (where c.provider = 'apify'), 0),
         (count(*) filter (where c.cost_usd is null))::int
  from public.usage_cost c
  where p_company is null or c.company_id = p_company
  group by c.month
  order by c.month desc;
end;
$$;

-- Por tipo de conteúdo: unidades, total e média por unidade. p_month nulo = desde o início.
create function public.admin_usage_breakdown(p_month date default null, p_company uuid default null)
returns table (
  category text,
  units int,
  total_usd numeric,
  ai_usd numeric,
  apify_usd numeric,
  avg_usd numeric,
  unpriced_events int
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'admin_usage_breakdown: apenas platform admin' using errcode = '42501';
  end if;
  return query
  select c.category,
         (count(distinct c.unit_id))::int,
         coalesce(sum(c.cost_usd), 0),
         coalesce(sum(c.cost_usd) filter (where c.provider = 'gemini'), 0),
         coalesce(sum(c.cost_usd) filter (where c.provider = 'apify'), 0),
         coalesce(sum(c.cost_usd), 0) / nullif(count(distinct c.unit_id), 0),
         (count(*) filter (where c.cost_usd is null))::int
  from public.usage_cost c
  where (p_month is null or c.month = date_trunc('month', p_month)::date)
    and (p_company is null or c.company_id = p_company)
  group by c.category
  order by 3 desc;
end;
$$;

-- Por company no mês (nulo = desde o início). name nulo = company apagada ou fora de job.
create function public.admin_usage_companies(p_month date default null)
returns table (company_id uuid, name text, total_usd numeric, ai_usd numeric, apify_usd numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'admin_usage_companies: apenas platform admin' using errcode = '42501';
  end if;
  return query
  select c.company_id,
         co.name,
         coalesce(sum(c.cost_usd), 0),
         coalesce(sum(c.cost_usd) filter (where c.provider = 'gemini'), 0),
         coalesce(sum(c.cost_usd) filter (where c.provider = 'apify'), 0)
  from public.usage_cost c
  left join public.company co on co.id = c.company_id
  where p_month is null or c.month = date_trunc('month', p_month)::date
  group by c.company_id, co.name
  order by 3 desc;
end;
$$;

revoke all on function public.usage_unit_price(text, text, text, timestamptz) from public, anon, authenticated, app_user;
revoke all on function public.admin_usage_months(uuid) from public, anon, authenticated, app_user;
revoke all on function public.admin_usage_breakdown(date, uuid) from public, anon, authenticated, app_user;
revoke all on function public.admin_usage_companies(date) from public, anon, authenticated, app_user;
grant execute on function public.admin_usage_months(uuid) to authenticated;
grant execute on function public.admin_usage_breakdown(date, uuid) to authenticated;
grant execute on function public.admin_usage_companies(date) to authenticated;

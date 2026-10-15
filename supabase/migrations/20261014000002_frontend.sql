-- Frontend: leituras agregadas do web (dashboard, rivais, busca), painel do
-- superadmin, delete de post pelo usuário, job de reanálise e realtime de account.
--
-- As funções de leitura são security invoker: a RLS de quem chama vale dentro
-- delas, então passar o id de outra company devolve vazio/nulos. Só
-- admin_companies é security definer (lê auth.users) e confere o superadmin.
-- Fuso de dia/hora: sempre America/Sao_Paulo. Períodos são [p_from, p_to).

-- ---------------------------------------------------------------------------
-- job.kind: reanálise de um post
-- ---------------------------------------------------------------------------

alter table public.job drop constraint job_kind_check;
alter table public.job add constraint job_kind_check
  check (kind in ('ingest_account', 'sync_account', 'analyze_url', 'sync_reddit', 'reanalyze_post'));

-- ---------------------------------------------------------------------------
-- Realtime: o web acompanha status/nome/avatar das contas.
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table public.account;

-- ---------------------------------------------------------------------------
-- Delete de post pelo usuário. Snapshots e análises caem por cascade; cards
-- que apontavam para o post ficam com o id nulo (FK on delete set null).
-- ---------------------------------------------------------------------------

grant delete on public.post to app_user;

create policy post_delete on public.post
  for delete to app_user
  using (company_id in (select public.current_company_ids()));

-- ---------------------------------------------------------------------------
-- Dashboard
-- ---------------------------------------------------------------------------

-- Somas sobre as métricas mais recentes (colunas de `post`) dos posts com
-- posted_at no período; sum() ignora nulos e devolve nulo se todos forem nulos.
-- O período anterior tem a mesma duração e termina em p_from.
-- followers_start: último snapshot até p_from ou, sem ele, o primeiro do período.
create function public.dashboard_summary(p_account_id uuid, p_from timestamptz, p_to timestamptz)
returns table (
  followers_now int,
  followers_start int,
  views bigint,
  likes bigint,
  comments bigint,
  prev_views bigint,
  prev_likes bigint,
  prev_comments bigint,
  posts int
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    (select s.followers from public.account_snapshot s
     where s.account_id = p_account_id and s.followers is not null and s.captured_at <= p_to
     order by s.captured_at desc limit 1),
    coalesce(
      (select s.followers from public.account_snapshot s
       where s.account_id = p_account_id and s.followers is not null and s.captured_at <= p_from
       order by s.captured_at desc limit 1),
      (select s.followers from public.account_snapshot s
       where s.account_id = p_account_id and s.followers is not null
         and s.captured_at > p_from and s.captured_at <= p_to
       order by s.captured_at asc limit 1)
    ),
    sum(p.views) filter (where p.posted_at >= p_from),
    sum(p.likes) filter (where p.posted_at >= p_from),
    sum(p.comments) filter (where p.posted_at >= p_from),
    sum(p.views) filter (where p.posted_at < p_from),
    sum(p.likes) filter (where p.posted_at < p_from),
    sum(p.comments) filter (where p.posted_at < p_from),
    (count(*) filter (where p.posted_at >= p_from))::int
  from public.post p
  where p.account_id = p_account_id
    and p.posted_at >= p_from - (p_to - p_from)
    and p.posted_at < p_to;
$$;

-- Um ponto por dia (de São Paulo): o último snapshot do dia.
create function public.followers_series(p_account_id uuid, p_from timestamptz, p_to timestamptz)
returns table (day date, followers int)
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct on (1)
    (s.captured_at at time zone 'America/Sao_Paulo')::date,
    s.followers
  from public.account_snapshot s
  where s.account_id = p_account_id
    and s.followers is not null
    and s.captured_at >= p_from
    and s.captured_at < p_to
  order by 1, s.captured_at desc;
$$;

-- dow 0 = domingo … 6; bucket 0..7 = faixas de 3 h, ambos em São Paulo.
-- percentile_cont ignora scores nulos; célula só com nulos tem mediana nula.
create function public.posting_heatmap(p_account_id uuid, p_from timestamptz, p_to timestamptz)
returns table (dow int, bucket int, median_score numeric, posts int)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    extract(dow from p.posted_at at time zone 'America/Sao_Paulo')::int,
    (extract(hour from p.posted_at at time zone 'America/Sao_Paulo')::int / 3),
    (percentile_cont(0.5) within group (order by p.outlier_score))::numeric,
    count(*)::int
  from public.post_with_score p
  where p.account_id = p_account_id
    and p.posted_at >= p_from
    and p.posted_at < p_to
  group by 1, 2;
$$;

-- ---------------------------------------------------------------------------
-- Rivais
-- ---------------------------------------------------------------------------

-- Uma linha por conta rival da company (com ou sem posts no período).
-- followers_growth = seguidores no fim - no início (mesma regra do dashboard).
create function public.rivals_summary(p_company_id uuid, p_from timestamptz, p_to timestamptz)
returns table (
  account_id uuid,
  handle text,
  display_name text,
  avatar_url text,
  followers int,
  followers_growth int,
  posts int,
  median_views numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    a.id,
    a.handle,
    a.display_name,
    a.avatar_url,
    f.now_followers,
    f.now_followers - f.start_followers,
    m.posts,
    m.median_views
  from public.account a
  cross join lateral (
    select
      (select s.followers from public.account_snapshot s
       where s.account_id = a.id and s.followers is not null and s.captured_at <= p_to
       order by s.captured_at desc limit 1) as now_followers,
      coalesce(
        (select s.followers from public.account_snapshot s
         where s.account_id = a.id and s.followers is not null and s.captured_at <= p_from
         order by s.captured_at desc limit 1),
        (select s.followers from public.account_snapshot s
         where s.account_id = a.id and s.followers is not null
           and s.captured_at > p_from and s.captured_at <= p_to
         order by s.captured_at asc limit 1)
      ) as start_followers
  ) f
  cross join lateral (
    select
      count(*)::int as posts,
      (percentile_cont(0.5) within group (order by p.views))::numeric as median_views
    from public.post p
    where p.account_id = a.id
      and p.posted_at >= p_from
      and p.posted_at < p_to
  ) m
  where a.company_id = p_company_id
    and a.kind = 'rival'
  order by a.handle;
$$;

-- ---------------------------------------------------------------------------
-- Busca semântica
-- ---------------------------------------------------------------------------

-- Similaridade de cosseno; um post com várias análises (modelos) entra uma vez,
-- pela melhor. p_kind nulo = todas as contas.
create function public.search_posts(
  p_company_id uuid,
  p_embedding extensions.vector(1536),
  p_kind public.account_kind,
  p_limit int
)
returns table (post_id uuid, similarity double precision)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.post_id, r.similarity
  from (
    select distinct on (p.id)
      p.id as post_id,
      1 - (pa.embedding operator(extensions.<=>) p_embedding) as similarity
    from public.post_analysis pa
    join public.post p on p.id = pa.post_id
    join public.account a on a.id = p.account_id
    where p.company_id = p_company_id
      and p.analysis_status = 'done'
      and pa.embedding is not null
      and (p_kind is null or a.kind = p_kind)
    order by p.id, pa.embedding operator(extensions.<=>) p_embedding
  ) r
  order by r.similarity desc, r.post_id
  limit p_limit;
$$;

-- ---------------------------------------------------------------------------
-- Superadmin
-- ---------------------------------------------------------------------------

-- Lista todas as companies para o painel do superadmin. security definer para
-- ler auth.users (e-mail e último login do owner); recusa quem não é superadmin.
-- Owner = membro com role 'owner' mais antigo.
create function public.admin_companies()
returns table (
  company_id uuid,
  name text,
  owner_email text,
  created_at timestamptz,
  own_handle text,
  own_status public.account_status,
  rivals int,
  posts int,
  last_job_at timestamptz,
  owner_last_sign_in_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'admin_companies: apenas platform admin'
      using errcode = '42501';
  end if;

  return query
  select
    c.id,
    c.name,
    u.email::text,
    c.created_at,
    own.handle,
    own.status,
    (select count(*)::int from public.account r where r.company_id = c.id and r.kind = 'rival'),
    (select count(*)::int from public.post p where p.company_id = c.id),
    (select max(j.created_at) from public.job j where j.company_id = c.id),
    u.last_sign_in_at
  from public.company c
  left join lateral (
    select cu.profile_id from public.company_user cu
    where cu.company_id = c.id and cu.role = 'owner'
    order by cu.created_at, cu.profile_id
    limit 1
  ) o on true
  left join auth.users u on u.id = o.profile_id
  left join public.account own on own.company_id = c.id and own.kind = 'own'
  order by c.created_at desc, c.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants: leituras para o web (authenticated) e o core (app_user);
-- admin_companies só pelo web. anon e public nada.
-- ---------------------------------------------------------------------------

revoke all on function public.dashboard_summary(uuid, timestamptz, timestamptz) from public, anon, authenticated, app_user;
revoke all on function public.followers_series(uuid, timestamptz, timestamptz) from public, anon, authenticated, app_user;
revoke all on function public.posting_heatmap(uuid, timestamptz, timestamptz) from public, anon, authenticated, app_user;
revoke all on function public.rivals_summary(uuid, timestamptz, timestamptz) from public, anon, authenticated, app_user;
revoke all on function public.search_posts(uuid, extensions.vector, public.account_kind, int) from public, anon, authenticated, app_user;
revoke all on function public.admin_companies() from public, anon, authenticated, app_user;

grant execute on function public.dashboard_summary(uuid, timestamptz, timestamptz) to authenticated, app_user;
grant execute on function public.followers_series(uuid, timestamptz, timestamptz) to authenticated, app_user;
grant execute on function public.posting_heatmap(uuid, timestamptz, timestamptz) to authenticated, app_user;
grant execute on function public.rivals_summary(uuid, timestamptz, timestamptz) to authenticated, app_user;
grant execute on function public.search_posts(uuid, extensions.vector, public.account_kind, int) to authenticated, app_user;
grant execute on function public.admin_companies() to authenticated;

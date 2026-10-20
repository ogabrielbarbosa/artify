-- Sugestão de perfis por vizinhança de companies. Vizinha = outra company que
-- usa (own/rival) algum dos mesmos perfis; peso = Jaccard entre os conjuntos de
-- perfis. Candidato = perfil das vizinhas que a company ainda não tem (em nenhum
-- kind); score = soma dos pesos. Anonimato: só perfis usados por >= 2 vizinhas e
-- a saída nunca traz company. reference conta só como "já tem", nunca como sinal.
-- Só service_role (e postgres, dono) executa: sem tela ainda; quem chamar passa
-- por packages/jobs (o core roda como app_user e não executa).

create function public.suggest_social_profiles(
  p_company_id uuid,
  p_platform public.platform,
  p_limit int default 20
)
returns table (
  social_profile_id uuid,
  platform public.platform,
  handle text,
  display_name text,
  score numeric,
  company_count int
)
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select distinct a.social_profile_id
    from public.account a
    where a.company_id = p_company_id
      and a.platform = p_platform
      and a.kind in ('own', 'rival')
      and a.social_profile_id is not null
  ),
  have as (
    select distinct a.social_profile_id
    from public.account a
    where a.company_id = p_company_id
      and a.platform = p_platform
      and a.social_profile_id is not null
  ),
  sets as (
    select distinct a.company_id, a.social_profile_id
    from public.account a
    where a.company_id <> p_company_id
      and a.platform = p_platform
      and a.kind in ('own', 'rival')
      and a.social_profile_id is not null
  ),
  neighbors as (
    select
      s.company_id,
      count(*) filter (where s.social_profile_id in (select m.social_profile_id from mine m))::numeric as inter,
      count(*)::numeric as size
    from sets s
    group by s.company_id
  ),
  weighted as (
    select
      n.company_id,
      n.inter / ((select count(*) from mine) + n.size - n.inter) as weight
    from neighbors n
    where n.inter > 0
  ),
  cand as (
    select
      s.social_profile_id,
      sum(w.weight) as score,
      count(distinct s.company_id)::int as company_count
    from sets s
    join weighted w on w.company_id = s.company_id
    where s.social_profile_id not in (select h.social_profile_id from have h)
    group by s.social_profile_id
    having count(distinct s.company_id) >= 2
  )
  select sp.id, sp.platform, sp.handle, sp.display_name, c.score, c.company_count
  from cand c
  join public.social_profile sp on sp.id = c.social_profile_id
  order by c.score desc, c.company_count desc, sp.handle
  limit p_limit
$$;

revoke execute on function public.suggest_social_profiles(uuid, public.platform, int)
  from public, anon, authenticated, app_user;
grant execute on function public.suggest_social_profiles(uuid, public.platform, int) to service_role;

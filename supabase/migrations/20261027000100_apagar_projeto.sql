-- Apagar projeto (Configurações → Zona de perigo): só o owner apaga a company.
-- Tudo de domínio cai em cascata pelas FKs de company_id; card_media vai para a
-- lixeira (trigger card_media_to_trash) e o card_media_cleanup apaga os objetos.
-- Quem fica sem company nenhuma (o próprio owner e os outros membros) ganha um
-- projeto novo e vazio, como no cadastro: o app nunca chega a `no_company`.
-- Devolve a company que sobra para quem chamou (null: não é owner ou não existe).

create function public.delete_company(p_company_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile uuid := public.current_profile_id();
  v_members uuid[];
  v_member uuid;
  v_new uuid;
  v_next uuid;
begin
  if v_profile is null or not exists (
    select 1 from public.company_user cu
    where cu.company_id = p_company_id and cu.profile_id = v_profile and cu.role = 'owner'
  ) then
    return null;
  end if;

  select array_agg(cu.profile_id) into v_members
  from public.company_user cu where cu.company_id = p_company_id;

  delete from public.company where id = p_company_id;

  foreach v_member in array v_members loop
    if not exists (select 1 from public.company_user cu where cu.profile_id = v_member) then
      insert into public.company (name)
      select coalesce(nullif(split_part(p.email, '@', 1), ''), 'Minha company')
      from public.profile p where p.id = v_member
      returning id into v_new;
      insert into public.company_user (company_id, profile_id, role) values (v_new, v_member, 'owner');
    end if;
  end loop;

  select cu.company_id into v_next
  from public.company_user cu
  where cu.profile_id = v_profile
  order by cu.created_at
  limit 1;
  return v_next;
end;
$$;

revoke all on function public.delete_company(uuid) from public, anon, authenticated;
grant execute on function public.delete_company(uuid) to app_user;

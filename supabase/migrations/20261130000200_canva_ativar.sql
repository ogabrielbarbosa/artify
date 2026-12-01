-- Canva: ligar `company.canvas_enabled` quando a pessoa entra pelo app de desktop. A policy
-- `company_update` só deixa dono e admin mudarem a company; quem é membro também usa o app, então a
-- ativação passa por esta função, que só liga (nunca desliga) as companies de que a pessoa é membro de
-- fato (não as que um superadmin enxerga).
create function public.enable_canvas()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.company c
     set canvas_enabled = true
   where c.canvas_enabled = false
     and exists (
       select 1 from public.company_user cu
        where cu.company_id = c.id and cu.profile_id = public.current_profile_id()
     );
$$;

revoke all on function public.enable_canvas() from public, anon, authenticated;
grant execute on function public.enable_canvas() to app_user;

-- list_companies do MCP: o core roda como app_user (withUser), então
-- admin_companies passa a aceitar app_user também. A função continua
-- recusando quem não é superadmin (42501) e é a única forma de o app_user
-- chegar ao e-mail do dono (auth.users).

grant execute on function public.admin_companies() to app_user;

-- Canva (spec docs/superpowers/specs/2026-11-30-canva-carrossel-design.md): carrossel com elementos
-- soltos editado no app de desktop e pelo MCP. Só soma.

-- O documento do Canva no card (nulo = carrossel do formato antigo) e a última exportação de imagens.
alter table public.pipeline_card add column canvas jsonb;
alter table public.pipeline_card add column canvas_export jsonb;
alter table public.pipeline_card add constraint pipeline_card_canvas_check
  check (canvas is null or jsonb_typeof(canvas) = 'object');
alter table public.pipeline_card add constraint pipeline_card_canvas_export_check
  check (canvas_export is null or jsonb_typeof(canvas_export) = 'object');
grant update (canvas, canvas_export) on public.pipeline_card to app_user;

-- Ligado quando a pessoa entra pelo app de desktop: o assistente passa a criar carrossel no Canva.
alter table public.company add column canvas_enabled boolean not null default false;
grant update (canvas_enabled) on public.company to app_user;

-- Estilos criados pela pessoa (os de sistema vivem no código).
create table public.canvas_style (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  name text not null,
  doc jsonb not null,
  origin public.origin not null,
  origin_detail text,
  created_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint canvas_style_name_check check (char_length(name) between 1 and 60),
  constraint canvas_style_doc_check check (jsonb_typeof(doc) = 'object')
);

create index canvas_style_company_idx on public.canvas_style (company_id, created_at desc);

create trigger canvas_style_set_updated_at
  before update on public.canvas_style
  for each row execute function public.set_updated_at();

revoke all on public.canvas_style from anon, authenticated, app_user;
grant select on public.canvas_style to authenticated, app_user;
grant insert, delete on public.canvas_style to app_user;
grant update (name, doc) on public.canvas_style to app_user;

alter table public.canvas_style enable row level security;

create policy canvas_style_select on public.canvas_style
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

create policy canvas_style_insert on public.canvas_style
  for insert to app_user
  with check (
    company_id in (select public.current_company_ids())
    and (created_by is null or created_by = (select public.current_profile_id()))
  );

create policy canvas_style_update on public.canvas_style
  for update to app_user
  using (company_id in (select public.current_company_ids()))
  with check (company_id in (select public.current_company_ids()));

create policy canvas_style_delete on public.canvas_style
  for delete to app_user
  using (company_id in (select public.current_company_ids()));

-- O app aberto vê o assistente escrevendo no Canva.
alter table public.card_activity drop constraint card_activity_action_check;
alter table public.card_activity add constraint card_activity_action_check check (action in (
  'slide_set', 'slide_added', 'slide_removed', 'slide_moved', 'slides_replaced',
  'meta_set', 'template_applied', 'render_started',
  'outline_set', 'design_set', 'photo_set', 'canvas_set'
));

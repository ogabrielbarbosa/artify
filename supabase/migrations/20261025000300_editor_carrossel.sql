-- H1 — Editor de carrossel: templates (sistema + company), template do card,
-- atividade do card (Realtime: o editor vê o Claude escrevendo) e id estável
-- em cada slide. Só soma; `carousel_style` fica (não é mais escrito).

-- Visual das listas fechadas (as mesmas do `carousel_style` e do @repo/render).
create function public.carousel_style_valid(s jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(s) = 'object'
    and s ->> 'background' in ('branco', 'creme', 'grafite', 'preto')
    and s ->> 'accent' in ('azul', 'verde', 'laranja', 'rosa', 'roxo', 'vermelho', 'amarelo', 'turquesa')
    and s ->> 'font' in ('inter', 'montserrat', 'lora')
$$;
grant execute on function public.carousel_style_valid(jsonb) to authenticated, app_user;

create table public.carousel_template (
  id uuid primary key default gen_random_uuid(),
  -- Nulo = template do sistema (Clássico e Tweet), só leitura.
  company_id uuid references public.company (id) on delete cascade,
  name text not null,
  base text not null,
  style jsonb not null,
  options jsonb not null default '{}'::jsonb,
  is_default boolean not null default false,
  created_by uuid references public.profile (id) on delete set null,
  updated_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint carousel_template_name_check check (char_length(btrim(name)) between 1 and 60),
  constraint carousel_template_base_check check (base in ('classico', 'tweet')),
  constraint carousel_template_style_check check (public.carousel_style_valid(style)),
  constraint carousel_template_options_check check (jsonb_typeof(options) = 'object'),
  constraint carousel_template_default_check check (not is_default or company_id is not null)
);

create unique index carousel_template_name_key on public.carousel_template (company_id, lower(name));
create unique index carousel_template_default_key on public.carousel_template (company_id) where is_default;

create trigger carousel_template_set_updated_at
  before update on public.carousel_template
  for each row execute function public.set_updated_at();

revoke all on public.carousel_template from anon, authenticated, app_user;
grant select on public.carousel_template to authenticated, app_user;
grant insert, delete on public.carousel_template to app_user;
grant update (name, base, style, options, is_default, updated_by) on public.carousel_template to app_user;

alter table public.carousel_template enable row level security;

create policy carousel_template_select on public.carousel_template
  for select to authenticated, app_user
  using (company_id is null or company_id in (select public.current_company_ids()));

create policy carousel_template_insert on public.carousel_template
  for insert to app_user
  with check (
    company_id in (select public.current_company_ids())
    and (created_by is null or created_by = (select public.current_profile_id()))
  );

create policy carousel_template_update on public.carousel_template
  for update to app_user
  using (company_id in (select public.current_company_ids()))
  with check (
    company_id in (select public.current_company_ids())
    and (updated_by is null or updated_by = (select public.current_profile_id()))
  );

create policy carousel_template_delete on public.carousel_template
  for delete to app_user
  using (company_id in (select public.current_company_ids()));

insert into public.carousel_template (id, company_id, name, base, style) values
  ('00000000-0000-4000-8000-000000000001', null, 'Clássico', 'classico', '{"background":"branco","accent":"azul","font":"inter"}'),
  ('00000000-0000-4000-8000-000000000002', null, 'Tweet', 'tweet', '{"background":"branco","accent":"azul","font":"inter"}');

-- O "Visual do carrossel" de cada company vira o template padrão "Meu visual".
insert into public.carousel_template (company_id, name, base, style, is_default, created_by, updated_by)
select s.company_id, 'Meu visual', s.default_template,
  jsonb_build_object('background', s.background, 'accent', s.accent, 'font', s.font),
  true, s.updated_by, s.updated_by
from public.carousel_style s;

-- Template do card (nulo = padrão da company → Clássico do sistema).
alter table public.pipeline_card add column carousel_template_id uuid
  references public.carousel_template (id) on delete set null;
create index pipeline_card_carousel_template_id_idx on public.pipeline_card (carousel_template_id);
grant update (carousel_template_id) on public.pipeline_card to app_user;

-- A FK não é composta (o do sistema não tem company): o template tem de ser do
-- sistema ou da company do card.
create function public.pipeline_card_template_check()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.carousel_template_id is not null and not exists (
    select 1 from public.carousel_template t
    where t.id = new.carousel_template_id and (t.company_id is null or t.company_id = new.company_id)
  ) then
    raise exception 'carousel_template_id de outra company' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger pipeline_card_template_check
  before insert or update of carousel_template_id on public.pipeline_card
  for each row execute function public.pipeline_card_template_check();

-- Template usado no render (o `style` passa a levar também as `options`).
alter table public.carousel_render add column template_id uuid
  references public.carousel_template (id) on delete set null;
create index carousel_render_template_id_idx on public.carousel_render (template_id);

-- Atividade do card: o editor aberto escuta pelo Realtime.
create table public.card_activity (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.company (id) on delete cascade,
  card_id uuid not null,
  slide_id text,
  action text not null,
  fields text[] not null default '{}',
  origin public.origin not null,
  origin_detail text,
  created_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),

  constraint card_activity_card_fkey foreign key (company_id, card_id)
    references public.pipeline_card (company_id, id) on delete cascade,
  constraint card_activity_action_check check (action in (
    'slide_set', 'slide_added', 'slide_removed', 'slide_moved', 'slides_replaced',
    'meta_set', 'template_applied', 'render_started'
  ))
);

create index card_activity_card_created_idx on public.card_activity (card_id, created_at desc);
create index card_activity_created_idx on public.card_activity (created_at);

revoke all on public.card_activity from anon, authenticated, app_user;
grant select on public.card_activity to authenticated, app_user;
grant insert on public.card_activity to app_user;

alter table public.card_activity enable row level security;

create policy card_activity_select on public.card_activity
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

create policy card_activity_insert on public.card_activity
  for insert to app_user
  with check (
    company_id in (select public.current_company_ids())
    and (created_by is null or created_by = (select public.current_profile_id()))
  );

alter publication supabase_realtime add table public.card_activity;

-- Id estável em cada slide de carrossel/documento (`s_` + 8 caracteres). Sem
-- mexer no `updated_at` (o card não foi editado por ninguém).
create or replace function public.backfill_slide_ids()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  alter table public.pipeline_card disable trigger pipeline_card_set_updated_at;
  update public.pipeline_card c
  set content = jsonb_set(c.content, '{slides}', (
    select coalesce(jsonb_agg(
      case when s ? 'id' then s else s || jsonb_build_object('id', 's_' || substr(md5(random()::text || c.id::text || n::text), 1, 8)) end
      order by n), '[]'::jsonb)
    from jsonb_array_elements(c.content -> 'slides') with ordinality as e(s, n)
  ))
  where c.format::text in ('carousel', 'document')
    and jsonb_typeof(c.content -> 'slides') = 'array'
    and exists (select 1 from jsonb_array_elements(c.content -> 'slides') s where not s ? 'id');
  alter table public.pipeline_card enable trigger pipeline_card_set_updated_at;
end;
$$;
revoke all on function public.backfill_slide_ids() from public, anon, authenticated, app_user;

select public.backfill_slide_ids();

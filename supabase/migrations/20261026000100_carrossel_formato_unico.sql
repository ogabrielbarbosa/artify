-- I — Carrossel de formato único (spec 2026-10-24-i-carrossel-formato-unico-design.md §4).
-- Visual da marca por company, override por card, fotos e design no render. Só soma.

-- Visual da marca (sem linha = só o padrão do sistema).
create table public.carousel_look (
  company_id uuid primary key references public.company (id) on delete cascade,
  design jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id) on delete set null,

  constraint carousel_look_design_check check (jsonb_typeof(design) = 'object')
);

create trigger carousel_look_set_updated_at
  before update on public.carousel_look
  for each row execute function public.set_updated_at();

revoke all on public.carousel_look from anon, authenticated, app_user;
grant select on public.carousel_look to authenticated, app_user;
grant insert on public.carousel_look to app_user;
grant update (design, updated_by) on public.carousel_look to app_user;

alter table public.carousel_look enable row level security;

create policy carousel_look_select on public.carousel_look
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

create policy carousel_look_insert on public.carousel_look
  for insert to app_user
  with check (
    company_id in (select public.current_company_ids())
    and (updated_by is null or updated_by = (select public.current_profile_id()))
  );

create policy carousel_look_update on public.carousel_look
  for update to app_user
  using (company_id in (select public.current_company_ids()))
  with check (
    company_id in (select public.current_company_ids())
    and (updated_by is null or updated_by = (select public.current_profile_id()))
  );

-- Override do card (nulo = sem override).
alter table public.pipeline_card add column carousel_design jsonb;
alter table public.pipeline_card add constraint pipeline_card_carousel_design_check
  check (carousel_design is null or jsonb_typeof(carousel_design) = 'object');
grant update (carousel_design) on public.pipeline_card to app_user;

-- Visual efetivo usado no render.
alter table public.carousel_render add column design jsonb;

-- Fotos da marca (JPEG no bucket privado `carousel-photos`).
create table public.carousel_photo (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  path text not null,
  width integer not null,
  height integer not null,
  bytes integer not null,
  ready boolean not null default false,
  origin public.origin not null,
  origin_detail text,
  created_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),

  constraint carousel_photo_company_id_id_key unique (company_id, id),
  constraint carousel_photo_path_key unique (path),
  constraint carousel_photo_size_check check (width > 0 and height > 0 and bytes > 0)
);

create index carousel_photo_company_idx on public.carousel_photo (company_id, created_at desc);

revoke all on public.carousel_photo from anon, authenticated, app_user;
grant select on public.carousel_photo to authenticated, app_user;
grant insert, delete on public.carousel_photo to app_user;
grant update (ready, bytes) on public.carousel_photo to app_user;

alter table public.carousel_photo enable row level security;

create policy carousel_photo_select on public.carousel_photo
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

create policy carousel_photo_insert on public.carousel_photo
  for insert to app_user
  with check (
    company_id in (select public.current_company_ids())
    and (created_by is null or created_by = (select public.current_profile_id()))
  );

create policy carousel_photo_update on public.carousel_photo
  for update to app_user
  using (company_id in (select public.current_company_ids()))
  with check (company_id in (select public.current_company_ids()));

create policy carousel_photo_delete on public.carousel_photo
  for delete to app_user
  using (company_id in (select public.current_company_ids()));

-- Bucket privado; upload por URL assinada da api, leitura do worker com a service role.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('carousel-photos', 'carousel-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

create policy carousel_photos_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'carousel-photos'
    and (storage.foldername(name))[1] in (select c::text from public.current_company_ids() as c)
  );

-- Ações novas da atividade do card.
alter table public.card_activity drop constraint card_activity_action_check;
alter table public.card_activity add constraint card_activity_action_check check (action in (
  'slide_set', 'slide_added', 'slide_removed', 'slide_moved', 'slides_replaced',
  'meta_set', 'template_applied', 'render_started',
  'outline_set', 'design_set', 'photo_set'
));

-- Backfill: template -> design (mesmo mapeamento para a marca e para o override do card).
create function pg_temp.template_design(style jsonb, options jsonb)
returns jsonb
language sql
immutable
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'background', case style->>'background' when 'creme' then '#F6F1E7' when 'grafite' then '#1F2328' when 'preto' then '#0B0B0C' else null end,
    'text',  case when style->>'background' in ('grafite','preto') then '#F5F5F5' end,
    'muted', case when style->>'background' in ('grafite','preto') then '#A8A8A8' end,
    'accent', case style->>'accent' when 'verde' then '#16A34A' when 'laranja' then '#F97316' when 'rosa' then '#EC4899'
      when 'roxo' then '#7C3AED' when 'vermelho' then '#DC2626' when 'amarelo' then '#EAB308' when 'turquesa' then '#0D9488' else null end,
    'title_font', nullif(style->>'font','inter'), 'body_font', nullif(style->>'font','inter'),
    'show_header', options->'show_brand', 'show_counter', options->'show_counter', 'cover_hint', options->'cover_hint'))
$$;

-- Marca = template padrão da company ("Meu visual" incluso).
insert into public.carousel_look (company_id, design)
select t.company_id, pg_temp.template_design(t.style, t.options)
from public.carousel_template t
where t.company_id is not null and t.is_default
on conflict (company_id) do nothing;

-- Cards num template da company que não é o padrão: guardam o design completo dele
-- (chaves iguais às da marca são inofensivas). Template do sistema: nada.
alter table public.pipeline_card disable trigger pipeline_card_set_updated_at;
update public.pipeline_card c
set carousel_design = pg_temp.template_design(t.style, t.options)
from public.carousel_template t
where t.id = c.carousel_template_id
  and t.company_id is not null
  and not t.is_default;
alter table public.pipeline_card enable trigger pipeline_card_set_updated_at;

-- E — Carrossel desenhado por template (sem IA de imagem). Visual da company
-- (listas fechadas), o último render de cada card e as colunas de E nas
-- tabelas de D (`card_media.render_id`, `job.card_id`). Só soma.

create table public.carousel_style (
  company_id uuid primary key references public.company (id) on delete cascade,
  default_template text not null default 'classico',
  background text not null default 'branco',
  accent text not null default 'azul',
  font text not null default 'inter',
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id) on delete set null,

  constraint carousel_style_template_check check (default_template in ('classico', 'tweet')),
  constraint carousel_style_background_check check (background in ('branco', 'creme', 'grafite', 'preto')),
  constraint carousel_style_accent_check
    check (accent in ('azul', 'verde', 'laranja', 'rosa', 'roxo', 'vermelho', 'amarelo', 'turquesa')),
  constraint carousel_style_font_check check (font in ('inter', 'montserrat', 'lora'))
);

revoke all on public.carousel_style from anon, authenticated, app_user;
grant select on public.carousel_style to authenticated, app_user;
grant insert on public.carousel_style to app_user;
grant update (default_template, background, accent, font, updated_at, updated_by) on public.carousel_style to app_user;

alter table public.carousel_style enable row level security;

create policy carousel_style_select on public.carousel_style
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

create policy carousel_style_insert on public.carousel_style
  for insert to app_user
  with check (
    company_id in (select public.current_company_ids())
    and (updated_by is null or updated_by = (select public.current_profile_id()))
  );

create policy carousel_style_update on public.carousel_style
  for update to app_user
  using (company_id in (select public.current_company_ids()))
  with check (
    company_id in (select public.current_company_ids())
    and (updated_by is null or updated_by = (select public.current_profile_id()))
  );

-- Coluna do dedupe do render (e da leitura do job pelo card).
alter table public.job add column card_id uuid;
alter table public.job add constraint job_card_fkey foreign key (company_id, card_id)
  references public.pipeline_card (company_id, id) on delete set null (card_id);
create index job_card_id_idx on public.job (card_id);
create unique index job_render_carousel_active_key on public.job (card_id)
  where kind = 'render_carousel' and status in ('queued', 'running');

create table public.carousel_render (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  card_id uuid not null,
  job_id uuid references public.job (id) on delete set null,
  template text not null,
  style jsonb not null,
  content_hash text not null,
  slide_count smallint not null,
  -- JPEGs de todos os slides (miniaturas; no documento do LinkedIn não viram card_media).
  slide_paths text[] not null default '{}',
  warnings jsonb not null default '[]'::jsonb,
  origin public.origin not null,
  origin_detail text,
  created_by uuid references public.profile (id) on delete set null,
  created_at timestamptz not null default now(),

  constraint carousel_render_card_id_key unique (card_id),
  constraint carousel_render_company_id_id_key unique (company_id, id),
  constraint carousel_render_card_fkey foreign key (company_id, card_id)
    references public.pipeline_card (company_id, id) on delete cascade,
  constraint carousel_render_template_check check (template in ('classico', 'tweet'))
);

create index carousel_render_job_id_idx on public.carousel_render (job_id);

revoke all on public.carousel_render from anon, authenticated, app_user;
grant select on public.carousel_render to authenticated, app_user;

alter table public.carousel_render enable row level security;

create policy carousel_render_select on public.carousel_render
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));

alter publication supabase_realtime add table public.carousel_render;

-- Mídia gerada pelo render (nula = subida à mão). Apagar o render apaga as mídias.
alter table public.card_media add column render_id uuid references public.carousel_render (id) on delete cascade;
create index card_media_render_id_idx on public.card_media (render_id);

-- Os JPEGs dos slides vão para a lixeira de D quando o render some (sem prazo:
-- não há URL de upload assinada para eles).
create function public.carousel_render_to_trash()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.card_media_trash (path, purge_after)
  select p, now() from unnest(old.slide_paths) as p
  on conflict (path) do nothing;
  return old;
end;
$$;
revoke all on function public.carousel_render_to_trash() from public, anon, authenticated, app_user;

create trigger carousel_render_to_trash
  after delete on public.carousel_render
  for each row execute function public.carousel_render_to_trash();

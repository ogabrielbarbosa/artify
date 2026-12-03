-- Canva com imagens: fotos PNG (recortes e geradas), origem da foto, job canvas_image e preço por imagem.
-- Spec: docs/superpowers/specs (estilo Impacto com imagens).

alter table public.carousel_photo
  add column mime text not null default 'image/jpeg',
  add column cutout_of uuid references public.carousel_photo (id) on delete cascade,
  add column source text not null default 'upload',
  add column source_url text,
  add column prompt text,
  add constraint carousel_photo_mime_check check (mime in ('image/jpeg', 'image/png')),
  add constraint carousel_photo_source_check check (source in ('upload', 'url', 'generated', 'cutout'));

create index carousel_photo_source_idx on public.carousel_photo (company_id, source, created_at);

grant insert (mime, cutout_of, source) on public.carousel_photo to app_user;

-- Bucket: PNG também e até 10 MB.
update storage.buckets
set file_size_limit = 10485760, allowed_mime_types = array['image/jpeg', 'image/png']
where id = 'carousel-photos';

alter table public.job drop constraint job_kind_check;
alter table public.job add constraint job_kind_check
  check (kind in ('ingest_account', 'sync_account', 'analyze_url', 'sync_reddit', 'reanalyze_post', 'sync_profile',
    'research_day', 'voice_guide', 'publish_card', 'collect_comments', 'render_carousel', 'collect_knowledge',
    'canvas_image'));

-- Custo por imagem gerada: preço por unidade (kind 'image') × usage_event.images.
alter table public.usage_event add column images int not null default 0;
alter table public.usage_event drop constraint usage_event_operation_check;
alter table public.usage_event add constraint usage_event_operation_check
  check (operation in ('structured', 'search', 'embed', 'actor', 'image'));
alter table public.usage_price drop constraint usage_price_kind_check;
alter table public.usage_price add constraint usage_price_kind_check
  check (kind in ('input', 'output', 'cached', 'search', 'image'));

create or replace view public.usage_cost with (security_invoker = true) as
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
    when e.operation = 'image' then
      e.images * public.usage_unit_price(e.provider, e.sku, 'image', e.created_at)
    else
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
    when e.queue = 'canvas_image' then 'canvas_image'
    else 'other'
  end as category,
  case
    when e.queue in ('analyze_post', 'reanalyze_post') and e.post_id is not null then e.post_id
    else coalesce(e.job_id, e.boss_job_id, e.id)
  end as unit_id
from public.usage_event e;

-- Capas dos posts guardadas no nosso Storage (que grava no R2 da Cloudflare):
-- o link do CDN do Instagram vence em poucos dias. Bucket público, só imagem,
-- até 2 MB; caminho `<company_id>/<post_id>.jpg`. Só os workers escrevem
-- (service role).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-thumbs', 'post-thumbs', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

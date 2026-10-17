-- Multiplataforma (1/2): só valores novos de enum. Um valor de enum recém-criado
-- não pode ser usado na mesma transação, então o uso fica na migration seguinte.

alter type public.platform add value if not exists 'linkedin';

alter type public.post_format add value if not exists 'text';
alter type public.post_format add value if not exists 'document';
alter type public.post_format add value if not exists 'video';

alter type public.card_format add value if not exists 'text';
alter type public.card_format add value if not exists 'image';
alter type public.card_format add value if not exists 'document';
alter type public.card_format add value if not exists 'video';

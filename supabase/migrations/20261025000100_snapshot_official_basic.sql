-- F — fonte `official_basic` no post_snapshot. O sync da conta conectada (lista
-- de mídias oficial: curtidas, comentários e, nos posts novos, views/shares) não
-- tem os insights completos do C2 (alcance, salvamentos, tempo assistido). Se
-- gravasse `official`, o `official_insights` do mesmo dia acharia "já feito" e
-- pularia o post, e a `post_latest_official` mostraria alcance nulo. Com a fonte
-- própria, só o C2 grava `official`; as funções de curva e seguidores já tratam
-- qualquer fonte que não seja `official` como o Apify.
-- Só soma: aceita um valor a mais; nenhuma linha muda.

alter table public.post_snapshot drop constraint post_snapshot_source_check;
alter table public.post_snapshot
  add constraint post_snapshot_source_check check (source in ('apify', 'official', 'official_basic'));

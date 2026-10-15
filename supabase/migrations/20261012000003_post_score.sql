-- Outlier por mediana: views do post / mediana das views dos 20 posts anteriores da mesma conta.
-- "Anteriores" = mesma conta, (posted_at, id) estritamente menor (id desempata empates de posted_at);
-- posts sem posted_at ou sem views ficam fora da janela e da contagem.
-- Score é null com menos de 5 anteriores, mediana 0 ou views do próprio post nulas.
-- security_invoker: a RLS de `post` vale para quem consulta a view.

create view public.post_with_score
with (security_invoker = true) as
select
  p.*,
  b.baseline_median,
  case
    when p.views is null or b.prior_count < 5 or b.baseline_median is null or b.baseline_median = 0 then null
    else p.views / b.baseline_median
  end as outlier_score,
  case
    when p.views is null or b.prior_count < 5 or b.baseline_median is null or b.baseline_median = 0 then null
    when p.views / b.baseline_median >= 5 then 'viral'
    when p.views / b.baseline_median >= 2 then 'hit'
    when p.views / b.baseline_median >= 1.5 then 'above_average'
    when p.views / b.baseline_median >= 0.5 then 'average'
    else 'below_average'
  end as outlier_tier
from public.post p
left join lateral (
  select
    count(*) as prior_count,
    (percentile_cont(0.5) within group (order by w.views))::numeric as baseline_median
  from (
    select q.views
    from public.post q
    where q.account_id = p.account_id
      and q.views is not null
      and q.posted_at is not null
      and p.posted_at is not null
      and (q.posted_at, q.id) < (p.posted_at, p.id)
    order by q.posted_at desc, q.id desc
    limit 20
  ) w
) b on true;

revoke all on public.post_with_score from public, anon, authenticated, app_user;
grant select on public.post_with_score to authenticated, app_user;

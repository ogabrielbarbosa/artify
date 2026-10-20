-- Pesquisa e card de origem no pipeline_card.
-- research: markdown livre (fatos, o que todo mundo diz, o que ninguém percebeu,
-- fontes). parent_card_id: o card do qual esta variação saiu; a FK composta
-- garante a mesma company e apagar o pai só zera o campo.
alter table public.pipeline_card
  add column research text not null default '',
  add column parent_card_id uuid,
  add foreign key (company_id, parent_card_id)
    references public.pipeline_card (company_id, id) on delete set null (parent_card_id),
  add constraint pipeline_card_parent_not_self check (parent_card_id <> id);

create index pipeline_card_parent_card_id_idx on public.pipeline_card (parent_card_id);

grant update (research, parent_card_id) on public.pipeline_card to app_user;

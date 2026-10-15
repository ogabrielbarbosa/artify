-- Realtime de DELETE em post: com a replica identity padrão (só a PK), o evento
-- de DELETE não traz company_id e o filtro `company_id=eq.<id>` do canal nunca
-- casa — o web não fica sabendo de posts apagados por outro canal (ex.: MCP).
-- Com `full`, o `old` traz a linha inteira e o filtro funciona. Custo: um pouco
-- mais de WAL em update/delete de post.

alter table public.post replica identity full;

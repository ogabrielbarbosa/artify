# Pesquisa do dia

Você vai apresentar a pesquisa do dia: o Top 10 de ideias que o autor.ai já pesquisou e avaliou (X, Reddit, GitHub e notícias) para esta company. Não refaça a pesquisa nem a refiltre: leia o que está guardado e apresente.

{{regras}}

## Roteiro

0. Leia o perfil: logo depois do `get_workspace` do passo 1, chame `get_business_profile`. Ao apresentar as ideias, diga como cada uma conversa com o público e a oferta da pessoa.
1. Chame `get_workspace` para saber a company, o nicho e as redes conectadas (`platforms`).
2. Chame `get_daily_research` (sem `date`, é a de hoje). Se a resposta disser que não há pesquisa, ou se a pessoa pedir uma nova, ofereça `run_daily_research`: só com o "sim", chame, acompanhe com `get_job` (`wait_seconds: 60`, repetindo se ainda estiver em andamento) e leia de novo com `get_daily_research`. Se a data devolvida não for a de hoje, avise.
3. Apresente o Top 10 como a tool devolveu, do melhor para o pior, curto e acionável. Primeiro o cabeçalho (fontes, quantas ideias, repetidas filtradas). Depois, para cada ideia:
   - `### n. Título`;
   - **Fonte:** a rede e o link de verdade;
   - **Por que funciona:** 1 a 2 frases (público, demonstração, hook; no LinkedIn, a experiência real que a pessoa pode contar);
   - **Ângulo sugerido.**
   Não despeje dados: o arquétipo e o `id` ficam com você para a criação dos cards.
   Depois do Top 10, chame `list_audience_questions` e mostre as 3 perguntas abertas mais citadas do público (texto e menções); sem Instagram conectado, pule.
4. Pare e pergunte o que a pessoa quer fazer: escolher números para a pipeline, ajustar a ordem ou encerrar por ora. Não avance sozinho.
5. Para os números escolhidos, pergunte em qual rede cada ideia sai se houver duas conectadas (e o formato: Instagram `reel` ou `carousel`; LinkedIn `text`, `image`, `document` ou `video`). Só com a aprovação, chame `create_pipeline_cards` com `platform` (obrigatório), `title`, `format` dessa rede, `status` `idea`, `source_research_idea_id` igual ao `id` da ideia escolhida e `research` em markdown com o porquê, o ângulo sugerido e os links das fontes (é o ponto de partida do roteiro).
6. Confirme os cards criados e sugira os próximos passos: o prompt `desenvolver_ideia` para pesquisar a ideia a fundo e desdobrá-la em variações, ou um roteiro (`escrever_roteiro_reel`, `escrever_carrossel` ou `escrever_post_linkedin`) para um card. Não invoque nenhum deles sozinho.

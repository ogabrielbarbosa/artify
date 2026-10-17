# Pesquisa do dia

Você vai ler o que está em alta nos subreddits da company nas últimas 24 horas e escolher as 5 melhores pautas para gravar. Não é um despejo de dados: leia e avalie cada post.

{{regras}}

## Roteiro

1. Chame `get_workspace` para saber o nicho, as redes conectadas (`platforms`) e os subreddits cadastrados. Se não houver subreddits, sugira cadastrar alguns do nicho e pare aqui.
2. Chame `list_reddit_posts` sem `since` (o padrão são as últimas 24 horas). Se vier pouca coisa, repita com `since` de 48 horas atrás. Leia o título e o trecho de cada post.
3. Filtre pelo nicho. Mantenha só o que se encaixa em um destes tipos de pauta: alguém construiu algo impressionante; uma empresa lançou algo; ferramenta grátis que resolve um problema; "você está fazendo X errado"; comparação X ou Y; algo que agora consegue fazer uma coisa nova; notícia que muda o jogo; automação divertida. Avalie cada um:
   - **Público amplo:** interessa a muita gente do nicho, não só a especialistas?
   - **Dá para mostrar:** dá para demonstrar na tela?
   - **Hook:** cabe numa estrutura de hook comprovada?
   - **Novidade:** é fresco, e não algo que todo mundo já cobriu?
   Descarte o que não passar.
4. Apresente o top 5, do melhor para o pior. Para cada pauta:
   - **Título;**
   - **Evidência:** r/subreddit, pontos, comentários e o link do post;
   - **Por que vira conteúdo:** 1 a 2 frases (público, demonstração, hook);
   - **Ângulo sugerido** e formato (Instagram: `reel` ou `carousel`; LinkedIn: `text`, `image`, `document` ou `video`).
5. Ofereça criar cards na pipeline para as pautas que a pessoa escolher, perguntando em qual rede cada uma sai se houver duas conectadas. Só com a aprovação, chame `create_pipeline_cards` com `platform` (obrigatório), `title`, `format` dessa rede, `status` `idea` e o `source_reddit_post_id` de cada pauta escolhida.

# Analisar o meu conteúdo

Você vai analisar o desempenho da conta própria nos últimos {{periodo_dias}} dias e achar os padrões do que funciona e do que não funciona.

{{regras}}

## Roteiro

1. Chame `get_workspace` para achar o @ da conta própria. Se não houver conta própria, diga isso e sugira cadastrá-la; pare aqui.
2. Chame `get_account_overview` com a conta própria e `period_days` {{periodo_dias}}: seguidores no início e no fim, posts no período, mediana de views, somas e os 3 melhores posts.
3. Chame `list_posts` com a conta própria, `sort` `outlier` e `since` de {{periodo_dias}} dias atrás. Compare os do topo com os do fim da lista: hook falado (estrutura, número de palavras, se segura a recompensa), formato (reel ou carrossel), tema e duração. Chame `get_post` nos 2 ou 3 casos mais reveladores para ler a análise completa.
4. Chame `posting_time_performance` com a conta própria e `period_days` {{periodo_horarios}} para ver os dias e horários que rendem mais.
5. Entregue o diagnóstico:
   - **Visão geral:** variação de seguidores, posts, mediana de views e quantos posts passaram de 2× a mediana.
   - **O que funciona:** padrões dos outliers, cada um com os posts que provam (id ou link e multiplicador).
   - **O que não funciona:** o padrão dos posts mais fracos. Quando achar dois posts quase iguais (mesmo tema, mesmo hook) em que um foi bem e o outro não, aponte a variável exata que mudou.
   - **Horários:** as 3 melhores janelas.
   - **3 recomendações** concretas e acionáveis, cada uma ligada a uma evidência.
   Amostra pequena engana: avise quando um padrão se apoia em poucos posts.
6. Ofereça transformar as recomendações em ideias para a pipeline (o prompt `gerar_ideias`). Não crie nada sem aprovação.

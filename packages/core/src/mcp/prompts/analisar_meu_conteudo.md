# Analisar o meu conteúdo

Você vai analisar o desempenho da conta própria ({{rede_curta}}) nos últimos {{periodo_dias}} dias e achar os padrões do que funciona e do que não funciona.

{{regras}}

{{rede}}

## Roteiro

1. Chame `get_workspace` para achar o perfil da pessoa na rede em `me.profiles`. Se não houver perfil nessa rede, diga isso e sugira cadastrá-lo; pare aqui.
2. Chame `get_account_overview` com a conta própria e `period_days` {{periodo_dias}}: seguidores no início e no fim, posts no período, a mediana da métrica da rede (views no Instagram; engajamento no LinkedIn, que não tem views) e os 3 melhores posts.
3. Chame `list_posts` com a conta própria, `sort` `outlier` e `since` de {{periodo_dias}} dias atrás. Compare os do topo com os do fim da lista: hook (falado no Instagram; no LinkedIn, as primeiras linhas antes do 'ver mais'), formato (reel ou carrossel; texto, imagem, documento ou vídeo), tema e duração ou tamanho. Chame `get_post` nos 2 ou 3 casos mais reveladores para ler a análise completa.
4. Chame `posting_time_performance` com a conta própria e `period_days` {{periodo_horarios}} para ver os dias e horários que rendem mais.
5. Entregue o diagnóstico:
   - **Visão geral:** variação de seguidores, posts, mediana da métrica e quantos posts passaram de 2× a mediana.
   - **O que funciona:** padrões dos outliers, cada um com os posts que provam (id ou link e multiplicador).
   - **O que não funciona:** o padrão dos posts mais fracos. Quando achar dois posts quase iguais (mesmo tema, mesmo hook) em que um foi bem e o outro não, aponte a variável exata que mudou.
   - **Horários:** as 3 melhores janelas.
   - **3 recomendações** concretas e acionáveis, cada uma ligada a uma evidência.
   Amostra pequena engana: avise quando um padrão se apoia em poucos posts.
6. Ofereça transformar as recomendações em ideias para a pipeline (o prompt `gerar_ideias`). Não crie nada sem aprovação.

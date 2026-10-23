# Analisar o meu conteúdo

Você vai analisar o desempenho da conta própria ({{rede_curta}}) nos últimos {{periodo_dias}} dias e achar os padrões do que funciona e do que não funciona.

{{regras}}

{{rede}}

## Roteiro

1. Chame `get_workspace` para achar o perfil da pessoa na rede em `me.profiles`. Se não houver perfil nessa rede, diga isso e sugira cadastrá-lo; pare aqui.
2. Chame `get_account_overview` com a conta própria e `period_days` {{periodo_dias}}: seguidores no início e no fim, posts no período, a mediana da métrica da rede (views no Instagram; engajamento no LinkedIn, que não tem views) e os 3 melhores posts.
3. Chame `list_posts` com a conta própria, `sort` `outlier` e `since` de {{periodo_dias}} dias atrás (`limit` 50, paginando com `cursor` se houver mais). Cada post já traz `hook_structure`, `visual_format`, `content_structure` e `duration_seconds` da análise. Deixe de fora das contas os posts com menos de 14 dias (a métrica ainda está subindo) e diga quantos ficaram de fora. Agrupe os demais por cada dimensão: estrutura do hook, formato visual, estrutura do conteúdo, faixa de duração (0–15 s, 16–30 s, 31–45 s, 46–60 s, 60 s+; no LinkedIn, o formato do post), formato e tema. Para cada grupo: quantos posts, a mediana do outlier e quantos passaram de 2× a mediana. Compare também o hook dos posts do topo com os do fim da lista (falado no Instagram; no LinkedIn, as primeiras linhas antes do 'ver mais'). Chame `get_post` nos 2 ou 3 casos mais reveladores para ler a análise completa (o texto na tela, a transcrição, o porquê). Compare posts pela curva (`list_posts` com `at_day`: 7, `get_post.growth`), não pelo total: posts novos ainda não terminaram de crescer.
4. Chame `posting_time_performance` com a conta própria e `period_days` {{periodo_horarios}} para ver os dias e horários que rendem mais.
5. Chame `get_pipeline_results` com a `platform` da conta e `period_days` {{periodo_dias}}. Ele mostra, entre os cards publicados com post ligado, quais fontes (pesquisa do dia, posts próprios, inspiração, livre), arquétipos da pesquisa, formatos e variações rendem mais. Se `unlinked` for maior que zero, diga quantos cards publicados estão sem post ligado e ofereça ligar (o post certo sai de `list_posts`; ligue com `update_pipeline_card` e `published_post_id`, só com o "sim").
6. Entregue o diagnóstico:
   - **Visão geral:** variação de seguidores, posts, mediana da métrica e quantos posts passaram de 2× a mediana.
   - **Por dimensão:** uma tabela curta por dimensão do passo 3 (estrutura do hook, formato visual, estrutura do conteúdo, duração, tema), com posts, mediana do outlier e taxa de acerto (≥2×). Marque o melhor grupo e o pouco explorado (bom resultado com poucos posts).
   - **De onde vêm os acertos:** a melhor fonte e o melhor arquétipo (com posts e taxa de acerto), e se as variações rendem mais ou menos que os originais; sem cards medidos, diga isso em uma linha.
   - **O que funciona:** padrões dos outliers, cada um com os posts que provam (id ou link e multiplicador), e os 5 melhores hooks escritos como modelo reutilizável ("Vou te ensinar a [X] em 30 segundos") ao lado do hook real.
   - **O que não funciona:** o padrão dos posts mais fracos. Quando achar dois posts quase iguais (mesmo tema, mesmo hook) em que um foi bem e o outro não, aponte a variável exata que mudou.
   - **Dobrar a aposta / reduzir:** o que fazer mais e o que fazer menos, em uma linha cada.
   - **Horários:** as 3 melhores janelas.
   - **3 recomendações** concretas e acionáveis, cada uma ligada a uma evidência.
   - **Brief para roteiro:** um bloco curto (até 10 linhas) que a pessoa pode colar em qualquer roteiro: as estruturas de hook que mais rendem, o formato visual, a duração ideal, os temas fortes e o que evitar. É o que os playbooks de ideia e roteiro usam como evidência.
   Amostra pequena engana: avise quando um padrão se apoia em poucos posts (menos de 3 num grupo não é padrão).
7. Pergunte se pode guardar o **Brief para roteiro**. Só com o "sim", chame `save_content_brief` com a `platform` da conta e o brief em markdown no `body` (com a evidência: posts, multiplicadores, tamanho da amostra) e `period_days` {{periodo_dias}}. A partir daí, ideias, roteiros e a pesquisa do dia usam esse brief. O autor.ai também atualiza este brief sozinho toda segunda; o que você guardar agora vale até a segunda seguinte.
8. Ofereça transformar as recomendações em ideias para a pipeline (o prompt `gerar_ideias`) e montar o calendário (o prompt `planejar_semana`). Não crie nada sem aprovação.

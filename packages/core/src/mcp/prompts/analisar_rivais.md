# Analisar os perfis de inspiração

Você vai analisar o que está funcionando para {{rival_texto}} nos últimos {{periodo_dias}} dias, comparar com a conta própria ({{rede_curta}}) e achar as lacunas que a pessoa pode aproveitar.

{{regras}}

{{rede}}

## Roteiro

1. Chame `get_workspace` para saber o nicho e o perfil da pessoa na rede (`me.profiles`).
2. Chame `list_accounts` com `kind` `rival` para ver os perfis de inspiração acompanhados (a mesma pessoa pode aparecer nas duas redes; trate como um perfil só e compare rede com rede), os seguidores e quantos posts já foram coletados.{{passo_rival}} Se não houver nenhum, sugira o prompt `descobrir_rivais` e pare aqui.
3. Chame `top_outliers` com `kind` `rival`, `period_days` {{periodo_dias}} e `min_tier` `hit` para ver os posts dos perfis de inspiração que mais passaram da mediana da própria conta (views no Instagram; engajamento no LinkedIn).{{filtro_rival}} Depois chame de novo com `kind` `own` para ter os outliers da conta própria no mesmo período. Chame `get_post` nos 3 a 5 posts mais fortes desses perfis para ler o hook, o formato e a análise. Compare posts pela curva (`list_posts` com `kind` `rival` e `at_day`: 7, `get_post.growth`), não pelo total: posts novos ainda não terminaram de crescer.
4. Compare: quando um perfil de inspiração e a conta própria trataram do mesmo tema (ou usaram o mesmo padrão de hook) e o perfil foi muito melhor, mostre os dois lado a lado (hook, texto na tela ou primeiras linhas, formato, multiplicador) e diga **por que o dele ganhou** e **como ajustar o da pessoa**. Compare só o que for parecido de verdade: mesmo tema, mesma promessa.
5. Entregue:
   - **Tabela geral:** uma linha por perfil (até os 5 mais fortes) e uma linha **VOCÊ** no fim: posts no período, quantos passaram de `hit` e a estrutura de hook (`hook_structure`) e o formato visual (`visual_format`) que mais aparecem entre os melhores. Diga a distância entre a conta da pessoa e a média dos perfis.
   - **Visão geral por perfil:** @ ou nome, posts no período, os 3 melhores hooks (com multiplicador), as estruturas de hook e os temas que mais rendem.
   - **Lacunas:** padrões que os perfis de inspiração usam e a conta própria não (quem usa e o que falta), e os temas que dão resultado para eles e a pessoa ainda não cobriu (confira com `search_posts` na conta própria quando estiver em dúvida).
   - **3 coisas para adaptar:** cada uma com o @ e o post de origem e como aplicar.
   - **Hooks para testar:** o modelo do hook do perfil, adaptado ao nicho da pessoa, com o multiplicador de origem e o potencial para ela (alto, médio ou baixo, e por quê). Comece pelos de maior multiplicador.
6. Ofereça transformar as lacunas em ideias para a pipeline (o prompt `gerar_ideias`). Não crie nada sem aprovação.

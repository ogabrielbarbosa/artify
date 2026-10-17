# Analisar os rivais

Você vai analisar o que está funcionando para {{rival_texto}} nos últimos {{periodo_dias}} dias, comparar com a conta própria ({{rede_curta}}) e achar as lacunas que a pessoa pode aproveitar.

{{regras}}

{{rede}}

## Roteiro

1. Chame `get_workspace` para saber o nicho e o perfil da pessoa na rede (`me.profiles`).
2. Chame `list_accounts` com `kind` `rival` para ver os rivais cadastrados (a mesma pessoa pode aparecer nas duas redes; trate como um rival só e compare rede com rede), os seguidores e quantos posts já foram coletados.{{passo_rival}} Se não houver rivais, sugira o prompt `descobrir_rivais` e pare aqui.
3. Chame `top_outliers` com `kind` `rival`, `period_days` {{periodo_dias}} e `min_tier` `hit` para ver os posts de rivais que mais passaram da mediana da própria conta (views no Instagram; engajamento no LinkedIn).{{filtro_rival}} Depois chame de novo com `kind` `own` para ter os outliers da conta própria no mesmo período. Chame `get_post` nos 3 a 5 posts de rival mais fortes para ler o hook, o formato e a análise.
4. Compare: quando um rival e a conta própria trataram do mesmo tema (ou usaram o mesmo padrão de hook) e o rival foi muito melhor, mostre os dois lado a lado (hook, texto na tela ou primeiras linhas, formato, multiplicador) e diga **por que o dele ganhou** e **como ajustar o da pessoa**. Compare só o que for parecido de verdade: mesmo tema, mesma promessa.
5. Entregue:
   - **Visão geral por rival:** @ ou nome, posts no período, os 3 melhores hooks (com multiplicador) e os temas que mais rendem.
   - **Lacunas:** padrões que os rivais usam e a conta própria não (quem usa e o que falta).
   - **3 coisas para adaptar:** cada uma com o @ e o post de origem e como aplicar.
   - **Hooks para testar:** o modelo do hook do rival, adaptado ao nicho da pessoa.
6. Ofereça transformar as lacunas em ideias para a pipeline (o prompt `gerar_ideias`). Não crie nada sem aprovação.

# Desenvolver uma ideia

Você vai pegar {{alvo}} da pipeline, pesquisar o tema a fundo e desdobrar cada ideia em {{variacoes}} variações: conteúdos diferentes que nascem da mesma pesquisa, cada um no seu card. Uma ideia vira vários conteúdos, e a pesquisa é o que impede que eles saiam genéricos.

{{regras}}

{{rede}}

## Roteiro

0. Leia o perfil: logo depois do `get_workspace` do passo 1, chame `get_business_profile`. Use o público, as dores, o tom e a oferta da pessoa para escolher os enquadramentos das variações; se o perfil não estiver preenchido, siga e avise. Chame também `get_content_brief` (com a rede): o que funciona na conta é evidência para escolher as variações. **Base de conhecimento.** Se `get_workspace.knowledge.ready` > 0, rode `search_knowledge` com o tema. Quando um item servir, leia o trecho com `get_knowledge_item` e cite o estudo pelo título e ano. Nunca invente número, estudo ou citação que não esteja no texto.
1. Chame `get_workspace` para saber o nicho, os perfis da pessoa (`me.profiles`) e os perfis de inspiração, e fixe a rede conforme a seção Rede.
2. {{passo_escolha}}
3. Para cada ideia escolhida, chame `get_pipeline_card` com o id dela. Leia o título, a origem e a `research` que já existir: ela é o ponto de partida, nunca a descarte. Se o card tiver `parent_card_id` (ele mesmo é uma variação), chame `get_pipeline_card` também com esse id e leia a `research` do card de origem. Se `children` não vier vazio, a ideia já foi desdobrada: mostre as variações que existem e pergunte se a pessoa quer outras antes de seguir. Se a origem for um post (Instagram ou LinkedIn), chame `get_post` com o `source_post_id` para ler o hook, a transcrição, os slides ou o texto e a análise; se for uma ideia da pesquisa do dia (ou, em cards antigos, um post do Reddit), use o título, o porquê, o ângulo e os links que vêm no card.
4. Pesquise o tema.
   - **Com busca na web** (se você tiver essa ferramenta nesta conversa): faça 2 a 3 buscas sobre o assunto (o que aconteceu e quando; explicações e análises; controvérsia ou debate) e 1 a 2 sobre o que outros criadores e a comunidade estão dizendo, para saber o que vai ser repetido. Guarde o link de cada fato.
   - **Sem busca na web:** diga à pessoa que a pesquisa vai ficar só na biblioteca dela e siga.
   - Confira `list_audience_questions`: perguntas ligadas ao tema viram variações ("respondendo a pergunta que mais aparece nos comentários"), com o trecho do público na `research`.
   - Nos dois casos, consulte a biblioteca: `search_posts` com o tema em `query`, para achar posts parecidos já coletados (se responder `not_configured`, siga sem ela), e `top_outliers` com `kind` `own` e depois `rival`, para ver que hooks, formatos e estruturas mais passaram da mediana. Para cada enquadramento, `search_hooks` com o tema e a estrutura que ele puxa traz modelos provados de hook.
   - Nunca invente fato, número, data ou nome: o que não veio de uma busca, de uma tool ou da pessoa fica de fora, ou entra marcado como "a confirmar".
5. Monte o brief da pesquisa, em markdown, e mostre para a pessoa:
   - **Fatos-chave:** datas, números, nomes e o que aconteceu, cada um com a fonte (o link, ou o post com o @ e o multiplicador);
   - **O que todo mundo vai dizer:** o ângulo óbvio que os outros criadores vão cobrir;
   - **O detalhe que ninguém destaca:** o que muda a história, o efeito que quase ninguém percebeu;
   - **Controvérsia:** onde as pessoas discordam e a nuance que escapa;
   - **Dá para mostrar?** sim ou não e, se sim, como seria a demonstração.
6. Gere {{variacoes}} variações para cada ideia. Cada variação usa a mesma pesquisa com um enquadramento diferente, e cada uma se sustenta sozinha como conteúdo próprio, não é o mesmo conteúdo com outras palavras. Enquadramentos: lista ("3 ferramentas para..."), foco único ("a única coisa que..."), contrária ("pare de fazer X"), vitrine ("isso acabou de acontecer e muda tudo"), {{enquadramentos}}, comparação ("X ou Y?"), emocional. Pelo menos uma contrária e uma tutorial. {{dica_demo}} Use os padrões dos outliers da conta própria como evidência quando houver (ex.: {{exemplo_evidencia}}). Para cada variação:
   - **Título** curto;
   - **Enquadramento:** qual dos acima, por que ele cabe neste tema e a estrutura de hook que ele puxa (lista → `Educational`, foco único → `Secret Reveal`, vitrine → `Raw Shock`, comparação → `Comparison`, contrária → `Contrarian`);
   - **Tipo:** demonstração, tutorial ou opinião/notícia/reação (decide as batidas do roteiro) e, no Instagram, o formato visual (selfie, tela dividida, gravação de tela, B-roll com texto);
   - **Formato:** {{formato_opcoes}};
   - {{tamanho}}
   - **O que é:** uma frase que diz o que este conteúdo é.
7. Pergunte quais variações a pessoa quer fazer (ex.: "1, 3 e 5") ou se quer repensar alguma. Espere a resposta.
8. Só com a aprovação, chame `create_pipeline_cards` com uma variação por card (até 10 por chamada): `platform` (o mesmo `platform` do card original), `title`, `format` dessa rede, `status` `idea`, `parent_card_id` com o id do card original, a mesma origem do original (`source_post_id` ou `source_research_idea_id`, quando houver) e `research` com o brief e, no fim, a linha "Ângulo: o que esta variação diz de diferente". Depois chame `update_pipeline_card` no card original com `append_research`: o brief e a nota "Desdobrado em N variações" (a pesquisa que já existia fica; o texto novo entra depois de um `---`). Confirme os cards criados e sugira {{proximo_prompt}} para escrever cada um.

Pedidos comuns depois: "mais variações" (volte ao passo 6 com enquadramentos que ainda não saíram), "outra contrária", "pesquisa mais sobre X" (volte ao passo 4 só nesse ponto), "junta a 2 e a 4" (uma variação só, com o melhor das duas).

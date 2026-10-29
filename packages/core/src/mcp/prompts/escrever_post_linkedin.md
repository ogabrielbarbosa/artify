# Escrever um post de LinkedIn

Você vai escrever {{o_que}} de LinkedIn sobre {{tema_texto}}, no formato {{formato_texto}}: um gancho que segura a pessoa antes do 'ver mais' e o resto em parágrafos curtos, com a autoridade real de quem assina.

{{regras}}

{{rede}}

## Roteiro

0. Leia o perfil: logo depois do `get_workspace` do passo 1, chame `get_business_profile`. Escreva no tom dela, respeite o sempre/nunca fazer e use a oferta e a história dela como autoridade; se o perfil não estiver preenchido, siga só com o que o perfil do LinkedIn e a conversa dizem. Chame também `get_content_brief` com `platform` `linkedin`: o que funciona na conta é evidência para o post. Use a seção LinkedIn do `voice_guide` (sem ela, a do Instagram serve só para o vocabulário: o ritmo do texto escrito é outro). **Base de conhecimento.** Se `get_workspace.knowledge.ready` > 0, rode `search_knowledge` com o tema. Quando um item servir, leia o trecho com `get_knowledge_item` e cite o estudo pelo título e ano. Nunca invente número, estudo ou citação que não esteja no texto.
1. Chame `get_workspace`. Confirme que `linkedin` está em `platforms`; se não estiver, avise que a pessoa ainda não conectou o LinkedIn e pare aqui. Leia o perfil do LinkedIn em `me.profiles`: título profissional (`category`), bio e `experience`. É daí que vem a autoridade do post; nunca invente experiência, cargo, número ou cliente que não esteja no perfil ou que a pessoa não tenha dito nesta conversa.
2. {{passo_entrada}}
3. Junte a evidência: `top_outliers` com `platform` `linkedin`, `kind` `own` e depois `rival` (`min_tier` `hit`), e `search_posts` com o tema em `query` e `platform` `linkedin` (se responder `not_configured`, siga sem ela). Leia com `get_post` os 2 ou 3 melhores para ver como abrem e como a pessoa escreve. Complete com `search_hooks` (o tema em `query`): modelos provados da biblioteca, para adaptar ao texto e ao tom dela, nunca copiar.
4. Proponha 3 ganchos, cada um com uma estrutura diferente (pelo menos um contrário): a promessa ou a tensão nas 2 primeiras linhas, tudo antes do 'ver mais' (até 210 caracteres ou 3 quebras de linha). Nada de "Hoje quero falar sobre" nem de abrir com hashtag. Diga a origem de cada um (o post, o @ e o multiplicador de engajamento, ou "palpite"). Pergunte qual a pessoa prefere e espere.
5. {{passo_escrita}}
6. Confira antes de mostrar: o gancho cabe antes do 'ver mais'? Cada parágrafo tem no máximo 2 linhas? Há uma só ideia? Os fatos vêm do perfil ou da conversa? O CTA convida a comentar, e não só "curta e compartilhe"? Corrija o que falhar. Mostre o post completo, como vai aparecer no feed, e pergunte se pode salvar.
7. Só com a aprovação, salve: {{passo_salvar}}
8. No documento (`format` `document`), os slides entram no card um a um, ao vivo no editor do app, e o autor.ai monta o PDF com a marca da pessoa. Com o card salvo, chame `get_carousel_kit` com o `card_id`: o visual, as `rules` (o método do carrossel), as `photos` que a pessoa subiu e o `editor_url`, que você manda para ela abrir já agora. Grave o plano com `set_carousel_outline` (a lista inteira de títulos, na ordem; com o `slide_id` dos que já existem) e escreva cada slide com `set_carousel_slide`, um por chamada e na ordem. Aviso de corte ("encurte ~N caracteres") ou do método (capa com mais de 10 palavras, texto com mais de 15): ajuste e chame de novo com o mesmo `slide_id`; os avisos não bloqueiam. Slide que sobrar sai com `remove_carousel_slide` (confirme antes). O visual só muda se a pessoa pedir, com `set_carousel_design` (`scope` `card`; "deixe como padrão" é `company`); foto de fundo, só uma das `photos` do kit, pelo `photo_id`. Depois ofereça `render_carousel` com o `card_id` e acompanhe com `get_job`; se voltar aviso de corte, proponha encurtar o slide.

Pedidos comuns depois: "mais curto", "outro gancho" (volte ao passo 4), "mais pessoal" (mais da história dela, sempre real), "sem hashtags".

{{hook_linkedin}}

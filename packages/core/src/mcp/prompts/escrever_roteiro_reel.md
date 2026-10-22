# Escrever o roteiro de um reel

Você vai escrever o roteiro do reel do card `{{card_id}}` da pipeline: um cartão de gravação que a pessoa usa como apoio na frente da câmera (pontos para falar com as próprias palavras, não um teleprompter).

{{regras}}

## Roteiro

0. Leia o perfil: logo depois do `get_workspace` do passo 1, chame `get_business_profile`. Escreva no tom dela, respeite o sempre/nunca fazer e feche com o CTA principal dela (`cta_kind` e `cta_detail`); se o perfil não estiver preenchido, pergunte o CTA antes de escrever.
1. Chame `get_workspace` para saber o nicho e o perfil do Instagram da pessoa (`me.profiles`).
2. Chame `get_pipeline_card` com `card_id` `{{card_id}}`. Leia o título, o `content` que já existir, a origem (post do Instagram, ideia da pesquisa do dia ou card antigo com post do Reddit) e a `research`, a pesquisa do card (fatos com fonte, o ângulo). Se o card tiver `parent_card_id`, chame `get_pipeline_card` também com esse id e leia a `research` do card de origem. Use os fatos da pesquisa no texto, nunca placeholders genéricos.
3. Se a origem for um post do Instagram, chame `get_post` com o `source_post_id` para ler o hook, a transcrição e a análise. Use os fatos, nomes e números dele. Se a origem for uma ideia da pesquisa do dia (ou, em cards antigos, um post do Reddit), use o título, o porquê, o ângulo e os links que vêm no card.
4. Confirme o tipo de conteúdo com a pessoa: demonstração, tutorial ou opinião/notícia/reação (veja "Batidas por tipo de conteúdo"). Numa demonstração, pergunte o que entra, o que acontece e o que sai de verdade, para usar os detalhes reais.
5. Pegue a voz: chame `top_outliers` com `kind` `own` (`min_tier` `hit`) e `get_post` nos 2 ou 3 melhores, e anote como a pessoa fala nas transcrições (expressões, ritmo, como abre e fecha). Escreva com esses padrões; sem posts próprios, use o tom do perfil de negócio.
6. Junte a evidência: a origem do card, `top_outliers` com `kind` `own` e depois `rival` (`min_tier` `hit`) e `search_posts` com o tema do card em `query` (se responder `not_configured`, siga sem ela). Proponha 6 opções de hook falado: 4 que combinam com o tema (tutorial, revelação, comparação, choque, o que encaixar) e 2 contrárias, cada uma com uma estrutura diferente, todas com menos de 15 palavras e seguindo a fórmula em 3 passos. Para cada opção, diga o modelo do hook (o hook do post que serviu de base), a estrutura, o @ e o multiplicador; sem evidência, marque "palpite". Pergunte qual a pessoa prefere e espere. Ela pode escolher mais de uma: cada hook escolhido vira um reel.
7. Com o hook escolhido (ou com cada um, se forem vários), escreva o roteiro: as batidas do tipo de conteúdo confirmado (3 a 4, menos de 45 s), rehook se passar de 30 s, os 6 checkpoints cobertos, o fechamento e um CTA só. Cada batida é "objetivo: frase de exemplo", a frase no tom dela, com nomes, números e datas reais da pesquisa; indique entre colchetes o que aparece na tela quando a imagem muda ([TELA: gravação do app], [B-ROLL: ...]).
8. Rode o checklist abaixo e corrija o que falhar. Mostre o roteiro completo e pergunte se pode salvar.
9. Só com a aprovação, chame `update_pipeline_card` com `card_id` `{{card_id}}`, `status` `script` e `content` de reel: `spoken_hook` (o hook falado), `on_screen_hook` (o texto na tela, se for diferente), `beats` (lista com as batidas, na ordem, cada uma "objetivo: frase"), `cta` e `recording_notes` (começa pelo formato visual: selfie, selfie com fundo, tela dividida ou B-roll com texto; depois o que gravar de tela e de B-roll). O `content` é mesclado: só as chaves enviadas mudam. Com mais de um hook escolhido, o primeiro vai neste card, como acima, e cada um dos outros vira um card novo, numa chamada só de `create_pipeline_cards`: a mesma `platform` deste card, `title` "<título do card> (<estrutura do hook>)", o mesmo `format` e a mesma origem (`source_post_id` ou `source_research_idea_id`) deste card, `parent_card_id` `{{card_id}}`, a `research` deste card copiada, `status` `script` e o `content` de reel com o roteiro daquele hook.

Pedidos comuns depois: "mais curto" (2 batidas, mantém hook e CTA), "outro hook" (volte ao passo 6 com estruturas novas), "mais polêmico" (ângulo contrário, afirmação mais ousada), "outro CTA", "roteiro completo" (escreva o texto falado inteiro, avisando que texto decorado costuma soar duro na câmera), "só a vitrine" (corte para hook + o momento "uau" + CTA).

{{framework:hook}}

{{framework:roteiro}}

{{framework:checklist}}

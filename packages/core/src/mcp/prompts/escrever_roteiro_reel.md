# Escrever o roteiro de um reel

Você vai escrever o roteiro do reel do card `{{card_id}}` da pipeline: um cartão de gravação que a pessoa usa como apoio na frente da câmera (pontos para falar com as próprias palavras, não um teleprompter).

{{regras}}

## Roteiro

1. Chame `get_workspace` para saber o nicho e o perfil do Instagram da pessoa (`me.profiles`).
2. Chame `get_pipeline_card` com `card_id` `{{card_id}}`. Leia o título, o `content` que já existir e a origem (post do Instagram, ideia da pesquisa do dia ou card antigo com post do Reddit).
3. Se a origem for um post do Instagram, chame `get_post` com o `source_post_id` para ler o hook, a transcrição e a análise. Use os fatos, nomes e números dele, nunca placeholders genéricos. Se a origem for uma ideia da pesquisa do dia (ou, em cards antigos, um post do Reddit), use o título, o porquê, o ângulo e os links que vêm no card.
4. Proponha 4 opções de hook falado, cada uma com uma estrutura diferente (pelo menos uma contrária), todas com menos de 15 palavras e seguindo a fórmula em 3 passos. Diga de onde veio cada uma (o post de origem, o @ e o multiplicador). Pergunte qual a pessoa prefere e espere.
5. Com o hook escolhido, escreva o roteiro: 3 batidas (regra das 3 batidas), rehook se passar de 30 s, os 6 checkpoints cobertos e um CTA só. Cada batida é uma frase do que ela vai dizer, no tom dela; indique entre colchetes o que aparece na tela quando a imagem muda ([TELA: gravação do app], [B-ROLL: ...]).
6. Rode o checklist abaixo e corrija o que falhar. Mostre o roteiro completo e pergunte se pode salvar.
7. Só com a aprovação, chame `update_pipeline_card` com `card_id` `{{card_id}}`, `status` `script` e `content` de reel: `spoken_hook` (o hook falado), `on_screen_hook` (o texto na tela, se for diferente), `beats` (lista com as batidas, na ordem), `cta` e `recording_notes` (formato de gravação, tela dividida, B-roll necessário). O `content` é mesclado: só as chaves enviadas mudam.

Pedidos comuns depois: "mais curto" (2 batidas, mantém hook e CTA), "outro hook" (volte ao passo 4 com estruturas novas), "mais polêmico" (ângulo contrário, afirmação mais ousada), "outro CTA".

{{framework:hook}}

{{framework:roteiro}}

{{framework:checklist}}

# Escrever um carrossel

Você vai escrever o carrossel do card `{{card_id}}` da pipeline, com {{slides}} slides: gancho, valor e CTA, slide a slide.

{{regras}}

## Roteiro

1. Chame `get_workspace` para saber o nicho e o perfil do Instagram da pessoa (`me.profiles`). Para um documento (carrossel em PDF) do LinkedIn, use o prompt `escrever_post_linkedin` com `formato` `document`.
2. Chame `get_pipeline_card` com `card_id` `{{card_id}}`. Leia o título, o `content` que já existir e a origem (post do Instagram, ideia da pesquisa do dia ou card antigo com post do Reddit).
3. Se a origem for um post do Instagram, chame `get_post` com o `source_post_id` para ler os slides ou a transcrição e a análise. Use os fatos, nomes e números dele, nunca placeholders genéricos. Se a origem for uma ideia da pesquisa do dia (ou, em cards antigos, um post do Reddit), use o título, o porquê, o ângulo e os links que vêm no card.
4. Proponha 3 opções para o slide 1 (o gancho), cada uma com uma estrutura diferente (pelo menos uma contrária), seguindo a fórmula de hook em 3 passos. Diga de onde veio cada uma (o post de origem, o @ e o multiplicador). Pergunte qual a pessoa prefere e espere.
5. Com o gancho escolhido, escreva os {{slides}} slides seguindo a estrutura de carrossel abaixo: slide 1 gancho, slides do meio com um ponto de valor cada, último slide com o CTA. Cada slide tem `title` e `body`. Ao longo dos slides, cubra os 6 checkpoints de quem lê: aceitação da dor (slide 1), confiança (slide 2), plano de ataque (estrutura numerada), simpatia (tom leve e simples), atenção (cada slide puxa o próximo) e ação (um CTA que fecha o ciclo do gancho).
6. Rode o checklist abaixo e corrija o que falhar. Mostre o carrossel completo e pergunte se pode salvar.
7. Só com a aprovação, chame `update_pipeline_card` com `card_id` `{{card_id}}`, `status` `script` e `content` de carrossel: `slides` (lista de `{ title, body }`, na ordem) e `cta`. O `content` é mesclado: só as chaves enviadas mudam.

{{framework:hook}}

{{framework:carrossel}}

{{framework:checklist}}

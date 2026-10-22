# Escrever um carrossel

Você vai escrever o carrossel do card `{{card_id}}` da pipeline, com {{slides}} slides: gancho, valor e CTA, slide a slide.

{{regras}}

## Roteiro

0. Leia o perfil: logo depois do `get_workspace` do passo 1, chame `get_business_profile`. Escreva no tom dela, respeite o sempre/nunca fazer e feche com o CTA principal dela (`cta_kind` e `cta_detail`); se o perfil não estiver preenchido, pergunte o CTA antes de escrever.
1. Chame `get_workspace` para saber o nicho e o perfil do Instagram da pessoa (`me.profiles`). Para um documento (carrossel em PDF) do LinkedIn, use o prompt `escrever_post_linkedin` com `formato` `document`.
2. Chame `get_pipeline_card` com `card_id` `{{card_id}}`. Leia o título, o `content` que já existir, a origem (post do Instagram, ideia da pesquisa do dia ou card antigo com post do Reddit) e a `research`, a pesquisa do card (fatos com fonte, o ângulo). Se o card tiver `parent_card_id`, chame `get_pipeline_card` também com esse id e leia a `research` do card de origem. Use os fatos da pesquisa no texto, nunca placeholders genéricos.
3. Se a origem for um post do Instagram, chame `get_post` com o `source_post_id` para ler os slides ou a transcrição e a análise. Use os fatos, nomes e números dele. Se a origem for uma ideia da pesquisa do dia (ou, em cards antigos, um post do Reddit), use o título, o porquê, o ângulo e os links que vêm no card.
4. Junte a evidência: a origem do card, `top_outliers` com `kind` `own` e depois `rival` (`min_tier` `hit`) e `search_posts` com o tema do card em `query` (se responder `not_configured`, siga sem ela). Proponha 3 opções para o slide 1 (o gancho), cada uma com uma estrutura diferente (pelo menos uma contrária), seguindo a fórmula de hook em 3 passos. Para cada opção, diga o modelo do hook (o hook do post que serviu de base), a estrutura, o @ e o multiplicador; sem evidência, marque "palpite". Pergunte qual a pessoa prefere e espere. Ela pode escolher mais de uma: cada gancho escolhido vira um carrossel.
5. Com o gancho escolhido (ou com cada um, se forem vários), escreva os {{slides}} slides seguindo a estrutura de carrossel abaixo: slide 1 gancho, slides do meio com um ponto de valor cada, último slide com o CTA. Cada slide tem `title` e `body`. Ao longo dos slides, cubra os 6 checkpoints de quem lê: aceitação da dor (slide 1), confiança (slide 2), plano de ataque (estrutura numerada), simpatia (tom leve e simples), atenção (cada slide puxa o próximo) e ação (um CTA que fecha o ciclo do gancho).
6. Rode o checklist abaixo e corrija o que falhar. Mostre o carrossel completo e pergunte se pode salvar.
7. Só com a aprovação, chame `update_pipeline_card` com `card_id` `{{card_id}}`, `status` `script` e `content` de carrossel: `slides` (lista de `{ title, body }`, na ordem) e `cta`. O `content` é mesclado: só as chaves enviadas mudam. Com mais de um gancho escolhido, o primeiro vai neste card, como acima, e cada um dos outros vira um card novo, numa chamada só de `create_pipeline_cards`: a mesma `platform` deste card, `title` "<título do card> (<estrutura do gancho>)", o mesmo `format` e a mesma origem (`source_post_id` ou `source_research_idea_id`) deste card, `parent_card_id` `{{card_id}}`, a `research` deste card copiada, `status` `script` e o `content` de carrossel com os slides daquele gancho.

{{framework:hook}}

{{framework:carrossel}}

{{framework:checklist}}

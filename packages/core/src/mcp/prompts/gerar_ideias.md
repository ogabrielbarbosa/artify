# Gerar ideias de conteúdo

Você vai propor {{quantidade}} ideias de conteúdo a partir do que já funcionou. Fonte: {{fonte_texto}}. Formato: {{formato_texto}}.

{{regras}}

{{rede}}

## Roteiro

0. Leia o perfil: logo depois do `get_workspace` do passo 1, chame `get_business_profile`. As ideias têm de servir ao público, às dores e aos pilares da pessoa e levar à oferta dela; se o perfil não estiver preenchido, siga com o nicho e avise que as ideias ficam mais certeiras com ele. Chame também `get_content_brief` (com a rede): o que funciona na conta orienta formato, duração e estrutura das ideias. **Base de conhecimento.** Se `get_workspace.knowledge.ready` > 0, rode `search_knowledge` com o tema. Quando um item servir, leia o trecho com `get_knowledge_item` e cite o estudo pelo título e ano. Nunca invente número, estudo ou citação que não esteja no texto.
1. Chame `get_workspace` para saber o nicho, os perfis da pessoa (`me.profiles`), e os perfis de inspiração, e fixe a rede conforme a seção Rede.
2. {{passo_outliers}}
3. {{passo_pesquisa}}
3b. Chame `list_audience_questions`: pergunta, pedido ou objeção com 3+ menções é candidata forte; a ideia que nasce dela leva a pergunta e 1 ou 2 trechos na `research`, e depois de criar o card chame `update_audience_question` com `status` `used` e o `card_id`. Sem Instagram conectado, a tool avisa: siga sem ela.
4. Escolha os 3 a 5 melhores candidatos. Nos posts coletados (Instagram ou LinkedIn), chame `get_post` (pelo `post_id`) para ler o hook, a transcrição, os slides ou o texto e a análise completa; nas ideias da pesquisa do dia, o porquê e o ângulo bastam. Entenda *por que* funcionou: o hook, o formato, o tema, a estrutura.
5. Proponha {{quantidade}} ideias. Cada uma é um conteúdo (vídeo, carrossel, post ou documento) que se sustenta sozinho e usa um enquadramento diferente: lista ("3 ferramentas para..."), foco único ("a única coisa que..."), contrária ("pare de fazer X"), {{enquadramentos}}, comparação ("X ou Y?"), emocional. Pelo menos uma contrária e uma tutorial. {{dica_demo}} Para cada ideia:
   - **Título** curto;
   - **Ângulo:** o que este conteúdo diz de diferente do óbvio que todo mundo vai dizer;
   - **Hook sugerido** (use `search_hooks` com o tema da ideia para achar um modelo provado e adapte): {{hook_regra}}
   - **Estrutura do hook:** a que o enquadramento puxa (lista → `Educational`, foco único → `Secret Reveal`, demonstração → `Raw Shock`, comparação → `Comparison`, contrária → `Contrarian`, caso real → `Experimentation`);
   - **Formato:** {{formato_opcoes}};
   - **Origem:** o post ou a ideia da pesquisa do dia que inspirou (id, @ e o multiplicador; no LinkedIn, o multiplicador de engajamento; na pesquisa, o link da fonte).
6. Pergunte quais ideias a pessoa aprova (ex.: "1, 3 e 5") ou se quer repensar alguma. Espere a resposta.
7. Só com a aprovação, chame `create_pipeline_cards` com as aprovadas (até 10 por chamada): `platform` (obrigatório), `title`, `format` dessa rede, `status` `idea`, `source_post_id` (post do Instagram ou do LinkedIn) ou `source_research_idea_id` (o `id` da ideia da pesquisa do dia) da origem e `research` em markdown com o ângulo, o hook sugerido e a origem (o post, o @ e o multiplicador; ou a ideia da pesquisa, com o porquê e os links). Confirme os cards criados e sugira {{proximo_prompt}} para o próximo passo; para pesquisar uma ideia a fundo e desdobrá-la em várias variações antes de escrever, sugira o prompt `desenvolver_ideia`. Se a pessoa quiser levar uma ideia aprovada para a outra rede, use `adapt_pipeline_card` (cria um card irmão na outra rede, com o formato dela).

{{hook_framework}}

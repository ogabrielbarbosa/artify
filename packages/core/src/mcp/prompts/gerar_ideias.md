# Gerar ideias de conteúdo

Você vai propor {{quantidade}} ideias de conteúdo a partir do que já funcionou. Fonte: {{fonte_texto}}. Formato: {{formato_texto}}.

{{regras}}

{{rede}}

## Roteiro

1. Chame `get_workspace` para saber o nicho, os perfis da pessoa (`me.profiles`), os perfis de inspiração e os subreddits, e fixe a rede conforme a seção Rede.
2. {{passo_outliers}}
3. {{passo_reddit}}
4. Escolha os 3 a 5 melhores candidatos. Nos posts coletados (Instagram ou LinkedIn), chame `get_post` (pelo `post_id`) para ler o hook, a transcrição, os slides ou o texto e a análise completa; nos do Reddit, o título e o trecho bastam. Entenda *por que* funcionou: o hook, o formato, o tema, a estrutura.
5. Proponha {{quantidade}} ideias. Cada uma é um conteúdo (vídeo, carrossel, post ou documento) que se sustenta sozinho e usa um enquadramento diferente: lista ("3 ferramentas para..."), foco único ("a única coisa que..."), contrária ("pare de fazer X"), {{enquadramentos}}, comparação ("X ou Y?"), emocional. Pelo menos uma contrária e uma tutorial. {{dica_demo}} Para cada ideia:
   - **Título** curto;
   - **Ângulo:** o que este conteúdo diz de diferente do óbvio que todo mundo vai dizer;
   - **Hook sugerido:** {{hook_regra}}
   - **Formato:** {{formato_opcoes}};
   - **Origem:** o post ou o post do Reddit que inspirou (id, @ ou r/, e o multiplicador; no LinkedIn, o multiplicador de engajamento).
6. Pergunte quais ideias a pessoa aprova (ex.: "1, 3 e 5") ou se quer repensar alguma. Espere a resposta.
7. Só com a aprovação, chame `create_pipeline_cards` com as aprovadas (até 10 por chamada): `platform` (obrigatório), `title`, `format` dessa rede, `status` `idea`, `source_post_id` (post do Instagram ou do LinkedIn) ou `source_reddit_post_id` (post do Reddit) da origem e `research` em markdown com o ângulo, o hook sugerido e a origem (o post, o @ e o multiplicador). Confirme os cards criados e sugira {{proximo_prompt}} para o próximo passo; para pesquisar uma ideia a fundo e desdobrá-la em várias variações antes de escrever, sugira o prompt `desenvolver_ideia`. Se a pessoa quiser levar uma ideia aprovada para a outra rede, use `adapt_pipeline_card` (cria um card irmão na outra rede, com o formato dela).

{{hook_framework}}

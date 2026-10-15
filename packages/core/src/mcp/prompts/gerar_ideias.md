# Gerar ideias de conteúdo

Você vai propor {{quantidade}} ideias de conteúdo a partir do que já funcionou. Fonte: {{fonte_texto}}. Formato: {{formato_texto}}.

{{regras}}

## Roteiro

1. Chame `get_workspace` para saber o nicho, a conta própria, os rivais e os subreddits.
2. {{passo_outliers}}
3. {{passo_reddit}}
4. Escolha os 3 a 5 melhores candidatos. Nos do Instagram, chame `get_post` (pelo `post_id`) para ler o hook, a transcrição ou os slides e a análise completa; nos do Reddit, o título e o trecho bastam. Entenda *por que* funcionou: o hook, o formato, o tema, a estrutura.
5. Proponha {{quantidade}} ideias. Cada uma é um vídeo ou carrossel que se sustenta sozinho e usa um enquadramento diferente: lista ("3 ferramentas para..."), foco único ("a única coisa que..."), contrária ("pare de fazer X"), demonstração ("olha o que isso faz"), tutorial ("vou te ensinar a... em 30 segundos"), comparação ("X ou Y?"), emocional. Pelo menos uma contrária e uma tutorial. Mostrar algo na tela rende mais que só opinar. Para cada ideia:
   - **Título** curto;
   - **Ângulo:** o que este conteúdo diz de diferente do óbvio que todo mundo vai dizer;
   - **Hook sugerido:** menos de 15 palavras, seguindo a fórmula abaixo;
   - **Formato:** `reel` ou `carousel`;
   - **Origem:** o post ou o post do Reddit que inspirou (id, @ ou r/, e o multiplicador).
6. Pergunte quais ideias a pessoa aprova (ex.: "1, 3 e 5") ou se quer repensar alguma. Espere a resposta.
7. Só com a aprovação, chame `create_pipeline_cards` com as aprovadas (até 10 por chamada): `title`, `format`, `status` `idea` e `source_post_id` (post do Instagram) ou `source_reddit_post_id` (post do Reddit) da origem. Confirme os cards criados e sugira o prompt `escrever_roteiro_reel` ou `escrever_carrossel` para o próximo passo.

## Fórmula de hook (resumo)

{{framework:hook}}

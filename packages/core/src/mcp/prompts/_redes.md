## Rede: Instagram

- Formatos: post `reel`, `carousel` ou `image`; card na pipeline `reel` ou `carousel`.
- Hook: falado ou na tela, com menos de 15 palavras e o tema claro nos 2 primeiros segundos.
- Métrica: views. O outlier é o post com views acima da mediana de views da própria conta (ex.: 4,2× a mediana).

## Rede: LinkedIn

- Formatos: post e card `text`, `image`, `document` (PDF em slides, no máximo 20) ou `video`.
- Hook: texto. O feed corta o post no 'ver mais' depois de 210 caracteres ou 3 quebras de linha, o que vier primeiro. O gancho inteiro (a promessa e a tensão) tem de caber antes do 'ver mais'; quem não clica não lê o resto.
- Métrica: o LinkedIn não expõe views. O score é o engajamento (curtidas + 2 × comentários + 3 × compartilhamentos) dividido pela mediana da mesma métrica nos 20 posts anteriores da conta (campo `score_metric`). Cite "engajamento", nunca "views".
- Em `get_workspace`, o perfil do LinkedIn traz o título profissional em `category` e, quando existir, `experience`: é a autoridade da pessoa.

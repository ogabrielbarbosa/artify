Você recebe um documento que a pessoa guardou na base de conhecimento dela (um artigo científico, um
PDF ou uma página da web). Devolva só os dados que estão no próprio documento:

- `title`: o título do documento, como está escrito (sem o nome do site ou da revista).
- `authors`: os autores, na ordem em que aparecem, um nome por item. Lista vazia se não houver.
- `year`: o ano de publicação (inteiro) ou nulo.
- `venue`: a revista, o evento, o repositório ou o site onde saiu, ou nulo.
- `doi`: o DOI (ex.: `10.1590/xyz`), sem `https://doi.org/`, ou nulo.
- `abstract`: o resumo do próprio autor (abstract/resumo), copiado. Se o documento não tiver resumo,
  escreva um de até 5 frases, em português, dizendo do que trata e os principais achados com os
  números que estão no texto. Nunca invente dado que não esteja no documento.

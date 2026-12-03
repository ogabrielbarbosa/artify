# Fontes e emoji do carrossel

- **Inter**, **Montserrat** e **Lora**, pesos 400 e 700, TTF estáticos baixados
  do Google Fonts por `scripts/fetch-fonts.mjs` (CSS API). Licença SIL Open Font
  License 1.1: `OFL-inter.txt`, `OFL-montserrat.txt`, `OFL-lora.txt`. Inter é a
  fonte de reserva das outras duas.
- **Emoji:** Twemoji (`@twemoji/svg` 15.0.0), © Twitter, Inc. e colaboradores,
  licença CC-BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Os SVGs são
  lidos do pacote em tempo de render.
- **Poppins, DM Sans, Space Grotesk, Playfair Display, Merriweather, Archivo e
  IBM Plex Sans**, pesos 400 e 700, WOFF do subconjunto latin do `@fontsource/<pacote>@5`
  (jsDelivr: `files/<pacote>-latin-{400,700}-normal.woff`). O satori e o
  opentype.js leem WOFF (não WOFF2). Licença SIL OFL 1.1 de cada um em
  `OFL-<família>.txt` (o `LICENSE` do pacote).
- **Archivo Expanded** (chave `archivo-expanded`, título do estilo Impacto do Canva): instâncias
  estáticas largas (`wdth` 125) do Archivo, TTF do Google Fonts (CSS API,
  `family=Archivo:wdth,wght@125,500;125,800`). O "400" é o **Medium** (500) e o "700" é o
  **ExtraBold** (800): é o que mais se aproxima das capas do Gabriel (título pesado e largo, linha de
  apoio média), comparado lado a lado com Archivo Black, Anton, Bebas Neue, Unbounded, Lexend Exa,
  Krona One e Dela Gothic One. Licença SIL OFL 1.1 em `OFL-archivo-expanded.txt`.

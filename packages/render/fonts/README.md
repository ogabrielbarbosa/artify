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

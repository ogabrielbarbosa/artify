# Canva: editor de carrossel no app de desktop

Data: 2026-11-30 · Branch: `video-editing` · Status: aprovado no caminho (A); documento para aprovação.

## Intenção

O Gabriel quer, dentro do app de desktop **artify** (`apps/video-editing`), uma área **Canva** só para
carrossel (imagem para conteúdo, nada além disso). Os slides ficam lado a lado, colados, num fundo com
zoom (aproximar, afastar, ver a divisão entre eles); ele escolhe a proporção, encaixa elementos (texto,
imagem, imagem de fundo, forma) e parte de **estilos prontos** (o "Twitter" é um deles), podendo criar os
seus. Quando ele pede ao assistente pelo **MCP**, o carrossel nasce **dentro dessa tela e aparece ao vivo**.
Cada carrossel é ligado a um card da pipeline: o conteúdo sai pronto para publicar.

Palavras dele: "como se fosse um Canva mesmo", "de forma simples", "como se o aplicativo valesse US$ 1 bilhão".

## Metas

- Seção **Canva** na barra lateral do app (⌘4), com a lista dos carrosséis (cards `carousel` do Instagram
  e `document` do LinkedIn) e o editor.
- Editor: páginas lado a lado num fundo infinito, zoom (botões, ⌘+/⌘−, ⌘0 ajustar, pinça e ⌘+rolagem),
  arrastar o fundo (espaço+arrastar ou dois dedos), divisão entre páginas visível.
- Proporção do carrossel: 1:1, 4:5 (padrão), 3:4 e 9:16 (largura base 1080 px).
- Elementos: **texto**, **imagem**, **forma** (retângulo, círculo, linha) e **fundo** da página (cor ou
  imagem, com escurecer). Selecionar, mover, redimensionar, girar, editar texto no lugar, ordem das camadas,
  duplicar, apagar, guias de alinhamento (centro e bordas da página e de outros elementos).
- Desfazer/refazer (⌘Z/⇧⌘Z), copiar/colar, seleção múltipla com Shift.
- Páginas: adicionar (escolhendo o layout do estilo), duplicar, apagar, reordenar.
- **Estilos**: modelos com layouts de página (capa, conteúdo, final). Prontos do sistema (Twitter,
  Editorial, Bold, Minimal) e os da pessoa ("Salvar como estilo" a partir do carrossel aberto).
  Aplicar um estilo a um carrossel existente remonta as páginas mantendo os textos por papel.
- **MCP**: ferramentas para o assistente montar o carrossel no Canva (estilo, proporção, páginas, textos,
  fundo); cada escrita aparece ao vivo no app aberto.
- **Exportar**: o app gera as imagens (JPEG 1080 px de largura; PDF para documento do LinkedIn) e as grava
  como mídia do card, prontas para "Publicar" / agendar pelo fluxo que já existe.

## Fora do escopo (não metas)

- Recursos de Photoshop: máscaras, filtros, pincel, efeitos de imagem, camadas com modo de mesclagem.
- Gerar imagem com IA (regra do projeto: nunca IA de imagem).
- Editar o Canva no site. O site só mostra que o carrossel é do Canva e oferece "Abrir no app".
- Converter carrosséis antigos (formato único "Tweet") para o Canva automaticamente.
- Colaboração de duas pessoas ao mesmo tempo (só pessoa + assistente).
- Animações, vídeo, GIF.

## Anti-metas (falharia mesmo funcionando)

- Ficar complicado: a tela tem de ser tão simples quanto o Canva (barra de ferramentas pequena, painel do
  elemento selecionado, nada de dezenas de abas).
- O assistente escrever e a pessoa não ver ao vivo, ou a edição da pessoa sumir por causa de uma escrita
  do assistente.
- Texto saindo da página sem aviso.

## Restrições

- **Leitura pelo Supabase, ação pela API** (regra do repo): o app lê o card com o JWT e escreve pelo
  `apps/api`; o MCP chama os mesmos casos de uso do `packages/core`. Um caso de uso, dois transportes.
- Tenancy por `company_id` + RLS; coluna nova editável precisa de `grant update ... to app_user`;
  `origin`/`origin_detail` em tudo que é criado; `card_activity` para o ao vivo.
- Nada de IA de imagem; fontes só as 10 OFL que o `packages/render` já embute (as mesmas no app).
- Imagens da pessoa: a biblioteca `carousel_photo` que já existe (bucket privado `carousel-photos`, JPEG
  até 5 MB, upload por URL assinada). O app converte PNG/HEIC para JPEG antes de subir.
- Deploy na VPS: migration por `supabase db push` pelo túnel; api e MCP no Coolify, **um build por vez**.
  Deploy de produção só com o ok do Gabriel.

## Abordagens consideradas

- **A. Formato novo, com elementos soltos (escolhida pelo Gabriel).** O slide vira uma lista de elementos
  com posição e tamanho, guardada no card; estilos posicionam os elementos; o MCP ganha ferramentas
  próprias; o app gera as imagens. Mais caro (banco, core, api, MCP, app), mas é o único que entrega o
  "encaixar elementos" e estilos que crescem.
- **B. Ampliar o formato único de hoje** (estilos com posições fixas, proporção, fundo). Mais rápido e o
  site seguiria editando, mas sem encaixar elementos livremente.
- **C. Tudo local no Mac.** Descartada: o MCP do Gabriel roda na nuvem e não alcançaria a tela.

## Desenho

### Dados

Migration nova `supabase/migrations/20261130000100_canva.sql` (só soma):

- `pipeline_card.canvas jsonb` (nulo = carrossel do formato antigo). `grant update (canvas) to app_user`.
- Tabela `canvas_style` (company + RLS, mesmas policies do padrão): `id`, `company_id`, `name`,
  `doc jsonb` (o estilo), `origin`/`origin_detail`/`created_by`, `created_at`, `updated_at`.
  Estilos do sistema vivem no código (`packages/core`), não no banco.
- `card_activity.action` ganha `canvas_set` (check recriado), com `slide_id` = id da página e `fields`
  = ids dos elementos mexidos.

Documento do Canva (`canvas`), validado por um parser puro (zod) em `packages/core` (ou subpath novo
`@repo/render/canvas`, importável pelo app):

```jsonc
{
  "v": 1,
  "ratio": "4:5",               // 1:1 | 4:5 | 3:4 | 9:16 → 1080×(1080|1350|1440|1920)
  "style": "twitter",           // id do estilo de origem (sistema ou uuid)
  "theme": { "background": "#FFFFFF", "text": "#111111", "muted": "#5B5B5B", "accent": "#1D9BF0",
             "title_font": "inter", "body_font": "inter" },
  "pages": [
    { "id": "p_ab12cd34", "layout": "cover",
      "background": { "color": "#FFFFFF", "photo_id": null, "dim": 0 },
      "elements": [
        { "id": "e_1a2b3c4d", "kind": "text", "role": "title",
          "x": 96, "y": 420, "w": 888, "h": 300, "rotate": 0,
          "text": "Como eu…", "font": "inter", "size": 72, "weight": 800, "color": "#111111",
          "align": "left", "line_height": 1.15, "fit": "shrink" },
        { "id": "e_…", "kind": "image", "photo_id": "uuid", "x": 0, "y": 0, "w": 1080, "h": 600,
          "fit": "cover", "radius": 24 },
        { "id": "e_…", "kind": "shape", "shape": "rect", "x": 0, "y": 0, "w": 1080, "h": 8,
          "fill": "#1D9BF0", "radius": 0 },
        { "id": "e_…", "kind": "profile", "x": 96, "y": 96, "w": 600, "h": 96 }  // foto, nome, @, selo
      ] }
  ],
  "caption": "…", "cta": "…"
}
```

- Coordenadas em px da página (largura 1080). Texto aceita `**trecho**` para destaque com a cor `accent`
  (igual ao carrossel de hoje). `role` (`title`, `body`, `kicker`, `cta`, `counter`, `handle` ou nulo)
  é o que liga o texto ao estilo e às ferramentas do MCP.
- Cores de elemento podem ser `"$text"`, `"$accent"` etc. (aponta para o `theme`), para trocar o tema sem
  reescrever elemento por elemento.
- `profile` desenha foto, nome, @ e selo a partir da conta `own` da rede do card (o estilo Twitter usa).
- Limites: até 20 páginas, 40 elementos por página, texto até 2 000 caracteres por elemento, doc até 256 KB.

### Estilos

Um estilo = `ratio` padrão + `theme` + layouts (`cover`, `content`, `end`, opcionais extras) com os
elementos-modelo (sem texto, ou com texto de exemplo), em coordenadas para cada proporção (o estilo
guarda para 4:5 e o código escala/reposiciona por âncoras para as outras; o construtor decide o método).

- Sistema: **Twitter** (o formato único de hoje), **Editorial** (título grande serifado, fundo creme),
  **Bold** (fundo de cor cheia, título enorme), **Minimal** (branco, muito respiro).
- "Salvar como estilo": lê o carrossel aberto, guarda o primeiro slide de cada layout como modelo
  (textos viram vazios), o tema e a proporção.
- "Aplicar estilo" num carrossel pronto: para cada página, troca os elementos pelo layout de mesmo nome
  do estilo e recoloca os textos pelo `role`; elementos sem `role` (imagens e formas soltas) somem com
  confirmação.

### Casos de uso (`packages/core/src/actions/canvas.ts`) e transportes

- `getCanvas(cardId)`; `createCanvas(cardId, { style, ratio })` (card de carrossel/documento; recusa se
  já existe, salvo `replace`).
- `applyCanvasOps(cardId, ops[])`: lista de operações atômicas numa transação com `select … for update`
  do card: `page.add {after, layout, fill?}`, `page.remove`, `page.move`, `page.set {background|layout}`,
  `el.add`, `el.set {id, patch}`, `el.remove`, `el.order`, `doc.set {ratio|theme|caption|cta}`,
  `style.apply`. Cada chamada grava uma linha `card_activity` `canvas_set` com origem e os ids mexidos.
  Valida o doc inteiro no fim; devolve o doc novo e `warnings` (texto que não cabe, foto inexistente,
  contraste baixo). Avisos nunca bloqueiam.
- Estilos: `listCanvasStyles`, `saveCanvasStyle`, `deleteCanvasStyle`.
- API (JWT do app): `GET/POST /v1/pipeline/:id/canvas`, `PATCH /v1/pipeline/:id/canvas` `{ ops }`,
  `GET/POST/DELETE /v1/canvas-styles`.
- **MCP** (playbook `escrever_carrossel` atualizado: carrossel novo nasce no Canva; os antigos seguem nas
  ferramentas de hoje):
  - `get_canvas_kit` (estilos com layouts e papéis, fontes, fotos, regras do método, o doc do card se já tem,
    caracteres que cabem por papel e layout),
  - `create_canvas` (`card_id`, `style`, `ratio`),
  - `set_canvas_page` (cria ou reescreve uma página por layout e textos por papel: `{ layout, texts: { title,
    body, … }, background? }`; é a ferramenta do dia a dia, uma página por chamada para o ao vivo),
  - `edit_canvas` (as `ops` cruas, para ajustes finos),
  - `remove_canvas_page`, `reorder_canvas_pages`.
  As ferramentas antigas recusam card com `canvas` (código `use_canvas`) e vice-versa.
- `card_activity` já entra no Realtime; o app escuta.

### App de desktop

- `src/account.js`: leitura do `canvas` e de `canvas_style` pelo Supabase; escrita por `fetch` à api com o
  JWT; assinatura Realtime da `card_activity` do card aberto (supabase-js no processo principal, eventos
  repassados ao renderer por IPC).
- Seção **Canva** (`renderer/src/sections/Canva.jsx` + `renderer/src/canva/*`):
  - Lista: carrosséis da pipeline (miniatura da 1ª página, título, status, rede), "Novo carrossel"
    (escolhe card existente ou cria título → card de ideia pela api que já existe? ver "Para o construtor").
  - Editor: barra de cima (título, proporção, desfazer/refazer, zoom, Estilos, Exportar, "Abrir card");
    à esquerda, painel de adicionar (Texto, Imagem, Forma, Fundo, Estilos, Minhas imagens); à direita,
    painel do elemento selecionado (fonte, tamanho, peso, cor, alinhamento, entrelinha; imagem: ajuste,
    cantos; forma: cor, cantos; página: fundo e escurecer); embaixo, a fileira de páginas.
  - Renderização em DOM (HTML/CSS com as fontes embutidas), uma página = um `div` 1080×H escalado pelo zoom;
    a mesma função desenha o editor e a exportação.
  - Ao vivo: escrita do assistente chega → busca o doc, aplica, destaca a página mexida com o selo
    "Claude editando" e rola até ela. Edição da pessoa: otimista, enviada em lote com debounce de ~400 ms;
    conflito no mesmo elemento: vence a última escrita, e o app mostra "o Claude mudou este texto".
  - Exportar: janela escondida do Electron que carrega a página de render e usa `capturePage` em 1080×H
    (ou canvas via html-to-image), JPEG qualidade 92; LinkedIn documento: PDF com `pdf-lib`. Grava em
    `card_media` pelo fluxo de upload que já existe (`POST /v1/pipeline/:id/media` → PUT → `complete`),
    trocando as mídias anteriores do card. Também "Salvar no Mac" (pasta com as imagens).
- Bus: "Criar carrossel" no drawer do card em Meus conteúdos abre o Canva naquele card.

### Site

- No painel do card e em `/carrosseis/[id]`: card com `canvas` mostra miniaturas das mídias e o aviso
  "Este carrossel é do Canva — abra no app artify". Nada mais muda no site.

## O que foi decidido por quem

- Gabriel: caminho A; parecido com o Canva, simples; slides lado a lado com zoom e divisão; proporção;
  estilos prontos (Twitter) e criar mais; o MCP cria dentro da tela, ao vivo; só carrossel.
- Minhas decisões (corrigíveis): atalho ⌘4; as quatro proporções; os quatro estilos de sistema; o app gera
  as imagens (não o worker); carrossel novo pelo MCP nasce no Canva; site só mostra e manda para o app;
  sem conversão dos antigos; JPEG 92; limites do doc.

## Para o construtor

- Método de adaptar layouts entre proporções (âncoras ou um conjunto por proporção).
- Medir "cabe/não cabe" no core sem navegador: reutilizar o `@repo/render/fit` (harfbuzz) por papel, ou
  heurística por caracteres; o app mede de verdade e marca em vermelho.
- "Novo carrossel" sem card: criar um card de ideia (`carousel`, Instagram) pela api existente.
- Testes: core com a stack local (ops, RLS, atomicidade, atividade); MCP pelo teste de protocolo; app com
  snapshots no modo demonstração (`ARTIFY_DEMO`), incluindo o ao vivo simulado.

## Decisões depois da revisão (minhas, com o "mete bala" do Gabriel)

1. **Imagens com o app fechado.** Um renderizador só: o do app. Com o editor do card aberto, o app
   **exporta sozinho** ~3 s depois da última mudança (pessoa ou assistente), e o "Exportar" manual segue.
   Grava `pipeline_card.canvas_export jsonb { hash, at, count }` (só pelo caso de uso de concluir a
   exportação). `publish_now`/`schedule_publication`/worker de publicação recusam card com `canvas` sem
   exportação ou com hash diferente do doc atual: código `canvas_not_exported` ("abra o carrossel no app
   artify para gerar as imagens"). O `get_canvas_kit` e o `get_pipeline_card` dizem `export: fresh|stale|none`.
2. **Quem usa o Canva.** `company.canvas_enabled boolean default false`, ligado pela api na primeira vez
   que o app de desktop entra (`POST /v1/canvas/enable`). O playbook `escrever_carrossel` e o
   `get_workspace` (`canvas_enabled`) decidem: ligado → Canva; desligado → ferramentas de hoje. Sem o app,
   nada muda para o cliente.
3. **Proporções por rede.** Instagram: 1:1 e 4:5 (a API recusa 3:4 e 9:16). LinkedIn documento: 1:1, 4:5,
   3:4 e 9:16. Validado no `createCanvas`/`doc.set` e no seletor do app.
4. **Imagens desatualizadas:** o hash do item 1 (`canvasHash(doc)` sem `rev`, `caption`, `cta`); o app
   mostra "Imagens desatualizadas · Gerar de novo" e o site mostra o mesmo selo.
5. **Conflitos ao vivo.** O doc tem `rev` (inteiro, sobe a cada `applyCanvasOps`). `el.set` mescla só as
   chaves mandadas (última escrita **por campo**). O app guarda as ops pendentes; quando chega escrita do
   assistente, busca o doc novo e reaplica as pendentes por cima (rebase local), depois envia. O
   `applyCanvasOps` aceita `base_rev` só para a resposta dizer se houve escrita no meio (não recusa).
   Elemento apagado por um e mexido por outro: a mexida é ignorada sem erro.
6. **Código compartilhado.** O módulo do doc (`packages/render/src/canvas.ts`, subpath
   `@repo/render/canvas`) é TypeScript puro, sem dependências: tipos, `parseCanvas`, `applyOps`,
   `canvasHash`, estilos do sistema e adaptação de proporção. O core o importa; o app o importa por alias
   do Vite (`@canvas` → `../../packages/render/src/canvas.ts`), sem entrar no workspace pnpm. O processo
   principal do Electron não precisa dele.

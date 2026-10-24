# I — Carrossel de formato único, editor ao vivo e o método do Noe

Data: 2026-10-24. Substitui as partes de template de H (`2026-10-23-h-editor-de-carrossel-design.md`).
Telas: Pencil `untitled.pen`, frames `Carrosséis · Editor Tweet · Editando` (OlZ46), `· Claude ao vivo`
(MJkXR), `· Texto cortado` (nICcG) e `· Celular` (xrqnA).

## 1. Por quê

O editor de H funciona mal: a prévia é uma imagem do satori (não dá para clicar no texto, atrasa a
cada tecla, não anima o Claude escrevendo) e o modelo de templates (Clássico, Tweet, "Meu visual",
templates da company, apelidos) confunde. O Gabriel quer:

- **Um formato só**, o Tweet (foto, nome, @, verificado, título em negrito e texto), com o visual
  customizável: cores livres, tipografia, tamanhos, foto de fundo e opções de layout.
- **O Claude cria e faz a edição principal pelo MCP**; no app a pessoa **edita o texto e o visual**.
  Estrutura (criar, remover, reordenar slides) só pelo MCP.
- **Ao vivo como no Pencil**: abrir o editor e ver o Claude escrevendo slide a slide.
- **O método do Noe** (curso NoeAI, skills `carousel-scripter`/`carousel-creator`) no playbook.

O NoeAI não tem renderizador: o Claude edita um template do Canva pelo MCP do Canva. Copiamos o
método (formatos, limites, CTA com palavra-gatilho, 3 capas para escolher, plano antes de escrever)
e o formato "Twitter" dele (incluindo a foto da pessoa de fundo com texto branco), não o Canva.

## 2. Decisões

| Tema | Decisão |
|---|---|
| Formato | Um: Tweet. Instagram → JPEG 1080×1350; LinkedIn documento → PDF (mesmo desenho) |
| Visual | `CarouselDesign` tipado. Padrão do sistema ← visual da marca (`carousel_look`, por company) ← override do card (`pipeline_card.carousel_design`, só as chaves que diferem) |
| No app | Texto no próprio slide (clicar e digitar) e o painel Visual. Sem botões de estrutura |
| No MCP | Tudo: outline, slides, ordem, visual (card ou marca), foto do slide, gerar imagens |
| Desenho | Uma árvore de layout (`El`) por slide, pura, com as linhas já quebradas. O editor desenha a árvore em **DOM**; o worker, no **satori**. "Ver como vai sair" mostra o satori no navegador |
| Ao vivo | `card_activity` + Realtime (já existe). O editor anima a diferença do texto (efeito de digitação) e segue o slide do Claude |
| Limites do Noe | Suaves: avisos na resposta das tools e no editor; o renderizador aceita texto longo |
| Templates | Saem: Clássico, `carousel_template` (sem leitura nem escrita; a tabela cai num ciclo seguinte), `/carrosseis/templates`, `apply_carousel_template` |

## 3. O visual (`CarouselDesign`)

Em `@repo/render/hash` (puro), com `parseDesign(v)` (valida e devolve só chaves conhecidas; erro
`Error('design.<chave>')`), `mergeDesign(...camadas)` e `DEFAULT_DESIGN`.

| Chave | Tipo | Padrão |
|---|---|---|
| `background` | `#RRGGBB` | `#FFFFFF` |
| `text` | `#RRGGBB` | `#111111` |
| `muted` | `#RRGGBB` (nome/@, contador, dica da capa) | `#5B5B5B` |
| `accent` | `#RRGGBB` (`**trecho**`, verificado, iniciais do avatar) | `#1D9BF0` |
| `photo_text` | `#RRGGBB` (texto sobre foto) | `#FFFFFF` |
| `overlay` | 0–80 (% de preto sobre a foto) | 45 |
| `title_font`, `body_font` | `FontKey` | `inter` |
| `title_size` | 40–96 (px no 1080; é o máximo da escada) | 64 |
| `body_size` | 28–80 | 48 |
| `line_height` | 1.1–1.6 | 1.3 |
| `align` | `left` \| `center` | `left` |
| `vertical` | `top` \| `center` | `center` |
| `show_header` | boolean | `true` |
| `show_verified` | boolean (só aparece se a conta for verificada) | `true` |
| `show_counter` | boolean | `true` |
| `cover_hint` | string ≤ 20 (`""` esconde) | `Arrasta →` |

- **Presets de cor** (atalhos no painel, não chaves): Branco, Creme (`#F6F1E7`), Grafite
  (`#1F2328`, texto `#F5F5F5`, muted `#A8A8A8`), Preto (`#0B0B0C`, idem).
- **Contraste:** `contrastRatio(text, background) < 4.5` → aviso `low_contrast` (não bloqueia).
- **Fontes** (`FONTS`, 10, OFL, pesos 400 e 700, subconjunto latin, arquivos em `packages/render/fonts`
  e copiados para `apps/web/public/render/`): `inter`, `montserrat`, `lora` (as TTF de hoje) e
  `poppins`, `dm-sans`, `space-grotesk`, `playfair-display`, `merriweather`, `archivo`,
  `ibm-plex-sans` (WOFF estático do `@fontsource/*` 5.x; satori e opentype.js leem WOFF). Glifo que
  falta cai na Inter, como hoje.
- **Destaque:** a marcação de hoje, `**trecho**` (negrito na cor de destaque). A palavra-gatilho do CTA
  vai assim.

## 4. Dados (migration `20261026000100_carrossel_formato_unico.sql`, só soma)

- `carousel_look` (`company_id` pk → company, `design jsonb not null default '{}'`, `updated_at`,
  `updated_by` → profile). RLS: select `to authenticated, app_user` por `current_company_ids()`;
  insert/update `to app_user`. Sem linha = só o padrão do sistema.
- `pipeline_card.carousel_design jsonb` (nulo = sem override) + `grant update (carousel_design) to app_user`.
- `carousel_photo` (`id uuid`, `company_id`, `path` `<company>/<id>.jpg`, `width`, `height`, `bytes`,
  `origin`, `origin_detail`, `created_by`, `created_at`). RLS igual, delete `to app_user`. Bucket
  privado `carousel-photos` (5 MB, `image/jpeg`); leitura pelo web com URL assinada (policy de select no
  `storage.objects` pelo prefixo da company); upload por URL assinada da api (como o `card-media`);
  o worker lê com a service role.
- Slide (`content.slides[]`) ganha `photo_id?: string` (uuid de `carousel_photo` da company).
- `card_activity.action` aceita também `outline_set`, `design_set`, `photo_set`.
- `carousel_render.design jsonb` (o visual efetivo usado). O `content_hash` passa a ser
  `renderHash({ design, slides (title, body, photo_id), cta })`.
- **Backfill:** para cada company com template padrão (ou "Meu visual"), `carousel_look.design` =
  cores do fundo/destaque, `title_font = body_font = font`, `show_header`/`show_counter`/`cover_hint`
  das opções. Cards com `carousel_template_id` de template da company ganham `carousel_design` com as
  chaves que diferem do visual da marca. `carousel_template_id` deixa de ser lido e escrito.
- **Imagens antigas:** render sem `design` → `stale = true` (o hash mudou de forma). Aviso honesto,
  a pessoa gera de novo.

## 5. Desenho (`packages/render`)

- `templates/tweet.ts` + `classico.ts` → `format.ts`: `layoutSlide(ctx) → { el, warnings }` com
  `ctx = { design, brand, slide, index, total, cta, photoSrc? }`. Sem cabeçalho a caixa do texto cresce;
  `vertical` decide `justifyContent`; `align` decide `textAlign`/`alignItems`. Com `photoSrc`: `img`
  em tela cheia, camada preta com `overlay`%, texto em `photo_text` (muted = `photo_text` a 75%).
- **Escada:** 8 degraus; o degrau k usa `title_size·(1−k/16)` e `body_size·(1−k/16)` (arredondados).
  Título até 4 linhas. No último degrau corta com "…" e aviso (`title_truncated`/`body_truncated`/
  `cta_truncated`) e, novo, `overflow_chars` (≈ quantos caracteres sobram) para o "encurte ~N".
- Os nós de texto levam `data-field` (`title`|`body`|`cta`) e `data-slide` para o editor achar e
  trocar pelo campo editável.
- `Brand` ganha `avatarUrl?: string` (o web passa a URL; o worker, `avatarPng`).
- Entradas:
  - `@repo/render/hash`: tipos, `CarouselDesign`, `parseDesign`, `mergeDesign`, `FONTS`, `renderHash`,
    `renderStale` (agora `hash atual !== content_hash` ou render sem `design`), limites, avisos do Noe.
  - `@repo/render/fit` (Node, core): `fitSlides({ design, slides, cta })`.
  - **`@repo/render/layout` (novo, navegador, sem satori):** `createLayoutEngine({ loadFont })` →
    `prepare(design, texts)`, `layout(input) → { els, warnings }`.
  - `@repo/render/browser`: o satori no navegador, só para "Ver como vai sair" (carregado por `import()`).
- Sai: `CarouselTemplate`, `TEMPLATES`, `Background`/`Accent` fechados, `TemplateOptions`,
  `SYSTEM_TEMPLATE_IDS`, `FIT_HINTS` por base (vira `fitHints(design)`: caracteres que cabem no degrau 0).

## 6. Core e API

Ações em `packages/core/src/actions/carousel-editor.ts` (e `carousel-design.ts`, novo):

| Ação | O quê |
|---|---|
| `getCarouselKit({ cardId? })` | visual da marca, visual efetivo do card, fontes, `fit_hints`, fotos (`id`, tamanho), slides, cta, legenda, render, `editor_url`, `rules` (o método do Noe em texto curto) |
| `setCarouselOutline({ cardId, slides: [{ slideId?, title }] })` | troca a lista inteira: id dado mantém o slide (troca o título), sem id cria com `body` vazio, os que não vierem saem. Máximo por rede. Atividade `outline_set` |
| `setCarouselSlide` | como hoje + `photoId` (`null` tira) e `afterSlideId` (cria depois daquele). Atividade `photo_set` quando só a foto muda |
| `removeCarouselSlide` | como hoje |
| `reorderCarouselSlides({ cardId, order })` | o `order` do `setCarouselMeta` de hoje, em ação própria |
| `setCarouselDesign({ cardId?, scope: 'card'\|'company', patch, reset? })` | `card`: grava só as chaves que diferem do visual da marca (`reset` limpa); `company`: grava `carousel_look` (com `cardId` e `promote`, move o override do card para a marca e limpa o card). Atividade `design_set` no card |
| `createCarouselPhoto` / `completeCarouselPhoto` / `deleteCarouselPhoto` | upload por URL assinada (só o app) |
| `renderCarousel` | sem `template`; grava `design` efetivo no job; o worker usa o `design` do payload |

- Toda resposta de escrita traz `warnings` do slide: corte (`title_truncated`, `body_truncated`,
  `cta_truncated`, com `overflow_chars`), `low_contrast` e os do Noe: `cover_over_10_words` (título do
  slide 1), `body_over_15_words` (slides do meio), `over_8_slides`. Avisos nunca bloqueiam.
- API (`apps/api/src/routes/carousel-editor.ts`): `PATCH /v1/pipeline/:id/slides/:slideId`
  (`title`, `body`, `photoId`), `PATCH /v1/pipeline/:id/carousel` (`cta`, `caption`),
  `PATCH /v1/pipeline/:id/carousel-design` (`patch`, `reset`, `promote`), `PUT /v1/carousel-look`
  (`design`), `POST /v1/carousel-photos` → `POST …/:id/complete`, `DELETE /v1/carousel-photos/:id`.
  Saem `POST /pipeline/:id/slides`, `DELETE …/slides/:slideId`, `order`/`templateId` do `PATCH …/carousel`
  e as rotas `/carousel-templates`. `carousel-from` fica (o "Novo carrossel" do app cria o card vazio).

## 7. MCP e playbook

Tools (`packages/core/src/mcp/tools/carousel-editor.ts`): `get_carousel_kit`, **`set_carousel_outline`**,
`set_carousel_slide` (+ `photo_id`, `after_slide_id`), `remove_carousel_slide`,
**`reorder_carousel_slides`**, **`set_carousel_design`** (`scope`, `design` parcial, `reset`,
`promote`), `render_carousel` (sem `template`). Sai `apply_carousel_template`. As `instructions` do
servidor e o `get_workspace.playbooks` não mudam de forma.

`escrever_carrossel.md` (e o recurso `carrossel.md`) reescritos com o método do Noe:

0. Perfil, brief e `get_carousel_kit` (visual, `rules`, fotos, `editor_url`). Mande a pessoa abrir o
   `editor_url` já agora.
1. Formato: **Listicle** (padrão: um item por slide, numerado), **Workflow** (um passo por slide),
   **Resource Reveal** (visão geral e depois os trechos), **Comparison** (antes/depois por slide).
2. **3 capas** (A/B/C + "minha escolha"), título ≤ 10 palavras com número específico, cada uma numa
   estrutura de hook; padrões que mais rendem comentário: autoridade emprestada + recurso, "Você precisa
   de X", lista numerada, "Eu construí X", "Se eu tivesse que". Pare e espere a escolha.
3. **Plano**: `set_carousel_outline` com os títulos (5–7 slides; nunca mais de 8 sem a pessoa pedir).
   Os slides aparecem no editor como esqueleto.
4. **Slide a slide** com `set_carousel_slide` (um por chamada: é o que a pessoa vê ao vivo). Mesma
   estrutura em todos: título (o item) + texto de 10–15 palavras + uma `**palavra**` de destaque;
   benefício, não recurso; o real, não mockup. Aviso de corte → encurte e mande de novo.
5. **CTA** no último slide: uma pergunta + "Comenta **PALAVRA**" (1–2 sílabas, específica, nunca
   repetida entre carrosséis, nunca "grátis"/"free") + o que a pessoa recebe.
6. Legenda: uma linha forte, o CTA repetido, até 3 hashtags.
7. Visual só se a pessoa pedir (`set_carousel_design`, `scope` `card`; "deixe como padrão" → `company`).
   Foto: só das `photos` do kit (subidas no app).
8. Ofereça `render_carousel` e acompanhe com `get_job`.

`escrever_post_linkedin` (formato `document`) segue os passos 1–4 e 6–8, CTA sem palavra-gatilho.

## 8. Editor (`/carrosseis/[id]`)

Componentes novos em `apps/web/src/components/carousel/` (os de H saem: `SlidePanel`, `SlideStage`,
`CarouselPanel`, `CarouselTabs`, `TemplateEditor`, `TemplateList`, `AskAssistantBox` vira o estado vazio):

- **`SlideView`**: desenha a árvore `El` em React (`elToReact`), em 1080×1350 com `transform: scale`.
  Fontes por `@font-face` dos mesmos arquivos de `public/render/`. Nó `data-field` em edição vira
  **`EditableField`** (`contentEditable="plaintext-only"`, mesma fonte, tamanho, cor, largura e
  entrelinha do degrau atual); Esc/blur sai. Etiqueta "Título · 31/200" / "Texto · 87/1200".
- **`useLayout`**: `@repo/render/layout` num Web Worker (`layout.worker.ts`); recebe
  `{ design, brand, slides, cta, photos }` e devolve árvores + avisos; o editor mostra a última
  resposta (o texto em edição aparece na hora pelo `EditableField`).
- **`Stage`** (Palco): slide atual grande, vizinhos apagados dos lados, ← →, barra "Slide 3 de 8".
  Corte: linha vermelha no limite e o cartão "Texto cortado: encurte ~N caracteres" (nICcG).
- **`SlideRail`** (Faixa): miniaturas (o mesmo `SlideView` pequeno), selo de aviso e "novo",
  "N slides · peça ao Claude para adicionar ou reordenar". Sem arrastar.
- **`VisualPanel`** (gaveta à direita; *bottom sheet* no celular): Cores (presets + 5 hex com seletor),
  Tipografia (fontes, tamanhos, entrelinha, alinhamento, posição), Layout (chaves), Foto do slide
  (biblioteca, enviar, "usar em todos", escurecer), rodapé "Usar como padrão da marca" / "Voltar ao
  visual da marca" e o selo "Este carrossel tem visual próprio". Mudanças otimistas, salvas com
  debounce de 400 ms.
- **`TopBar`**: voltar, título, rede, status, Pipeline, "Salvo", presença do Claude, Atividade,
  Legenda (gaveta com legenda e CTA), "Ver como vai sair", Imagens/Gerar imagens (o `RenderSection` de hoje).
- **Salvar texto**: debounce de 600 ms + blur + `pagehide` (o flush de hoje), por slide e campo.
- **Vazio**: "Abra no Claude ou ChatGPT e peça: *escreve o carrossel do card “…”*" com copiar.
- **Celular** (xrqnA, < 768 px): Palco com rolagem horizontal por *scroll-snap* e pontos, toque para
  editar, faixa compacta e barra Visual · Legenda · Gerar imagens.
- **Publicação agendada/feita**: tudo só leitura, como hoje.

## 9. Ao vivo

`useCarouselLive` (de H) fica e ganha:

- Em cada linha remota: relê o card, compara título/texto/CTA de cada slide com o anterior e, para cada
  campo mudado, liga uma **animação de digitação**: parte do prefixo comum e escreve o resto a
  ~40 caracteres/s (no máximo 1,5 s por campo; apagar é instantâneo), com cursor e a etiqueta "Claude
  escrevendo…". O layout é refeito a cada quadro com o texto parcial (só daquele slide).
- **Seguindo o Claude**: o Palco pula para o slide da atividade; clicar ou digitar desliga até a
  próxima atividade de outro slide depois de 10 s parado.
- **Esqueleto**: slide com `body` vazio vindo de `outline_set` aparece com linhas cinza e o selo
  "Claude criando o slide N" (MJkXR).
- Faixa: selo "novo" por 5 s no slide criado.
- **Conflito**: se a pessoa está editando o campo que o Claude mudou, o campo dela fica, e um toast
  "O Claude mudou este texto — Ver · Usar o do Claude". Outros campos atualizam normalmente.
- Atividade (gaveta): frases legíveis por `action`/`fields` ("Claude mudou o título do slide 6",
  "Claude criou o plano com 8 slides", "Você mudou o visual"), ponto "ao vivo", nota do rodapé.
- Presença: "Claude escrevendo agora" (pulso) até 60 s depois da última atividade `mcp`; senão
  "Claude editou há N min".

## 10. Worker

`render_carousel` lê o `design` do payload (job antigo sem `design` → visual efetivo atual), baixa as
fotos dos slides do bucket `carousel-photos` (service role) como data URL, desenha com
`layoutSlide`+satori, grava `carousel_render.design` e o hash novo. O resto (JPEG, PDF, `card_media`,
lixeira) não muda. Fontes: `fontsFor(design)` carrega `title_font`, `body_font` e a Inter.

## 11. Erros

- `parseDesign` falhou → `invalid_args` com o caminho (`design.title_size: 40–96`).
- `photo_id` de outra company ou inexistente → `not_found` (`photo_id`).
- Outline acima do máximo da rede → `invalid_content`.
- Medida falhou (fonte ausente) → salva sem aviso de corte, loga (como hoje).
- Foto não baixou no worker → o slide sai sem foto e o render grava o aviso `photo_missing`.

## 12. Testes

- **render**: `parseDesign`/`mergeDesign`; árvore de `layoutSlide` por chave (snapshot leve:
  tamanhos, cores, `data-field`, foto + camada); escada e `overflow_chars`; `renderHash` muda com
  design e foto; fontes novas medem (glifos pt-BR).
- **core** (stack local): outline mantém ids/remove/cria; `afterSlideId`; design card × company ×
  promote × reset (override só com diferenças); avisos do Noe; foto de outra company → `not_found`;
  RLS de `carousel_look`/`carousel_photo`.
- **api**: rotas novas e as que saíram (404).
- **mcp**: tools novas no protocolo; `apply_carousel_template` sumiu; `get_carousel_kit` com `rules`.
- **jobs**: render com foto e com `design` no payload; render antigo sem `design` usa o efetivo.
- **web (vitest)**: `elToReact`; diff + animação de digitação (timers falsos); conflito com toast;
  `VisualPanel` grava patch só com o que mudou.
- **e2e**: abrir um carrossel do seed, editar um texto clicando no slide, mudar a cor e a fonte, inserir
  uma linha `mcp` na `card_activity` (com o card alterado) e ver a etiqueta "Claude escrevendo…".

## 13. Fora

Imagem por IA, personagens/ícones do Noe, galeria de templates, arrastar para reordenar no app,
fonte enviada pela pessoa, mais de um formato.

## 14. Antes de produção

- `supabase db push` da `20261026000100` (só soma) antes do merge e do redeploy de api (Fly), mcp e web.
- `pnpm --filter @repo/mcp test:bundle`: as fontes novas no pacote da função.
- Teste manual: abrir `/carrosseis/<id>`, pedir no Claude.ai "escreve o carrossel do card X" e ver o
  plano e os slides chegando; mudar o visual; "Gerar imagens".

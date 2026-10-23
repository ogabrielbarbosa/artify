# H — Editor de carrossel

Data: 2026-10-23 · Status: **aprovado pelo Gabriel** (2026-10-23), com todas as
recomendações das "Decisões abertas" (ver "Decisões do Gabriel, 2026-10-23").
Depende de: E2 (`packages/render`, `carousel_render`, `render_carousel`) e D
(`card_media`, bucket `card-media`), os dois já na `main`.
Roadmap: [`2026-10-23-releitura-noe-roadmap-design.md`](2026-10-23-releitura-noe-roadmap-design.md)
(regra "imagem só por template, nunca por IA").

## O que o Gabriel pediu (palavras dele)

> "No curso do Noe a gente tem criação de carrossel. Visual do carrossel em
> Configurações não deveria existir. A gente deveria ter uma tela de editor de
> carrossel. Lá, a gente puxa os nossos conteúdos que estão prontos. A gente cria
> o carrossel outra vez de lá. Tem como fazer o Claude criar eles? A gente
> precisa montar meio que um serviço onde, visualmente, a gente consiga ver o
> Claude fazendo a criação dos conteúdos. Ali, coloca o material, escreve o
> texto, coloca o design. A gente meio que cria esses templates. Dentro do curso
> do Noe, tem que ter isso."

## Entendimento

**O que ele disse:**

1. Sai o "Visual do carrossel" de Configurações; entra uma **tela própria de
   editor de carrossel**.
2. A tela **puxa os conteúdos prontos** (os cards da pipeline) e permite **criar
   o carrossel a partir deles**.
3. O **Claude cria** os carrosséis, e a pessoa **vê o Claude criando**,
   visualmente, enquanto acontece.
4. No editor se **coloca o material** (imagens), **escreve o texto** e **escolhe o
   design**.
5. A pessoa **cria templates** próprios.
6. Isso faz parte da releitura do curso do Noe.

**O que o Noe faz** (aulas "The Carousel Machine", "Create IG Designed
Carousels", "Twitter Designed Carousels", "Asset Library"): monta no Canva um
**template fixo** com caixas nomeadas (título, subtítulo, imagem, personagem no
canto, foto de fundo); o Claude Code, pelo MCP do Canva, **troca o texto e as
imagens** dessas caixas slide a slide; o Noe **assiste o Canva mudar** e ajusta à
mão no fim ("nunca poste sem olhar"). As imagens vêm de uma **biblioteca de
materiais bem nomeada** (logos, fotos dele, prints, personagens); o que falta ele
gera no Nano Banana. Antes de desenhar, o Claude **propõe o visual de cada slide**
e espera o "sim". Ele mantém de 7 a 10 templates e duplica.

**Premissas do agente (o Gabriel corrige se estiverem erradas):**

- "Ver o Claude criando" = a pessoa conversa no Claude/ChatGPT (o app não tem
  chat, regra do `CLAUDE.md`) e deixa a tela do editor aberta ao lado: cada tool
  call aparece no editor em menos de 2 s (slide surgindo, texto mudando,
  template trocando), com um feed "Claude mudou o slide 3".
- "Coloca o material" = **imagens que a pessoa sobe** (biblioteca da company e
  upload por slide). Nada de IA de imagem (decisão do roadmap); o equivalente ao
  Nano Banana do Noe é o Claude **sugerir** qual imagem vai no slide (texto) e a
  pessoa subir ou escolher da biblioteca.
- "Cria templates" = **template paramétrico**, não um Canva: escolhe a base
  (Clássico, Tweet), o visual (listas fechadas), os elementos fixos (foto de
  fundo, logo/personagem no canto, cabeçalho, contador, texto da capa) e salva com
  nome. Posição livre de caixas fica fora (ver Abordagens).
- "Puxa os conteúdos prontos" = lista os cards de carrossel (Instagram) e de
  documento (LinkedIn) da pipeline; e "cria o carrossel outra vez de lá" =
  **criar um carrossel novo a partir de qualquer card pronto** (ex.: o roteiro de
  um reel vira carrossel), ligado pelo `parent_card_id`.
- O documento do LinkedIn usa o mesmo editor e os mesmos templates (1080×1350,
  até 50 slides, sai em PDF como já faz o E2).

**Sucesso =**

1. A pessoa abre **Carrosséis** na sidebar, vê os carrosséis e documentos da
   pipeline com o estado das imagens e abre um no editor.
2. No editor ela edita slide a slide com **prévia ao vivo** (o slide redesenha
   enquanto digita, sem ida ao servidor) e o aviso de corte aparece antes de
   gerar.
3. Com o editor aberto, ela pede ao Claude "faz o carrossel do card X": os slides
   aparecem **um a um** no editor, com o feed de atividade, sem recarregar.
4. Ela salva um visual como **template** com nome e o Claude aplica esse template
   por nome.
5. (H2) Ela sobe fotos/logos/prints numa **biblioteca de materiais**, põe uma
   imagem num slide (ou o Claude põe, escolhendo pelo nome) e o JPEG final sai com
   a imagem.
6. Configurações não tem mais "Visual do carrossel".

## Abordagens consideradas

**A. Templates paramétricos sobre o `packages/render` + prévia no navegador
(recomendada).** O template é um JSON de **opções fechadas** (base, visual,
elementos fixos) sobre layouts que o código conhece; o slide ganha `layout` e
`image`. A prévia roda o **mesmo** `renderSlideSvgs` (satori) no navegador, então
o que se vê é o que o worker grava. O Claude age por tools pequenas (um slide por
chamada), o que dá o efeito "vendo o Claude criar". Reaproveita tudo do E2
(escada de tamanhos, corte, avisos, hash, JPEG/PDF). Limite: a pessoa não arrasta
caixas para qualquer lugar.

**B. Editor livre tipo Canva (camadas posicionadas em JSON).** Dá liberdade
total, mas: (1) o encaixe de texto, que é o que garante slide legível sem
revisão, vira problema da pessoa; (2) o Claude teria de pensar em coordenadas
(sai pior que o Canva do Noe, que ele mesmo diz ficar "genérico" sem template);
(3) é um produto à parte (seleção, alinhamento, desfazer, camadas). Fora.

**C. Integração com o Canva (MCP/Connect API), como o Noe.** Fica fiel ao curso,
mas tira o carrossel do autor.ai (conta Canva de cada cliente, OAuth de terceiro,
sem prévia nem render nosso, publicação dependente de exportar), e a regra de
"render por template no servidor" do E2 se perde. Pode virar um "Exportar para o
Canva" no futuro. Fora.

**Escolha: A**, porque é a única que mantém "o que o Claude escreve é o que sai
publicado" sem passo manual, reaproveita o E2 e cabe numa máquina de 1 GB.

## Fatiamento

O todo é grande demais para um plano só. Duas fatias, cada uma com plano, branch
e merge próprios, nesta ordem:

| | Fatia | Entrega |
|---|---|---|
| **H1** | Editor, templates e "ver o Claude criando" | Tela Carrosséis (lista + editor slide a slide), prévia ao vivo no navegador, slides com `id` e ações por slide (core, api, MCP), feed de atividade por Realtime, templates da company (o "Visual do carrossel" sai de Configurações e vira o editor de template), render com o template do card, "Novo carrossel a partir de um conteúdo", documento do LinkedIn |
| **H2** | Materiais | Biblioteca de materiais (`carousel_asset`), imagem por slide (upload ou biblioteca), layouts com imagem (`texto_imagem`, `imagem_fundo`), foto de fundo e logo/personagem no template, `image_hint` (o Claude sugere a imagem), materiais no MCP |

H1 já resolve 1–4 e 6 do sucesso; H2 resolve 5. H2 só começa com H1 na `main`.

---

## H1 — Editor, templates e "ver o Claude criando"

### Decisões

- **Rotas**: `/carrosseis` (lista), `/carrosseis/[id]` (editor do card),
  `/carrosseis/templates` (lista de templates) e `/carrosseis/templates/[id]`
  (editor de template). Item **"Carrosséis"** na sidebar, entre Pipeline e
  Conexões, com o seletor de rede global (`?rede=`, `scoped: true`). Páginas
  `'use client'` com dados no cliente, como `/biblioteca/post/[id]`
  (`PageProps<'/carrosseis/[id]'>` com `await params`, padrão do Next 16 já usado
  no repo; o plano relê `apps/web/node_modules/next/dist/docs/` antes de escrever
  as rotas).
- **Slides ganham `id`** estável (`s_` + 8 caracteres base36), gerado pelo `core`.
  Toda edição por slide é endereçada pelo `id`, não pela posição: duas pessoas (ou
  a pessoa e o Claude) editando slides diferentes ao mesmo tempo não se pisam.
- **Edição por slide sem `expectedUpdatedAt`**: as ações por slide travam o card
  (`lockCard`, `for update`), aplicam o patch campo a campo e somam
  `updated_at`. Mesmo slide e mesmo campo: vence o último, e o feed mostra quem
  escreveu. O `PATCH` inteiro do card (com `expectedUpdatedAt`) continua para o
  painel da pipeline e os outros formatos.
- **Prévia no navegador**, com o mesmo código do worker (ver "Prévia ao vivo").
  O JPEG final continua no worker (`render_carousel`).
- **Atividade em tabela própria** (`card_activity`, linhas pequenas) publicada no
  Realtime. O `pipeline_card` **não** entra na publicação: ele carrega a `research`
  (até 50 mil caracteres) e o `content` inteiro em cada evento. O editor recebe o
  evento e relê o card.
- **Template = linha de `carousel_template`** (opções fechadas). Os dois de hoje,
  Clássico e Tweet, viram **templates do sistema** (`company_id` nulo, só
  leitura, "Duplicar para editar"). O card guarda `carousel_template_id`; nulo =
  template padrão da company, e sem padrão = Clássico do sistema.
- **`carousel_style` aposenta**: a migration copia cada linha existente para um
  template da company "Meu visual" (marcado como padrão), e nada mais escreve na
  tabela (ela sai numa migration futura, fora de H). Assim a mudança não faz
  nenhum render existente aparecer como desatualizado (ver `renderHash`).
- **O painel do card na pipeline** fica com os slides **só leitura** (lista
  numerada + botão "Abrir no editor de carrossel") para carrossel e documento;
  `MediaSection` e `PublishBlock` seguem lá. O `RenderSection` muda para o editor
  (o painel mostra a miniatura do primeiro slide e o selo
  "Atualizadas/Desatualizadas"). Motivo: duas telas editando os mesmos slides com
  regras de salvamento diferentes geram conflito com o Claude escrevendo ao mesmo
  tempo.
- **O Claude cria, o app não gera texto.** "Novo carrossel a partir de um
  conteúdo" cria o card vazio ligado à origem e mostra a frase pronta para colar
  no assistente; o backend continua sem gerar roteiro.

### Dados (migration `20261025000300_editor_carrossel.sql`, só soma)

**`carousel_template`**

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | `uuid` pk | |
| `company_id` | `uuid` | **nulo = template do sistema**; FK `company` cascade |
| `name` | `text` | not null, 1–60; único por company (`lower(name)`) |
| `base` | `text` | check `classico|tweet` (família de layout do `packages/render`) |
| `style` | `jsonb` | `{ background, accent, font }` das listas fechadas (check por função `carousel_style_valid(jsonb)`) |
| `options` | `jsonb` | not null default `'{}'`, schema abaixo |
| `is_default` | `boolean` | not null default false; índice único parcial `(company_id) where is_default` |
| `created_by`, `updated_by` | `uuid` | FK `profile` set null |
| `created_at`, `updated_at` | `timestamptz` | |

`options` (H1; chave ausente = padrão):

```ts
type TemplateOptions = {
  show_brand?: boolean    // cabeçalho com foto, nome e @ (padrão true)
  show_counter?: boolean  // "3/8" na base (padrão true)
  cover_hint?: string     // texto da capa, até 20 caracteres (padrão "Arrasta →"; "" esconde)
  number_style?: 'numero' | 'nenhum' // "02" no topo dos slides do meio (só Clássico; padrão 'numero')
}
```

Dois templates do sistema com uuid fixo (`…0001` Clássico, `…0002` Tweet),
`style` = `DEFAULT_STYLE`. Dados: para cada `carousel_style` existente, um
template "Meu visual" com `base = default_template`, o `style` dela e
`is_default = true`.

RLS: select `to authenticated, app_user` com `company_id is null or company_id in
(select current_company_ids())`; insert/update/delete `to app_user` só com
`company_id in (current_company_ids())` (sistema é imutável). `grant update
(name, base, style, options, is_default, updated_at, updated_by)`.

**`pipeline_card.carousel_template_id`** `uuid` FK `carousel_template` `on
delete set null`, índice; `grant update (carousel_template_id) to app_user`. A
FK não é composta (o template do sistema não tem company); o `core` confere que
o template é do sistema ou da company do card antes de gravar, e um trigger
`security invoker` recusa o update se o template não for do sistema nem da
mesma `company_id` do card (defesa extra; a RLS já esconde os das outras).

**`carousel_render`** ganha `template_id uuid` (FK set null). O `template` (base)
e o `style jsonb` seguem gravados; o `style` passa a levar também o `options`
usado.

**`card_activity`**

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | `bigint` identity pk | |
| `company_id` | `uuid` | not null, FK cascade |
| `card_id` | `uuid` | FK composta `pipeline_card` cascade |
| `slide_id` | `text` | nulo = card inteiro |
| `action` | `text` | check `slide_set|slide_added|slide_removed|slide_moved|slides_replaced|meta_set|template_applied|render_started` |
| `fields` | `text[]` | quais campos mudaram (`title`, `body`, `cta`, `caption`…) |
| `origin`, `origin_detail`, `created_by` | | do `RequestContext` (`origin_detail` do MCP = rótulo do cliente, "Claude", "ChatGPT") |
| `created_at` | `timestamptz` | |

Índice `(card_id, created_at desc)`. Select `to authenticated, app_user`; insert
`to app_user` (o `core` grava na mesma transação da ação). Na publicação
`supabase_realtime`. Retenção: o handler do cron `card_media_cleanup` (já existe, D, em
`packages/jobs/src/boss.ts`) passa a apagar também as linhas com mais de 30 dias.

**Backfill dos `id` de slide**: `update pipeline_card set content = …` para os
cards `carousel`/`document` com slides sem `id`. Código antigo que regravar o
card descarta o `id` (o objeto interno do zod não é `strict`, ele tira chave
desconhecida); o `core` novo recria na próxima escrita, então a janela entre o
push e o deploy não quebra nada.

### Conteúdo do card

`CarouselContent` e `DocumentContent` (`packages/core/src/actions/pipeline-content.ts`):

```ts
slides: z.array(z.object({
  id: z.string().regex(/^s_[0-9a-z]{8}$/).optional(), // o core sempre preenche na escrita
  title: z.string(),
  body: z.string(),
})).default([])
```

Normalização em toda escrita de `content` desses formatos (`normalizeSlides`):
slide sem `id` ganha um; `id` repetido no mesmo card ganha outro. A cópia do
schema em `packages/jobs/src/render/content.ts` aceita o `id`.

### `packages/render` (H1)

- **Template resolvido**: `type ResolvedTemplate = { base: CarouselTemplate;
  style: CarouselStyle; options: TemplateOptions }`; `RenderInput` troca
  `template` + `style` por `template: ResolvedTemplate` (com adaptador para a
  forma antiga durante a transição, removido no fim de H1).
- `classicoSlide`/`tweetSlide` leem `options` (cabeçalho, contador, texto da
  capa, número). Sem opção = exatamente o desenho de hoje (os snapshots do E2
  continuam passando sem mudança).
- **`renderHash`** recebe o template resolvido; `options` só entra no JSON
  canônico quando tem chave fora do padrão (o `canonical` já ignora
  `undefined`). Resultado: render antigo com o visual migrado tem o mesmo hash e
  não aparece desatualizado. Teste fixa isso com um hash gravado antes da
  mudança.
- **Entrada para navegador** `@repo/render/browser`: `createRenderer({ loadFont,
  loadEmoji })` → `{ renderSlideSvgs, fitSlides }`, sem `fs`, sem `Buffer`
  (base64 por função própria em `common.ts`), sem sharp. A entrada Node atual
  passa a usar o mesmo `createRenderer` com o carregador de `fs`, então os dois
  caminhos rodam o mesmo código.
- **`@repo/render/fit`**: `fitSlides(template: ResolvedTemplate, slides, cta)` →
  avisos por slide (`title_truncated`, `body_truncated`, `cta_truncated`) **sem
  satori**: só `layoutText`/`fitLadder` com opentype.js e as TTF. É o que o `core`
  usa para devolver o aviso de corte na hora da tool (Decisão aberta 1).
- Limites por base para o Claude escrever sem corte, exportados de `hash.ts`:
  `FIT_HINTS = { classico: { title: 60, body: 280 }, tweet: { title: 60, body: 400 } }`
  (os números do playbook do E2, agora num lugar só).

### Prévia ao vivo: navegador, não servidor

| | Servidor (`GET /v1/carousel-style/preview` de hoje, por slide) | Navegador (`@repo/render/browser`) |
|---|---|---|
| Latência por tecla | ida e volta + satori + sharp (~300–600 ms) | satori local, ~50–150 ms por slide, sem rede |
| Custo | CPU da máquina de 1 GB que roda os workers; um carrossel de 10 slides com o Claude editando = 10 renders por evento por pessoa olhando | zero no servidor |
| Fidelidade | igual ao JPEG | igual: mesmo código, mesmas TTF, mesmo satori (SVG determinístico) |
| Custo de carga | nenhum | ~1,5 MB de fontes (só as 2 da fonte escolhida + Inter), carregadas só no editor e em cache |

**Escolha: navegador.** O editor desenha o SVG (`<img src="data:image/svg+xml…">`)
de cada slide; redesenha só o slide que mudou (cache por hash do slide). Fontes:
o build do web copia `packages/render/fonts/*.ttf` para
`apps/web/public/render/fonts/` (script `prebuild`/`predev` do web) e os SVG do
Twemoji usados para `public/render/emoji/` (só os do `@twemoji/svg`, ~3 700
arquivos pequenos; alternativa no plano: pedir sob demanda). O avatar vem do
bucket público `avatars` (URL pública → `data:` no navegador).

**Risco a validar na primeira tarefa do plano (spike curto):** satori com o yoga
em WASM dentro do bundle do Next 16 (Turbopack). Se não carregar, o plano cai para
`POST /v1/carousel/preview-slide` devolvendo **SVG** (sem sharp, cache por hash,
limite por usuário) e o resto do desenho não muda.

O endpoint `GET /v1/carousel-style/preview` e `PATCH /v1/carousel-style` saem no
fim de H1 (sem uso), com os testes deles.

### Core (`packages/core/src/actions/carousel-editor.ts` e `carousel-templates.ts`)

Todas como o usuário (`withUser`), com `lockCard` nas que escrevem no card,
gravando `card_activity` na mesma transação. Card fora de `carousel`
(Instagram)/`document` (LinkedIn) → `invalid_format`; `publish_status`
`scheduled`/`publishing`/`published` → `conflict` ("cancele a publicação para
editar os slides").

```ts
setCarouselSlide(deps, ctx, { cardId, slideId?, position?, title?, body? })
  // sem slideId: cria na posição (1-based; padrão = fim); com slideId: patch dos campos dados e,
  // com position, move. Limites do RENDER_LIMITS (20/50 slides, 200/1200 caracteres) → invalid_content.
  // → { slide: { id, position, title, body }, total, fit: SlideWarning[] }
removeCarouselSlide(deps, ctx, { cardId, slideId }) → { total }
setCarouselMeta(deps, ctx, { cardId, cta?, caption?, order?: string[] })
  // order = todos os ids na nova ordem (senão invalid_args)
applyCarouselTemplate(deps, ctx, { cardId, templateId }) // aceita 'classico'|'tweet' como apelido
getCarouselKit(deps, ctx, { cardId? }) → { templates, default_template_id, fit_hints, card?: { template_id, slides, render } }

listCarouselTemplates / createCarouselTemplate({ name, base, style, options, fromTemplateId? })
updateCarouselTemplate(id, patch) / deleteCarouselTemplate(id) / setDefaultCarouselTemplate(id)
  // sistema → forbidden; nome repetido → conflict; valores fora das listas → invalid_body

createCarouselFromCard(deps, ctx, { sourceCardId, platform? }) 
  // card novo carousel (IG) ou document (LI), status 'script', title e research copiados,
  // parent_card_id = origem, origin do ctx; slides vazios → { card }
```

- `renderCarousel` passa a aceitar `template?: string` (uuid ou apelido) e, sem
  ele, usa o `carousel_template_id` do card → padrão da company → Clássico. O
  payload do job ganha `templateId`; o worker lê o template (serviço) e, se foi
  apagado no meio, usa a base gravada.
- `getPipelineCard` soma `carousel_template: { id, name, base } | null` e
  `editor_url`; os slides vêm com `id`. `update_pipeline_card` com
  `content.slides` inteiro segue valendo (mantém os `id` que vierem, cria os que
  faltarem) e grava `slides_replaced`.
- `fit` vem de `@repo/render/fit` (Decisão aberta 1): o `core` passa a importar
  dois subpaths puros do render, `hash` e `fit`.

### API (`apps/api`)

| Rota | Ação |
|---|---|
| `POST /v1/pipeline/:id/slides` | `setCarouselSlide` sem `slideId` (201) |
| `PATCH /v1/pipeline/:id/slides/:slideId` | `setCarouselSlide` |
| `DELETE /v1/pipeline/:id/slides/:slideId` | `removeCarouselSlide` |
| `PATCH /v1/pipeline/:id/carousel` | `setCarouselMeta` e `{ templateId }` → `applyCarouselTemplate` |
| `POST /v1/pipeline/:id/carousel-from` | `createCarouselFromCard` (o `:id` é a origem) |
| `POST/PATCH/DELETE /v1/carousel-templates[/:id]`, `POST /v1/carousel-templates/:id/default` | templates |

Leitura de templates, atividade e card pelo Supabase com o JWT, como o resto do
web.

### MCP (bloco de H no `TOOLS`, `packages/core/src/mcp/tools/carousel-editor.ts`)

Quatro tools novas (poucas, porque a lista já é longa para o modelo):

- **`get_carousel_kit`** (`readOnlyHint`): `card_id` opcional. Devolve os
  templates (nome, base, visual em palavras, padrão), os limites que cabem sem
  corte por base e, com `card_id`, os slides com `id`, o template do card, o
  estado das imagens e o **`editor_url`**. Texto começa por "Peça para a pessoa
  abrir <editor_url> para acompanhar ao vivo".
- **`set_carousel_slide`**: `card_id`,
  `slide_id?`, `position?`, `title?`, `body?`. Responde a posição, o total e o
  aviso de corte do slide ("slide 3: o texto não cabe no Clássico, corte ~40
  caracteres").
- **`remove_carousel_slide`**: `card_id`, `slide_id`.
- **`apply_carousel_template`**: `card_id`, `template` (id, nome exato do
  template da company, `classico` ou `tweet`). Nome que não existe → `not_found`
  com as opções no `_meta`.

CTA e legenda continuam pelo `update_pipeline_card` (merge raso do `content`), e
o `core` grava `meta_set` quando o card é carrossel/documento. Criar e editar
template fica **só no app** (Decisão aberta 3).

**Env nova**: `WEB_PUBLIC_URL` (api e MCP; padrão `http://localhost:3100`) para
montar o `editor_url` = `${WEB_PUBLIC_URL}/carrosseis/<id>`. Na Vercel do MCP e no
`fly.toml`: `https://autor-ai-umber.vercel.app`.

**Playbooks** (`packages/core/src/mcp/prompts/`): `escrever_carrossel` e a parte
de documento do `escrever_post_linkedin` passam a:

1. (depois de ler o perfil e o card) `get_carousel_kit` com o `card_id`;
   mandar a pessoa abrir o `editor_url` ("abra o editor para ver os slides
   nascendo").
2. Propor a estrutura (quantos slides, a ideia de cada um) e esperar o "sim" (o
   Noe faz isso antes de desenhar).
3. Escrever **um slide por chamada** de `set_carousel_slide`, na ordem; se voltar
   aviso de corte, encurtar e chamar de novo com o mesmo `slide_id` antes de
   seguir.
4. Aplicar o template que a pessoa pedir (`apply_carousel_template`), CTA e
   legenda pelo `update_pipeline_card`.
5. Pedir para ela olhar no editor e ajustar; depois oferecer `render_carousel`.

`_regras.md` ganha: "num carrossel ou documento, escreva slide a slide com
`set_carousel_slide`; não mande todos os slides num `update_pipeline_card`".

### Web (H1)

**`/carrosseis` (lista).** Cabeçalho "Carrosséis" com abas Carrosséis ·
Templates. Lista os cards `carousel` (Instagram) e `document` (LinkedIn) da
company (filtro por `company_id`, rede pelo `?rede=`), padrão status Roteiro e
Pronto; filtro de status com Ideia e Publicado. Linha: miniatura (primeiro slide
do último render, URL assinada; sem render, prévia do navegador do primeiro
slide, carregada só quando a linha aparece), título, rede, status, "8 slides",
template, selo de imagens (Sem imagens · Atualizadas · Desatualizadas), selo
"Claude editando agora" se houver atividade `mcp` nos últimos 60 s. Botões:
**"Novo carrossel"** (rede + título → card vazio, abre o editor) e **"A partir de
um conteúdo"** (busca nos cards da pipeline de qualquer formato com status
Roteiro/Pronto/Publicado → `createCarouselFromCard` → abre o editor com a caixa
"Peça ao seu assistente" e a frase copiável: *"No autor.ai, escreva o carrossel
do card «título» a partir do card de origem, seguindo o playbook
escrever_carrossel."*). Estado vazio explica o editor e leva à pipeline.

**`/carrosseis/[id]` (editor).** Desktop em três colunas:

- **Esquerda**: tira de slides (miniaturas ao vivo, arrastar para reordenar →
  `PATCH …/carousel { order }`, "+ slide", duplicar, remover).
- **Centro**: o slide selecionado grande (4:5), ← → entre slides, avisos de corte
  do slide em cima ("texto cortado: encurte ~30 caracteres").
- **Direita**: abas **Slide** (título, texto; salva por slide com debounce de
  600 ms via `PATCH …/slides/:slideId`), **Carrossel** (CTA, legenda, template
  do card com prévia em miniatura dos templates, "Salvar visual como template"),
  **Imagens** (o `RenderSection` atual, movido, com "Gerar imagens", andamento,
  miniaturas, baixar e PDF).
- **Barra de cima**: título do card, rede, status, link "Abrir na pipeline",
  indicador **"Claude editando agora"** (pulso, atividade `mcp` < 60 s) e botão
  **Atividade** (gaveta com o feed: "Claude · mudou o texto do slide 3 · agora",
  "Você · moveu o slide 5", "Claude · aplicou o template Meu visual").
- **Celular**: o slide em carrossel deslizável no topo e as abas embaixo.

**Ao vivo.** Assinatura Realtime em `card_activity` filtrada por `card_id`. Em
cada evento: relê o card (uma consulta), redesenha só os slides cujo hash mudou,
destaca por 2 s o slide tocado (borda no destaque e rola a tira até ele) e soma no
feed. Evento de outra origem num campo que a pessoa está digitando agora: o
rascunho local fica, o salvamento dela vence (último a escrever) e o feed mostra
"Claude também mudou este slide" com "Ver a versão do Claude" (aplica a do servidor).
Sem conexão MCP (nenhum grant em Apps conectados): a caixa "Peça ao seu
assistente" leva a `/conexoes/assistente` (aba de Apps conectados, de F).

**`/carrosseis/templates` e `/carrosseis/templates/[id]`.** Lista: Clássico e
Tweet do sistema ("Duplicar para editar") e os da company (padrão marcado,
duplicar, apagar com confirmação dizendo quantos cards usam). Editor de template:
nome, base (Clássico/Tweet), fundo (4), destaque (8), fonte (3) — o conteúdo do
`CarouselStyleForm` de hoje —, cabeçalho, contador, número dos slides, texto da
capa; prévia ao vivo de 3 slides de exemplo (capa, meio, último com CTA) com a
marca da conta própria; "Usar como padrão".

**Configurações**: sai a seção "Visual do carrossel" (remove o import e o
`<CarouselStyleForm />` de `configuracoes/page.tsx`; apaga
`components/settings/CarouselStyleForm.tsx` e `test/settings/carousel-style.test.tsx`).

**Painel do card na pipeline** (carrossel e documento): `CarouselFields` vira
leitura (`readOnly`), com o botão "Abrir no editor de carrossel"; o
`RenderSection` sai do painel e fica a miniatura + selo.

`pnpm --filter web gen:types` depois da migration.

### Testes (H1)

- **`packages/render`**: snapshots do E2 sem mudança com `options` vazio;
  snapshots novos (sem cabeçalho, sem contador, capa sem texto, sem número);
  `renderHash` de um render antigo igual ao gravado antes da mudança; o mesmo SVG
  pela entrada Node e pela `createRenderer` com fontes injetadas (paridade
  navegador × worker); `fitSlides` dá os mesmos avisos que `renderSlideSvgs`.
- **`packages/db`**: RLS de `carousel_template` (sistema visível a todos e
  imutável; company A não vê nem edita B), `card_activity` (A não vê B;
  `authenticated` não insere), trigger do `carousel_template_id`, backfill dos
  `id`.
- **`packages/core`**: `setCarouselSlide` (criar no fim/meio, patch, mover,
  limites, card de outra company, publicação agendada → `conflict`, grava
  atividade com `origin_detail`), dois patches em slides diferentes não se
  perdem, `removeCarouselSlide`, `setCarouselMeta` com `order` incompleto →
  `invalid_args`, `applyCarouselTemplate` (apelido, outra company → `not_found`),
  templates (sistema → `forbidden`, nome repetido, padrão único),
  `createCarouselFromCard`, `renderCarousel` com template do card e o
  `templateId` no payload; tools novas.
- **Contagem de tools/prompts** (+4 tools, nenhum prompt novo):
  `apps/mcp/test/protocol.test.ts` (lista explícita de nomes, soma as 4),
  `packages/core/test/mcp/prompts.test.ts` (as tools de `escrever_carrossel` e
  `escrever_post_linkedin` somam `get_carousel_kit`, `set_carousel_slide`,
  `remove_carousel_slide`, `apply_carousel_template`), e
  (`packages/core/test/mcp/workspace.test.ts` não lista tools hoje; só muda se o
  texto do `get_workspace` passar a citar o editor).
- **`packages/jobs`**: `render_carousel` com template da company (opções no
  desenho), template apagado no meio (usa a base), `style` gravado com `options`;
  limpeza da `card_activity` de 30 dias.
- **`apps/api`**: rotas novas (códigos e corpo); rotas do `carousel-style`
  removidas.
- **`apps/web`**: vitest do editor (salvar por slide, reordenar, evento de
  atividade redesenha e destaca, conflito no campo em foco), da lista (filtros,
  selos), do editor de template; Configurações sem a seção. E2E: abrir
  Carrosséis → editor → escrever um slide → recarregar e ver o texto; "Gerar
  imagens" deixa o job na fila (sem workers). Seed: um template "Meu visual" e
  atividade de exemplo `mcp` no carrossel do seed.

---

## H2 — Materiais

### Decisões

- **Biblioteca de materiais por company** (o "asset library" do Noe): fotos da
  pessoa, logos, prints, personagens. Nome obrigatório e descrição curta, porque
  é por eles que o Claude escolhe (o Noe insiste que a biblioteca bem nomeada é o
  que faz funcionar). Upload por slide no editor também cai na biblioteca.
- **Sem IA de imagem.** No lugar do Nano Banana, o Claude escreve `image_hint`
  ("print do Claude Code com o comando /init") e a pessoa sobe ou escolhe da
  biblioteca. O editor mostra a dica no slide com "Enviar imagem".
- **Imagem só onde o layout tem lugar**: o slide ganha `layout` e o template
  ganha foto de fundo e elemento de canto. Posição livre continua fora.
- **Material não é `card_media`.** `card_media` é o que se publica; o material é
  entrada do desenho. Tabela própria, mesmo bucket.

### Dados (migration `20261025000301_materiais.sql`, só soma)

**`carousel_asset`**: `id`, `company_id` (FK cascade), `name` (1–80, único por
company em `lower`), `description` (≤ 300), `tags text[]`, `path` (único;
`{company_id}/assets/{id}.{jpg|png}` no bucket privado `card-media`, que já
libera leitura por pasta da company), `mime` (`image/jpeg|image/png`; PNG mantém
transparência para logo e personagem), `bytes` (≤ 8 MB), `width`, `height`,
`status` (`pending|ready`, como o `card_media`), `origin`, `origin_detail`,
`created_by`, `created_at`. RLS igual ao `card_media` (select `authenticated,
app_user`; insert/delete/update de `name, description, tags, status, bytes,
width, height` `to app_user`). Trigger para a `card_media_trash` no delete (o
objeto do Storage sai pela rotina de limpeza que já existe).

### Conteúdo e template

Slide (`CarouselContent`/`DocumentContent`) soma:

```ts
layout: z.enum(['texto', 'texto_imagem', 'imagem_fundo']).optional(), // ausente = 'texto', ou 'texto_imagem' se houver image
image: z.object({ asset_id: z.string().uuid(), fit: z.enum(['cover', 'contain']).default('cover') }).nullable().optional(),
image_hint: z.string().max(300).nullable().optional(), // sugestão do Claude; não desenha
```

`TemplateOptions` soma `background_asset_id` + `background_overlay`
(`escuro|claro`: preto 60% ou branco 70% por cima da foto, e o texto usa a paleta
escura ou clara correspondente, o que mantém o contraste AA com qualquer foto) e
`corner_asset_id` + `corner_position` (`base_esquerda|base_direita`, 160 px).

### `packages/render` (H2)

- Layouts novos nas duas bases. **`texto_imagem`**: título e texto em cima (escada
  própria, caixa de 420 px) e a imagem embaixo (largura do conteúdo × 480 px, canto
  arredondado 24; no Tweet, como a mídia de um post do X). **`imagem_fundo`**: a
  imagem cobre o slide com o overlay do template (ou escuro, se o template não
  tiver) e o texto por cima, alinhado embaixo. Capa com `imagem_fundo` é o
  "slide com a foto da pessoa" do Noe.
- `RenderInput` recebe as imagens já prontas: `images: Record<assetId, { data:
  Uint8Array; mime }>`. O render recorta/encaixa por `objectFit` do satori (o
  plano confirma o suporte com teste; sem ele, recorta antes no sharp/canvas).
- Aviso novo `image_missing` (material apagado ou ainda `pending`): o slide sai
  com o layout `texto` e o aviso.
- `renderHash` soma `layout`, `image.asset_id`, `image.fit` e as opções novas,
  só quando presentes (hash antigo continua igual).
- `FIT_HINTS` por layout (`texto_imagem`: título 45, texto 140).

### Worker

`render_carousel` baixa os materiais usados (serviço, Storage), reduz no sharp ao
tamanho da caixa (×1, JPEG/PNG) e passa ao render. Pico de memória continua um
slide por vez.

### Core, API e MCP (H2)

- Ações `createCarouselAssetUpload` (URL assinada, como `createCardMediaUpload`)
  e `completeCarouselAssetUpload` (confere tamanho, tipo e dimensões),
  `updateCarouselAsset` (nome, descrição, tags), `deleteCarouselAsset`. Rotas
  `POST /v1/carousel-assets`, `POST /v1/carousel-assets/:id/complete`, `PATCH`,
  `DELETE`.
- `setCarouselSlide` aceita `layout`, `image` (`asset_id` da company e `ready`,
  senão `not_found`/`invalid_args`; `null` tira) e `image_hint`. Atividade com os
  campos.
- **MCP, sem tool nova**: `get_carousel_kit` soma `assets` (`id`, nome,
  descrição, tags, dimensões, se é PNG com transparência), filtráveis por
  `asset_query`; `set_carousel_slide` soma `layout`, `image_asset_id`,
  `image_fit`, `image_hint`. Playbook: "escolha o material pelo nome e pela
  descrição; se não houver um que sirva, escreva `image_hint` e avise a pessoa
  quais imagens faltam".
- Material vindo de URL pelo assistente (o Claude achar um logo na web e subir)
  fica fora (Decisão aberta 4).

### Web (H2)

- Aba **Materiais** em `/carrosseis/materiais`: grade com nome, tags e uso
  ("em 3 carrosséis"), subir várias de uma vez (arrastar e soltar, HEIC/WebP viram
  JPEG/PNG no navegador como o `prepareMediaFile` do D), editar nome/descrição/tags,
  apagar com aviso dos slides que usam.
- No editor, aba **Slide**: layout (Texto · Texto + imagem · Imagem de fundo),
  imagem (escolher da biblioteca, enviar, tirar), encaixe (Preencher/Caber) e a
  **dica do Claude** com "Enviar imagem" quando há `image_hint` sem imagem. A tira
  de slides marca os que esperam imagem.
- Prévia: o navegador baixa o material pela URL assinada, reduz no canvas e passa
  ao `createRenderer`; cache por `asset_id`.
- Editor de template: foto de fundo + overlay e elemento de canto (escolher da
  biblioteca).

### Testes (H2)

`packages/render`: snapshots dos dois layouts novos nas duas bases, com PNG
transparente, `image_missing`, hash estável sem imagem. `packages/db`: RLS de
`carousel_asset`. `packages/core`: upload/complete (tipo, tamanho), imagem de
outra company, `pending`, `null` tira. `packages/jobs`: render com material
(Storage falso), material apagado no meio. `apps/web`: biblioteca, escolher
imagem no slide, dica do Claude. Nenhum teste de contagem de tools muda (H2 não
soma tool).

---

## Custo

- Prévia: zero no servidor (navegador). ~1,5 MB de fontes por visita ao editor
  (cache do navegador depois).
- Realtime: uma linha pequena por edição; o Supabase Free aguenta com folga
  (200 conexões simultâneas, 2 milhões de mensagens/mês).
- Render: igual ao E2 (~2–4 s por carrossel de 8 slides); H2 soma download e
  resize de até um material por slide (< 1 s).
- Storage (H2): materiais até 8 MB, contam no 1 GB do Free; a grade avisa o total.

## Rollout

1. H1 num branch `ogabrielbarbosa/h-carrossel` (este worktree);
   `supabase db push` de `20261025000300` antes do merge (só soma; o backfill dos
   `id` é inofensivo para o código antigo).
2. Deploy junto de api (Fly), mcp (Vercel, com `WEB_PUBLIC_URL`) e web; conferir
   que a Vercel do MCP leva as TTF do `@repo/render/fit` (`includeFiles` no
   `vercel.json` se o rastreio de arquivos não pegar).
3. Gabriel testa no Claude.ai: abre o editor, pede "faz o carrossel do card X" e
   confere os slides nascendo; depois "Gerar imagens".
4. H2 depois de H1 na `main`, com `20261025000301`.

## CLAUDE.md (trocas de H)

- Tabela de Arquitetura, linha do `packages/render`: soma "entrada
  `@repo/render/browser` (prévia no editor) e `@repo/render/fit` (aviso de corte
  no core)".
- Regra do `core` e do render: "o `core` importa só `@repo/render/hash` e
  `@repo/render/fit` (puros, sem sharp nem satori)".
- Seção nova, depois do carrossel desenhado:

> - **Editor de carrossel** (`/carrosseis`, spec
>   `docs/superpowers/specs/2026-10-23-h-editor-de-carrossel-design.md`): lista
>   carrosséis (Instagram) e documentos (LinkedIn) e edita slide a slide com
>   prévia no navegador (`@repo/render/browser`, o mesmo desenho do worker). Os
>   slides têm `id` e são editados um a um (`set_carousel_slide`,
>   `remove_carousel_slide`, `PATCH /v1/pipeline/:id/slides/:slideId`), sem
>   `expectedUpdatedAt`. Cada edição grava `card_activity` (Realtime): o editor
>   aberto mostra o Claude escrevendo. Templates em `carousel_template`
>   (sistema: Clássico e Tweet; company: duplicados e editados em
>   `/carrosseis/templates`); o card guarda `carousel_template_id`. O "Visual do
>   carrossel" saiu de Configurações; `carousel_style` não é mais escrito.
>   `WEB_PUBLIC_URL` (api e MCP) monta o `editor_url`. (H2) Materiais em
>   `carousel_asset` (bucket `card-media`, pasta `assets/`), imagem por slide e
>   `image_hint`; nunca IA de imagem.

## Fora deste corte

Posição livre de caixas e camadas; cor livre (hex) e fontes fora da lista;
templates com mais de uma família de layout por template; vídeo no slide;
exportar para o Canva; IA de imagem (regra do roadmap); edição a várias mãos
com cursor de cada pessoa; histórico/desfazer por versão do card (o feed mostra o
que mudou, não volta atrás); criar template pelo MCP (Decisão aberta 3);
material por URL (Decisão aberta 4).

## Decisões abertas para o Gabriel

1. **Aviso de corte na hora da tool (o `core` importa `@repo/render/fit`).**
   Recomendo **sim**: o Claude encurta o slide antes de seguir, que é o ciclo que
   faz o carrossel sair sem revisão. Custo: o MCP na Vercel carrega opentype.js
   e ~1,5 MB de TTF; a regra "o `core` só importa `hash`" ganha um segundo subpath
   puro. Sem isso, o aviso só aparece depois do "Gerar imagens".
2. **Painel do card na pipeline com os slides só leitura.** Recomendo **sim**:
   uma tela só edita slides, e o Claude escrevendo ao mesmo tempo não dá conflito
   de salvamento no painel. Alternativa: manter a edição no painel também (dois
   lugares, mais testes, conflito 409 quando o Claude escreve).
3. **Criar e editar template só no app** (o MCP só lista e aplica). Recomendo
   **sim** em H: template é visual e a pessoa decide olhando a prévia. Se quiser
   "Claude, salva este visual como template X", é uma tool a mais
   (`save_carousel_template`) depois.
4. **Material por URL no MCP** (o Claude manda o link de um logo ou print e o
   worker baixa). Recomendo **deixar para depois de H2**: exige proteção contra
   SSRF, limite de tamanho e conferir direito de uso; a pessoa subindo resolve o
   começo.
5. **Onde fica o item na sidebar e o nome.** Recomendo **"Carrosséis"**, entre
   Pipeline e Conexões. Alternativa: "Estúdio" (se um dia entrar capa de reel e
   imagem do LinkedIn no mesmo lugar).
6. **Ordem H1 → H2.** Recomendo **H1 primeiro**: o "ver o Claude criando" e os
   templates são o que ele mais pediu e não dependem de material; H2 vem logo
   depois. Se o material for o mais urgente (os carrosséis "desenhados" do Noe
   rendem mais que os de texto), H2 pode vir junto, mas o plano fica com o dobro
   do tamanho.

## Decisões do Gabriel, 2026-10-23

Aprovou o spec com todas as recomendações:

1. O `core` importa `@repo/render/fit` e o aviso de corte volta na hora da tool.
2. Painel do card na pipeline com os slides só leitura (edição só no editor).
3. Template só é criado e editado no app; o MCP lista e aplica.
4. Material por URL no MCP fica para depois de H2.
5. Item "Carrosséis" na sidebar, entre Pipeline e Conexões.
6. H1 antes de H2; H2 só depois de H1 na `main`.

## Arquivos compartilhados (coordenação)

| Arquivo | Com quem | O que H faz |
|---|---|---|
| `apps/web/src/components/shell/AppSidebar.tsx` | F (tira `/conectar`) | soma **uma** linha no `NAV` (`/carrosseis`, ícone `GalleryHorizontal`, `scoped: true`) depois de Pipeline; não reordena nada |
| `apps/web/src/app/(app)/configuracoes/page.tsx` | G (form de negócio) | tira só o import e o `<CarouselStyleForm />`; o comentário da página perde "visual do carrossel" |
| Link "conectar o assistente" no editor | F (estrutura de Conexões) | `/conexoes/assistente` (aba de Apps conectados de F) |
| `packages/core/src/mcp/index.ts` (`TOOLS`), `prompts.ts`, playbooks `escrever_carrossel` e `escrever_post_linkedin`, `_regras.md` | todos que somam tool/prompt | bloco próprio de H; nos testes de contagem, quem chega depois soma por cima |
| `packages/db/src/schema/domain.ts`, `apps/web/src/lib/database.types.ts` | todos | bloco de H; tipos regerados no fim |
| `packages/jobs/src/{queues,boss,config}.ts` | — | só o payload do `render_carousel` (`templateId`) e a limpeza da `card_activity` |
| `CLAUDE.md` | todos | seção própria de H |
| Migrations | — | faixa `202610250003xx`, só somam |

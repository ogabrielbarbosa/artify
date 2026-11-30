# Canva (editor de carrossel no app de desktop) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Seção Canva no app artify: carrossel com páginas lado a lado, zoom, proporção, elementos soltos e estilos, criado também pelo MCP ao vivo, exportado em imagens prontas para publicar.

**Architecture:** Um módulo puro `@repo/render/canvas` define o documento (tipos, validação, operações, hash, estilos). O `packages/core` guarda o doc em `pipeline_card.canvas` por operações atômicas (`applyCanvasOps`) com `card_activity` para o Realtime; api e MCP só transportam. O app de desktop desenha em DOM, sincroniza por fila de ops com rebase, e exporta JPEG/PDF para `card_media`.

**Tech Stack:** TypeScript, Drizzle + Supabase (migrations), Hono, MCP SDK, Electron 45, React 19, Tailwind 4, Vite, pdf-lib.

**Spec:** `docs/superpowers/specs/2026-11-30-canva-carrossel-design.md` (leia inteira, inclusive "Decisões depois da revisão", que vencem o corpo em caso de conflito).

## Global Constraints

- Node 22 (`nvm use`), pnpm 10; app de desktop fora do workspace (npm em `apps/video-editing`).
- Leitura pelo Supabase com JWT, escrita pela api; MCP e api chamam os mesmos casos de uso do core.
- Coluna editável nova: `grant update (col) ... to app_user`; tabela nova: RLS com `current_company_ids()`, policies select `to authenticated, app_user`, escrita `to app_user`, `public.current_profile_id()`.
- `origin`/`origin_detail`/`created_by` em tudo que é criado (vêm do `RequestContext`).
- Página: largura 1080; alturas 1:1=1080, 4:5=1350, 3:4=1440, 9:16=1920. Instagram só `1:1|4:5`; LinkedIn documento os quatro.
- Limites: 20 páginas, 40 elementos por página, 2 000 caracteres por texto, doc ≤ 256 KB.
- Ids: página `p_` + 8 `[a-z0-9]`, elemento `e_` + 8.
- Fontes: só as 10 de `FONTS` (`@repo/render/hash`); imagens só `carousel_photo` da company (`ready`).
- Exportação: JPEG qualidade 92, 1080 de largura; LinkedIn `document` → um PDF.
- Código de erro de publicação sem imagens atuais: `canvas_not_exported`; ferramenta antiga em card Canva: `use_canvas`; Canva em card sem Canva / formato errado: `not_canvas`.
- Textos de interface em português do Brasil, simples. Nunca IA de imagem.
- Testes do core/MCP rodam só na stack local (`pnpm exec supabase start`, Docker ligado); nunca contra a VPS.
- Deploy em produção (db push, Coolify api e mcp, um build por vez, merge na `main`) só com ok explícito do Gabriel.

## Review Focus

- Pessoa arrasta um elemento enquanto o Claude reescreve o texto do mesmo elemento → as duas mudanças ficam (posição da pessoa, texto do Claude). Teste no Task 1 (`applyOps` mescla por campo) e no Task 8 (fila com rebase).
- Claude apaga a página que a pessoa está editando → a edição pendente some sem erro e o editor não quebra. Testes no Task 1 e no Task 8.
- Texto longo demais para a caixa → aviso (`text_overflow`) na resposta do MCP e caixa marcada no app; nunca corta em silêncio. Teste no Task 1 (`estimateOverflow`) e no Task 3.
- Publicar/agendar depois de editar sem exportar de novo → recusa `canvas_not_exported`, também no worker para o agendado. Testes no Task 3 e no Task 5.
- Trocar a proporção de 4:5 para 1:1 com elementos no rodapé → elementos reposicionados dentro da página, nenhum fora. Teste no Task 1 (`setRatio`).

---

### Task 1: Módulo puro do documento (`@repo/render/canvas`)

**Files:**
- Create: `packages/render/src/canvas.ts` (tipos, parse, ops, hash, proporções, estimativa de texto)
- Create: `packages/render/src/canvas-styles.ts` (os 4 estilos de sistema e `buildPage`)
- Modify: `packages/render/package.json` (export `./canvas` → `dist/canvas.js`)
- Test: `packages/render/test/canvas.test.ts`

**Interfaces:**
- Produces:
  - `type Ratio = '1:1'|'4:5'|'3:4'|'9:16'`; `RATIO_HEIGHT: Record<Ratio, number>`; `ratiosFor(platform: 'instagram'|'linkedin'): Ratio[]`
  - `type CanvasTheme = { background; text; muted; accent; title_font: FontKey; body_font: FontKey }`
  - `type Role = 'title'|'body'|'kicker'|'cta'|'counter'|'handle'`
  - `type CanvasElement = TextEl | ImageEl | ShapeEl | ProfileEl` (campos da spec; cores aceitam `#RRGGBB` ou `$background|$text|$muted|$accent`)
  - `type CanvasPage = { id; layout: string; background: { color: string; photo_id: string|null; dim: number }; elements: CanvasElement[] }`
  - `type CanvasDoc = { v: 1; rev: number; ratio: Ratio; style: string; theme: CanvasTheme; pages: CanvasPage[]; caption: string|null; cta: string|null }`
  - `type CanvasStyle = { id: string; name: string; ratio: Ratio; theme: CanvasTheme; layouts: Record<string, Omit<CanvasPage,'id'|'layout'>> }` (coordenadas em 4:5)
  - `parseCanvas(v: unknown): CanvasDoc` (lança `CanvasError(code: 'invalid_canvas', detail)`)
  - `type CanvasOp` = união da spec: `page.add {after?: string|null, layout: string, fill?: Partial<Record<Role,string>>, background?}`, `page.remove {id}`, `page.move {id, to: number}`, `page.set {id, background?, layout?}`, `el.add {page, el}`, `el.set {page, id, patch}`, `el.remove {page, id}`, `el.order {page, id, to: number}`, `doc.set {ratio?, theme?, caption?, cta?}`, `style.apply {style: CanvasStyle}`
  - `applyOps(doc: CanvasDoc, ops: CanvasOp[], styles: { get(id: string): CanvasStyle|undefined }, platform): { doc: CanvasDoc; touched: { pages: string[]; elements: string[] } }` — puro, devolve doc com `rev + 1`; op sobre id inexistente é ignorada; `el.set` mescla só as chaves dadas.
  - `newCanvas(style: CanvasStyle, ratio: Ratio, pages?: { layout: string; fill?: Partial<Record<Role,string>> }[]): CanvasDoc`
  - `buildPage(style: CanvasStyle, layout: string, ratio: Ratio, fill?): CanvasPage`
  - `adaptToRatio(page: CanvasPage, from: Ratio, to: Ratio): CanvasPage`
  - `canvasHash(doc: CanvasDoc): string` (fnv64 do `canonical` do doc sem `rev`, `caption`, `cta`)
  - `estimateOverflow(doc: CanvasDoc): { page: number; element: string; code: 'text_overflow' }[]` (heurística: largura média de glifo 0,55·size, linhas = ceil(chars·0,55·size / w), altura = linhas·size·line_height > h)
  - `roleCapacity(style, layout, ratio): Partial<Record<Role, number>>` (caracteres que cabem)
  - `SYSTEM_STYLES: CanvasStyle[]` com ids `twitter`, `editorial`, `bold`, `minimal`; cada um com layouts `cover`, `content`, `end`.
  - `resolveColor(c: string, theme: CanvasTheme): string`

- [ ] **Step 1: Write the failing tests** em `packages/render/test/canvas.test.ts`:
  - `parseCanvas` aceita `newCanvas(twitter,'4:5')`; recusa ratio `2:3`, 21 páginas, texto de 2 001 chars, fonte fora de `FONTS`, cor `red`, id `x1`.
  - `applyOps` `el.set {patch:{x:10}}` seguido de `el.set {patch:{text:'B'}}` → elemento com `x === 10` e `text === 'B'`; `rev` sobe 1 por chamada.
  - `el.set` em página removida → sem erro, doc igual exceto `rev`.
  - `doc.set {ratio:'1:1'}` num doc 4:5 com um texto em `y: 1200, h: 100` → todo elemento com `y + h <= 1080`.
  - `doc.set {ratio:'9:16'}` com platform `instagram` → lança `invalid_canvas`.
  - `style.apply` mantém os textos por `role` (título continua igual) e troca tema.
  - `canvasHash` igual para docs que só diferem em `rev`/`caption`; diferente se um `x` muda.
  - `estimateOverflow` acusa texto de 600 chars em caixa 888×200 size 72; não acusa "Oi".
  - cada `SYSTEM_STYLES` gera páginas válidas nas 4 proporções (`parseCanvas(newCanvas(s, r, [{layout:'cover'},{layout:'content'},{layout:'end'}]))`).

- [ ] **Step 2:** `pnpm --filter @repo/render test test/canvas.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** Implementar `canvas.ts` e `canvas-styles.ts`. Sem dependências (o app importa o fonte por alias do Vite): importar de `./hash.js` só `FONTS`, `canonical`, `fnv64` e tipos. `adaptToRatio`: elementos ancorados pelo centro vertical relativo (`y' = y·H'/H`, `h` mantido, e se `y'+h > H'` sobe até caber; se `h > H'` escala `h` e `size`). Estilo Twitter replica o formato único (perfil no topo, título, texto, contador, "Arrasta →" na capa).
- [ ] **Step 4:** Rodar os testes → PASS; `pnpm --filter @repo/render typecheck` limpo.
- [ ] **Step 5:** Commit `feat(render): documento do Canva (tipos, operações, estilos)`.

### Task 2: Banco (migration + Drizzle)

**Files:**
- Create: `supabase/migrations/20261130000100_canva.sql`
- Modify: `packages/db/src/schema/domain.ts` (`pipelineCard.canvas`, `pipelineCard.canvasExport`, `company.canvasEnabled`, `canvasStyle`, `CARD_ACTIVITY_ACTIONS` + `'canvas_set'`)
- Test: `packages/db/test/tenancy.test.ts` (acrescentar caso de `canvas_style`)

**Interfaces:**
- Produces: `pipeline_card.canvas jsonb null`, `pipeline_card.canvas_export jsonb null` (`{hash, at, count}`), `company.canvas_enabled boolean not null default false`, tabela `canvas_style(id uuid pk, company_id, name text check 1..60, doc jsonb, origin, origin_detail, created_by, created_at, updated_at)`, ação `canvas_set` no check da `card_activity`.
- Grants: `update (canvas, canvas_export) on pipeline_card to app_user`; `update (canvas_enabled) on company to app_user`; `canvas_style` select `authenticated, app_user`, insert/update/delete `app_user`.

- [ ] **Step 1:** Teste de tenancy: usuário A cria `canvas_style` com `withUser`; usuário B não vê nem apaga; `authenticated` não insere.
- [ ] **Step 2:** Docker ligado, `pnpm exec supabase start`, `pnpm --filter @repo/db test test/tenancy.test.ts` → FAIL (tabela não existe).
- [ ] **Step 3:** Escrever a migration (padrão da `20261026000100_carrossel_formato_unico.sql`, inclusive o drop/add do `card_activity_action_check`) e o schema Drizzle.
- [ ] **Step 4:** `pnpm exec supabase db reset` e o teste → PASS; `pnpm typecheck` limpo.
- [ ] **Step 5:** Commit `feat(db): Canva (canvas no card, estilos, canvas_enabled)`.

### Task 3: Casos de uso no core

**Files:**
- Create: `packages/core/src/actions/canvas.ts`
- Modify: `packages/core/src/index.ts` (exports), `packages/core/src/actions/publishing.ts` (guarda), `packages/core/src/actions/carousel-editor.ts` e `carousel-design.ts` e `carousel.ts` (recusar card com canvas: `use_canvas`)
- Test: `packages/core/test/canvas.test.ts`, acréscimo em `packages/core/test/publishing.test.ts`

**Interfaces:**
- Consumes: Task 1 (`applyOps`, `newCanvas`, `parseCanvas`, `canvasHash`, `estimateOverflow`, `roleCapacity`, `SYSTEM_STYLES`), `lockCard` de `./pipeline.js`, `logActivity` de `./slides.js`.
- Produces:
  - `type CanvasExportState = 'fresh'|'stale'|'none'`
  - `getCanvas(deps, ctx, cardId): Promise<{ card: { id; title; platform; format; publish_status }; doc: CanvasDoc|null; export: CanvasExportState; warnings }>`
  - `createCanvas(deps, ctx, a: { cardId: string; style?: string; ratio?: Ratio; replace?: boolean; pages?: {layout; fill?}[] }): Promise<{ doc; warnings }>` — card `carousel` (instagram) ou `document` (linkedin); `already_exists` sem `replace`; card publicado/agendado → `locked`.
  - `applyCanvasOps(deps, ctx, a: { cardId: string; ops: CanvasOp[]; baseRev?: number }): Promise<{ doc; touched; concurrent: boolean; warnings }>` — `withUser`, lock do card, styles = sistema + `canvas_style` da company, `parseCanvas` no fim, foto de `photo_id` conferida (`photo_missing` vira aviso), uma linha `card_activity` `canvas_set` (slide_id = 1ª página mexida, fields = elementos).
  - `completeCanvasExport(deps, ctx, a: { cardId; hash: string; count: number }): Promise<{ export: CanvasExportState }>` — grava `canvas_export` só se `hash === canvasHash(doc)` (senão `stale_export`).
  - `listCanvasStyles(deps, ctx): Promise<CanvasStyle[]>` (sistema + company), `saveCanvasStyle(deps, ctx, a: { name: string; fromCardId: string }): Promise<CanvasStyle>`, `deleteCanvasStyle(deps, ctx, id)`.
  - `enableCanvas(deps, ctx): Promise<void>` (seta `company.canvas_enabled = true`).
  - Guarda: `assertCanvasExported(tx, card)` usada por `schedulePublication` e `publishNow` → `ActionError('canvas_not_exported', 'abra o carrossel no app artify para gerar as imagens')`.

- [ ] **Step 1:** Testes (padrão de `carousel-editor.test.ts`, stack local):
  - `createCanvas` em card reel → `not_canvas`; card instagram com ratio `9:16` → `invalid_canvas`; segunda vez → `already_exists`.
  - `applyCanvasOps` com `page.add` grava `card_activity` `canvas_set` com `origin = 'mcp'`.
  - duas chamadas concorrentes (`Promise.all`) `el.set` x e `el.set` text no mesmo elemento → ambas no doc final; `rev` = inicial + 2.
  - texto de 600 chars em caixa pequena → `warnings` contém `text_overflow`.
  - usuário de outra company → `not_found`.
  - `setCarouselSlide` em card com canvas → `use_canvas`.
  - `getCanvas.export`: `none` → após `completeCanvasExport` com hash certo `fresh` → após um `el.set` `stale`; `completeCanvasExport` com hash velho → `stale_export`.
  - `publishing.test.ts`: `publishNow`/`schedulePublication` em card com canvas e export `none` ou `stale` → `canvas_not_exported`.
  - `saveCanvasStyle` gera layouts com textos vazios e aparece em `listCanvasStyles`; `deleteCanvasStyle` de outra company → `not_found`.
- [ ] **Step 2:** `pnpm --filter @repo/core test test/canvas.test.ts test/publishing.test.ts` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Testes → PASS; `pnpm --filter @repo/core test` inteiro sem regressão.
- [ ] **Step 5:** Commit `feat(core): Canva (doc por operações, estilos, exportação, guarda de publicação)`.

### Task 4: Rotas da api

**Files:**
- Create: `apps/api/src/routes/canvas.ts`; Modify: `apps/api/src/app.ts` (montar em `/v1`)
- Test: `apps/api/test/canvas.test.ts` (padrão dos testes de rota existentes)

**Interfaces:**
- Consumes: Task 3.
- Produces: `GET /v1/pipeline/:id/canvas` → `getCanvas`; `POST /v1/pipeline/:id/canvas` `{style?, ratio?, replace?}`; `PATCH /v1/pipeline/:id/canvas` `{ops: unknown[], baseRev?: number}` (core valida); `POST /v1/pipeline/:id/canvas/export` `{hash, count}`; `GET /v1/canvas-styles`; `POST /v1/canvas-styles` `{name, fromCardId}`; `DELETE /v1/canvas-styles/:id`; `POST /v1/canvas/enable`. Header `x-client: desktop` → `origin_detail = 'desktop'` (mesmo mecanismo do `x-client: extension`). Erros do core no mapeamento HTTP existente (`invalid_canvas`/`use_canvas`/`not_canvas` → 400, `already_exists` → 409, `canvas_not_exported` → 409).

- [ ] **Step 1:** Teste: PATCH com op inválida → 400 `invalid_canvas`; fluxo POST → PATCH → GET devolve `rev` 1; sem JWT → 401.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar. **Step 4:** PASS + `pnpm typecheck`.
- [ ] **Step 5:** Commit `feat(api): rotas do Canva`.

### Task 5: MCP, workspace, playbook e worker de publicação

**Files:**
- Create: `packages/core/src/mcp/tools/canvas.ts`
- Modify: `packages/core/src/mcp/index.ts` (registrar), `packages/core/src/mcp/tools/workspace.ts` (`canvas_enabled`), `packages/core/src/mcp/tools/pipeline.ts` (`get_pipeline_card` com `canvas_export`), `packages/core/src/mcp/prompts/escrever_carrossel.md` (+ `markdown.generated.ts` pelo script que o gera), `packages/jobs/src/publishing/publish-card.ts` (recusa `canvas_not_exported` sem republicar)
- Test: `packages/core/test/mcp/canvas.test.ts`, acréscimo em `packages/jobs/test/publish-instagram.test.ts`

**Interfaces:**
- Consumes: Task 3.
- Produces tools: `get_canvas_kit {card_id?}` (estilos com layouts e papéis + `roleCapacity`, fontes, fotos, regras do método, doc e `export` do card, `editor_hint: 'Abra no app artify → Canva'`), `create_canvas {card_id, style?, ratio?, replace?}`, `set_canvas_page {card_id, page_id?, after_page_id?, layout, texts: {title?, body?, kicker?, cta?}, background?: {color?, photo_id?, dim?}}` (sem `page_id` cria; com `page_id` troca layout e textos por papel), `edit_canvas {card_id, ops}`, `remove_canvas_page {card_id, page_id}`, `reorder_canvas_pages {card_id, page_ids}`. Toda escrita devolve texto curto em pt + `warnings` (`warningPt` estendido com `text_overflow`). `get_workspace.canvas_enabled: boolean`.
- Playbook: se `canvas_enabled`, criar o carrossel com `get_canvas_kit` → `create_canvas` → `set_canvas_page` uma página por chamada (capa `cover`, miolo `content`, último `end` com o CTA "Comenta **PALAVRA**"), lembrando que as imagens saem quando a pessoa abre no app; senão, o fluxo atual.

- [ ] **Step 1:** Testes: `tools/list` inclui as 6; `set_canvas_page` cria página e grava activity com `origin_detail` do cliente; `set_carousel_slide` em card canvas → `isError` com `[use_canvas]`; worker com card canvas `stale` → job falha com `canvas_not_exported` e `publish_status = 'failed'`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS; `pnpm --filter @repo/mcp test` e `pnpm --filter @repo/jobs test` sem regressão.
- [ ] **Step 5:** Commit `feat(mcp): ferramentas do Canva e playbook`.

### Task 6: Site mostra o carrossel do Canva

**Files:**
- Modify: `apps/web/src/components/pipeline/CarouselFields.tsx`, `apps/web/src/components/pipeline/PipelineCard.tsx` (`cardEditorHref` não leva ao editor quando há `canvas`), `apps/web/src/app/(app)/carrosseis/[id]/page.tsx` (aviso no lugar do editor), query do card (selecionar `canvas_export`, e `canvas is not null` como `has_canvas`)
- Test: `apps/web/src/components/pipeline/CarouselFields.test.tsx`

- [ ] **Step 1:** Teste: card com `has_canvas` mostra "Este carrossel é do Canva — abra no app artify" e as miniaturas das mídias; com `canvas_export` velho, selo "Imagens desatualizadas".
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** `pnpm --filter web test` PASS. **Step 5:** Commit `feat(web): aviso de carrossel do Canva`.

### Task 7: App de desktop — processo principal (dados, ao vivo, exportação)

**Files:**
- Modify: `apps/video-editing/src/account.js` (+ `canvasList`, `canvasGet`, `canvasCreate`, `canvasOps`, `canvasStyles`, `canvasStyleSave`, `canvasStyleDelete`, `canvasExportDone`, `canvasEnable`, `photos`, `photoUpload`, `mediaReplace`, `watchCard(cardId, cb)`), `apps/video-editing/src/demo.js` (equivalentes em memória, com "Claude" simulado escrevendo uma página a cada 1,5 s quando `ARTIFY_DEMO_LIVE=1`), `src/main.js` (IPC `canva:*`, menu ⌘4, `enable` após login), `src/preload.js`
- Create: `apps/video-editing/src/export.js` (janela escondida carrega `ui/index.html#render?card=…`, `capturePage` por página 1080×H, `nativeImage.toJPEG(92)`; LinkedIn → `pdf-lib`), `apps/video-editing/src/api.js` (fetch à `config.apiUrl` com o JWT da sessão, erros em pt)
- Modify: `apps/video-editing/package.json` (dep `pdf-lib`)

**Interfaces:**
- Consumes: rotas do Task 4; mídia: `POST /v1/pipeline/:id/media` → PUT → `…/complete` e `PATCH …/media/order` (rotas existentes; apagar as anteriores pelo `DELETE` existente da mídia); fotos: `POST /v1/carousel-photos` → PUT → `…/:id/complete`.
- Produces (preload `window.artify`): `canvaNewCard({title, platform})` (cria card de ideia `carousel`/`document` pela rota de criar card que já existe e já chama `canvaCreate`), `canvaList()`, `canvaGet(cardId)`, `canvaCreate(cardId, {style, ratio})`, `canvaOps(cardId, ops, baseRev)`, `canvaStyles()`, `canvaStyleSave(name, cardId)`, `canvaStyleDelete(id)`, `canvaPhotos()`, `canvaPhotoUpload(file: {name, bytes})` (converte para JPEG com `nativeImage`), `canvaExport(cardId, {toCard: boolean, toFolder: boolean})`, `canvaWatch(cardId)` / `onCanvaActivity(cb)` (Realtime `card_activity` INSERT filtrado pelo card; ignora as do próprio app por `origin = 'api'`+`origin_detail = 'desktop'`; a api grava `origin_detail` a partir do header `x-client: desktop`, igual à extensão).

- [ ] **Step 1:** Teste de fumaça com `node --test apps/video-editing/test/api.test.mjs`: `api.js` traduz 401 em "Sua sessão expirou. Entre de novo." e 409 `canvas_not_exported` na frase da spec (fetch falso).
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS; `ARTIFY_DEMO=1 npm start` sobe sem erro no console.
- [ ] **Step 5:** Commit `feat(desktop): dados, ao vivo e exportação do Canva`.

### Task 8: App de desktop — tela do Canva

**Files:**
- Create: `apps/video-editing/renderer/src/sections/Canva.jsx` (lista + editor), `renderer/src/canva/Stage.jsx` (fundo infinito, zoom 10–400 %, pan, páginas lado a lado com 0 px de vão e linha divisória, número da página), `renderer/src/canva/PageView.jsx` (desenha uma página em DOM; o mesmo componente na rota `#render`), `renderer/src/canva/Transformer.jsx` (alças de mover/redimensionar/girar, Shift = proporção, guias de alinhamento a 6 px), `renderer/src/canva/LeftPanel.jsx` (Texto: Título/Subtítulo/Texto; Imagens: Minhas imagens + Enviar; Formas; Fundo; Estilos), `renderer/src/canva/Inspector.jsx`, `renderer/src/canva/PagesStrip.jsx`, `renderer/src/canva/TopBar.jsx`, `renderer/src/canva/sync.js`, `renderer/src/canva/history.js`
- Modify: `renderer/vite.config.mjs` (alias `@canvas` → `../../packages/render/src/canvas.ts` e `canvas-styles.ts`), `renderer/src/App.jsx` e `components/Sidebar.jsx` (item "Canva", ícone `LayoutTemplate`, ⌘4), `sections/Content.jsx` (botão "Criar carrossel"/"Abrir no Canva" em card de carrossel/documento → `bus.emit('canva:open', {cardId})`)
- Test: `apps/video-editing/renderer/test/sync.test.mjs`, `history.test.mjs` (vitest no app, devDependency)

**Interfaces:**
- Consumes: Task 1 por `@canvas`; Task 7 (`window.artify.canva*`).
- Produces:
  - `createSync({ cardId, send(ops, baseRev), onDoc(doc) })` com `apply(ops)` (otimista, local por `applyOps`), `remote(doc)` (rebase: `doc` remoto + `applyOps` das pendentes), flush com debounce 400 ms, uma requisição por vez; erro de rede → tenta de novo em 2 s, mostra "Sem conexão, guardando…".
  - `createHistory()` com `push(before, after)`, `undo()`, `redo()` (até 100 passos; desfazer gera ops inversas e passa pelo sync).
  - Auto-exportação: 3 s sem mudança e `export !== 'fresh'` → `canvaExport(cardId, {toCard: true})`; status na barra: "Imagens atualizadas" / "Gerando imagens…" / "Imagens desatualizadas".
  - Ao vivo: atividade de outra origem → selo "Claude editando" na página mexida por 3 s e rolagem suave até ela; se a pessoa está editando o mesmo texto, aviso "o Claude mudou este texto · Ver".
  - Atalhos: ⌘Z/⇧⌘Z, ⌘C/⌘V/⌘D, Delete, setas (1 px, Shift 10 px), ⌘+/⌘−/⌘0, espaço+arrastar, ⌘+rolagem e pinça.

- [ ] **Step 1:** Testes: `sync` — pendente `el.set {x}` + remoto com `text` novo → doc final com os dois; pendente em página apagada no remoto → descartada sem exceção. `history` — undo de `el.set {x:10}` volta o x anterior; redo reaplica.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar as peças (design segue os tokens de `renderer/src/styles.css` e os componentes de `components/ui.jsx`).
- [ ] **Step 4:** Testes PASS; `npm run ui` sem erro; snapshots (`ARTIFY_DEMO=1 ARTIFY_DEMO_LIVE=1`, hook `ARTIFY_SNAPSHOT`) de: lista, editor com 5 páginas a 50 % de zoom, elemento selecionado com inspetor, troca para 1:1, painel Estilos, página nascendo ao vivo, exportação concluída. Olhar cada imagem e corrigir o que estiver feio antes de seguir.
- [ ] **Step 5:** Commit `feat(desktop): Canva (editor de carrossel)`.

### Task 9: Build, documentação e entrega local

**Files:**
- Modify: `apps/video-editing/README.md`, `CLAUDE.md` (linha do `apps/video-editing` e seção curta "Canva" com tools, colunas e códigos), `~/.claude/CLAUDE.md` não muda.

- [ ] **Step 1:** `pnpm typecheck && pnpm --filter @repo/render test && pnpm --filter @repo/core test && pnpm --filter @repo/mcp test && pnpm --filter web test` → tudo verde (colar a saída no relatório).
- [ ] **Step 2:** `cd apps/video-editing && npm run build && codesign --force --deep -s - dist/mac-arm64/artify.app && npm run install-app`; abrir e conferir a seção Canva em modo demonstração.
- [ ] **Step 3:** Atualizar README e CLAUDE.md; commit `docs: Canva`.
- [ ] **Step 4:** Pedir ao Gabriel o ok para produção. Com o ok: `db push` da `20261130000100` pelo túnel → deploy da `artify-api` no Coolify, esperar terminar → deploy da `artify-mcp` → merge na `main` (Vercel). Depois: login real no app, abrir um card de carrossel, pedir no Claude.ai "cria o carrossel do card X no Canva" e ver chegando ao vivo; exportar; conferir `card_media`.

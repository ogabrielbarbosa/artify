# Canva: estilo Impacto e imagens pelo assistente — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O assistente (MCP) cria carrosséis do Canva no estilo "Impacto" (o visual dos posts do Gabriel) com imagens que ele busca por URL ou gera com o Gemini, e o app do Mac tira o fundo das imagens marcadas para recorte.

**Architecture:** O documento do Canva (`@repo/render/canvas`) ganha espaços de imagem (`slot`, `brief`, `cutout`, `required`) e o estilo de sistema Impacto. Uma tool nova `set_canvas_image` grava o pedido no elemento e enfileira o job `canvas_image` (worker na api), que baixa a URL com o fetch seguro ou gera com o Gemini, guarda em `carousel_photo` e liga a foto ao elemento pelo caso de uso do core, como o usuário que pediu. O app de desktop recorta com um helper Swift (Vision, macOS 14+) e sobe o PNG.

**Tech Stack:** TypeScript (pnpm/Turborepo), Drizzle + migrations do Supabase CLI, pg-boss, `@google/genai`, `sharp`, Hono, MCP SDK, Electron + React (app em `apps/video-editing`, fora do workspace pnpm), Swift (Vision).

**Spec:** `docs/superpowers/specs/2026-12-03-canva-estilo-com-imagens-design.md`

## Global Constraints

- Caso de uso no `packages/core`; api e MCP só autenticam e delegam. Escrita privilegiada só em `packages/jobs`.
- Gemini e downloads nunca chamados em teste: fakes e fixtures. Testes do banco só na stack local (`pnpm exec supabase start`).
- Migration nova só soma; aplicar só local nos testes. Nada de `db push` neste plano (fica no "Pendente antes de produção").
- Gerar imagem: só para o Canva, só com Gemini, modelo de `GEMINI_MODEL_IMAGE`.
- Limite de geração: `CANVAS_IMAGE_DAILY_LIMIT = 30` por company por dia de `America/Sao_Paulo`, sem exceção para superadmin.
- Download de imagem: até 15 MB, só `image/jpeg|png|webp|gif`, host público em cada redirect.
- Foto guardada: lado maior até 2160 px (JPEG ≤ 5 MB); recorte PNG até 1600 px e ≤ 10 MB. Bucket `carousel-photos`: 10 MB, `image/jpeg` e `image/png`.
- `brief` até 300 caracteres. Slot padrão `hero`.
- Nada de processamento pesado novo na VPS além do `sharp`; o recorte só no app.
- Textos para a pessoa em português, sem jargão; códigos de erro em inglês snake_case.
- Branch `feat/canva-impacto` na raiz do repo (sem worktree). Commits pequenos, mensagem em português no padrão `feat(canva): …`.

## Review Focus

1. URL que devolve HTML (página do Google Imagens, não o arquivo) → o job falha com `not_an_image` e o texto pede a URL direta do arquivo.
2. O assistente chama `set_canvas_image` duas vezes no mesmo espaço antes da primeira terminar → vale a última (o job confere que o pedido gravado no elemento ainda é o dele antes de ligar a foto).
3. A pessoa apaga o elemento ou agenda a publicação enquanto a imagem é baixada → job `succeeded` com `applied: false`, nada quebra, a foto fica na biblioteca.
4. Imagem recortada que é trocada por outra (nova `photo_id` com `cutout: true`) → o app recorta a nova e não reaproveita o recorte da anterior.
5. 31ª geração no dia → `quota_exceeded` antes de enfileirar; busca por URL continua funcionando.

Cada item tem teste na task dona (marcado com **[RF n]**).

---

### Task 1: Espaços de imagem no documento do Canva

**Files:**
- Modify: `packages/render/src/canvas.ts` (tipos `ImageEl`/`ProfileEl`, parse dos elementos ~L150-178, `rebuild` ~L307-312, `estimateOverflow` não muda)
- Test: `packages/render/test/canvas.test.ts`

**Interfaces:**
- Produces:
  - `ImageEl = Base & { kind: 'image'; photo_id: string | null; fit: 'cover' | 'contain'; radius: number; cutout: boolean; brief: string | null; slot: string | null; required: boolean; pending: string | null }` (`pending`: id do pedido de imagem em andamento, ver Task 5)
  - `ProfileEl` ganha `variant: 'full' | 'handle'`
  - `export const IMAGE_BRIEF_MAX = 300`
  - `export function findSlot(page: CanvasPage, slot: string): { target: 'element'; el: ImageEl } | { target: 'background' } | null` — o elemento de imagem com aquele `slot`; senão, se o layout marca o fundo como slot (ver Task 2), `background`; senão `null`.
  - `export const BACKGROUND_SLOT_LAYOUTS` não existe: o fundo é slot quando `page.background` tem `slot: string | null` → `PageBackground = { color; photo_id; dim; slot: string | null; pending: string | null }` (padrão `null` nos dois).

- [ ] **Step 1: Testes que falham**, em `canvas.test.ts`:
  - `parseCanvas aceita doc antigo sem os campos novos` → imagem sai com `cutout: false, brief: null, slot: null, required: false, pending: null`; perfil com `variant: 'full'`; fundo com `slot: null`.
  - `parseCanvas recusa brief com mais de 300 caracteres` → lança `CanvasError` com detail contendo `brief`.
  - `el.set muda cutout e brief` → valores gravados.
  - `page.set com layout novo leva a imagem pelo slot` → página com imagem `slot: 'hero'`, `photo_id: P`, `cutout: true`, `brief: 'x'`; depois de `page.set { layout: <outro com slot hero> }`, o elemento `hero` novo tem `photo_id: P`, `cutout: true`, `brief: 'x'` (posição e tamanho do layout novo).
  - `page.set com layout sem o slot descarta a imagem` (não lança).
  - `findSlot acha elemento, fundo e null`.
- [ ] **Step 2:** `pnpm --filter @repo/render test test/canvas.test.ts` → FAIL.
- [ ] **Step 3: Implementar.** No parse: `cutout` via `boolOf(…, false)`, `brief` string ≤ `IMAGE_BRIEF_MAX` ou `null`, `slot` `/^[a-z][a-z0-9_]{0,23}$/` ou `null`, `required` `boolOf(…, false)`, `variant` `oneOf(['full','handle'], 'full')`, `background.slot` como `slot`. No `rebuild`: depois de `buildPage`, para cada imagem do layout novo com `slot`, copiar `photo_id`, `cutout`, `brief` da imagem de mesmo `slot` da página antiga; idem para `background.slot` (copia `photo_id` e `dim` como já faz hoje).
- [ ] **Step 4:** mesmo comando → PASS; `pnpm --filter @repo/render typecheck`.
- [ ] **Step 5: Commit** `feat(canva): espaços de imagem no documento (slot, brief, recorte)`.

### Task 2: Fonte de título e estilo de sistema Impacto

**Files:**
- Create: `packages/render/fonts/<fonte>-400.<ext>`, `<fonte>-700.<ext>`, `OFL-<fonte>.txt`
- Modify: `packages/render/src/hash.ts` (`FontKey` e `FONTS`), `packages/render/fonts/README.md`, `packages/render/src/canvas-styles.ts`, o renderizador de perfil no app `apps/video-editing/renderer/src/canva/PageView.jsx` (variant `handle`)
- Test: `packages/render/test/canvas.test.ts`, `packages/render/test/fonts.test.ts`

**Interfaces:**
- Consumes: Task 1 (`slot`, `required`, `cutout`, `variant`, `background.slot`).
- Produces: estilo `{ id: 'impacto', name: 'Impacto' }` em `SYSTEM_STYLES`, layouts `cover`, `cover_photo`, `content`, `end`; `FontKey` nova (nome decidido no Step 1).

- [ ] **Step 1: Escolher a fonte.** Comparar lado a lado com as capas do Gabriel (baixar com o comando da seção "Recon" no fim) candidatas OFL pesadas e largas (Archivo Black, Archivo Expanded ExtraBold, Anton, Bebas Neue). Escolher a mais próxima; precisa ter 400 e 700 (ou repetir o arquivo pesado nos dois). Registrar a escolha no README das fontes.
- [ ] **Step 2: Testes que falham:**
  - `fonts.test`: a chave nova está em `FONTS` e os dois arquivos existem.
  - `Impacto: cada layout monta em 4:5 e 1:1` (`buildPage` não lança, nada sai da página).
  - `Impacto cover`: tem perfil `variant: 'handle'`, uma `shape` `line`, `title` centralizado com `uppercase: true` e `font: '$title'`, `kicker` centralizado, imagem `slot: 'hero'`, `required: true`, `cutout: true`.
  - `Impacto cover_photo`: `background.slot === 'hero'`, `dim` entre 35 e 55, `title`/`kicker` com cor `#FFFFFF`, nenhuma imagem `required`; `findSlot(page,'hero')` → `background`.
  - `Impacto content`: imagem `slot: 'hero'` com `required: false`.
  - `Impacto end`: tem `cta`.
  - `tema do Impacto`: `background '#FFFFFF'`, `text '#111111'`, `muted '#5B5B5B'`, `accent '#1D9BF0'`, `title_font` = chave nova, `body_font 'inter'`.
- [ ] **Step 3:** `pnpm --filter @repo/render test` → FAIL.
- [ ] **Step 4: Implementar** o estilo (coordenadas em 4:5, medidas comparando com as capas) e o perfil `handle` no app (só `@handle` + selo, sem foto nem nome). Conferir que `apps/web/scripts/copy-render-assets.mjs` copia a fonte nova (se copia a pasta inteira, nada a fazer).
- [ ] **Step 5:** `pnpm --filter @repo/render test && pnpm --filter @repo/render typecheck` → PASS. No app (`npm run dev`), criar um carrossel Impacto e conferir as 4 páginas a olho contra as capas.
- [ ] **Step 6: Commit** `feat(canva): estilo Impacto e fonte de título`.

### Task 3: Migration (fotos PNG, origem da foto, job `canvas_image`, preço por imagem)

**Files:**
- Create: `supabase/migrations/20261203000100_canva_imagens.sql`
- Modify: `packages/db/src/schema/domain.ts` (`carouselPhoto`), tipos de custo se houver enum em TS
- Test: `packages/db/test/canva-imagens.test.ts`

**Interfaces:**
- Produces: `carousel_photo.mime text not null default 'image/jpeg' check (mime in ('image/jpeg','image/png'))`, `cutout_of uuid null references carousel_photo(id) on delete cascade`, `source text not null default 'upload' check (source in ('upload','url','generated','cutout'))`, `source_url text null`, `prompt text null`; índice `(company_id, source, created_at)`; `job.kind` aceita `canvas_image`; `usage_price.kind` aceita `image`; `usage_cost` multiplica `image` por `usage_event.images` (coluna nova `images int not null default 0` em `usage_event`); bucket `carousel-photos` com `file_size_limit = 10485760` e `allowed_mime_types = '{image/jpeg,image/png}'`; `grant insert (mime, cutout_of, source) on carousel_photo to app_user`.

- [ ] **Step 1: Teste que falha** (stack local): insere `carousel_photo` com `mime 'image/png'`, `source 'cutout'`, `cutout_of` = outra foto; insere `job` com `kind 'canvas_image'`; `source 'x'` lança; apagar a original apaga o recorte (cascade).
- [ ] **Step 2:** `pnpm --filter @repo/db test test/canva-imagens.test.ts` → FAIL.
- [ ] **Step 3:** Escrever a migration (recriar `job_kind_check` com a lista atual de `20261029000100_base_de_conhecimento.sql:122` + `canvas_image`; recriar o check de `usage_price.kind` e a view `usage_cost` somando `images * price` para `kind = 'image'`), `pnpm exec supabase db reset`, atualizar o Drizzle.
- [ ] **Step 4:** teste → PASS; `pnpm --filter @repo/db typecheck`.
- [ ] **Step 5: Commit** `feat(canva): fotos PNG, origem da foto e job canvas_image`.

### Task 4: Baixar imagem com segurança e gerar imagem no Gemini

**Files:**
- Modify: `packages/integrations/src/documents/download.ts` (extrair `fetchPublic`), `packages/integrations/src/gemini/client.ts`, `packages/integrations/src/usage.ts` (campo `images`), `packages/integrations/src/index.ts`
- Create: `packages/integrations/src/images/download-image.ts`
- Test: `packages/integrations/test/download-image.test.ts`, `packages/integrations/test/gemini-image.test.ts`

**Interfaces:**
- Produces:
  - `fetchPublic(url: string, o: { maxBytes: number; fetch?: typeof fetch; lookup?: (h: string) => Promise<string[]>; accept?: string }): Promise<{ bytes: Uint8Array; contentType: string | null; finalUrl: string }>` — o laço de redirect com `assertPublic` e `readCapped` que já existe, sem a parte de PDF/HTML. `downloadDocument` passa a usá-lo (os testes atuais dele seguem passando).
  - `downloadImage(url: string, o?: { maxBytes?: number; fetch?; lookup? }): Promise<{ bytes: Uint8Array; mime: 'image/jpeg'|'image/png'|'image/webp'|'image/gif'; finalUrl: string }>`; erros `ImageError` com `code: 'blocked_url' | 'image_unreachable' | 'not_an_image' | 'too_large'`. O tipo vem dos bytes mágicos (não só do header). Padrão `maxBytes` 15 MB.
  - `AI.generateImage(a: { prompt: string; aspect: '1:1'|'3:4'|'4:3'|'9:16'|'16:9' }): Promise<{ bytes: Uint8Array; mime: string }>`; lança `ImageGenerationRefused` quando o modelo não devolve imagem (bloqueio de segurança ou só texto). `GeminiOptions.models` ganha `image?: string`; sem ele, `generateImage` lança `Error('image model not configured')`. Emite `emitUsage({ provider:'gemini', operation:'image', sku: model, images: 1, … tokens })`.
- [ ] **Step 1: Testes que falham** com `fetch` e `lookup` falsos: JPEG ok; PNG ok; HTML com `content-type: image/jpeg` → `not_an_image` **[RF 1]**; 16 MB → `too_large`; redirect para `10.0.0.1` → `blocked_url`; 404 → `image_unreachable`. Gemini com o SDK falso (o padrão dos testes do `client.ts`): resposta com `inlineData` → bytes; resposta só com texto ou `finishReason: 'SAFETY'`/`'PROHIBITED_CONTENT'` → `ImageGenerationRefused`; uso emitido com `images: 1`.
- [ ] **Step 2:** `pnpm --filter @repo/integrations test` → FAIL nos novos.
- [ ] **Step 3: Implementar.** Gerar com `ai.models.generateContent({ model, contents: prompt, config: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio } } })` (conferir a forma atual na doc do `@google/genai` via context7 antes).
- [ ] **Step 4:** testes → PASS (inclusive os antigos de `downloadDocument`); typecheck.
- [ ] **Step 5: Commit** `feat(integrations): baixar imagem pública e gerar imagem no Gemini`.

### Task 5: Caso de uso `requestCanvasImage` e fotos PNG no core

**Files:**
- Create: `packages/core/src/actions/canvas-images.ts`
- Modify: `packages/core/src/actions/deps.ts` (`JobsPort.enqueueCanvasImage`, `ActionDeps.imageGeneration?: boolean`), `packages/core/src/actions/canvas.ts` (`CanvasWarning.code` + `'image_missing'`, `warningsTx`), `packages/core/src/actions/carousel-photos.ts` (PNG e `cutoutOf`), `packages/core/src/index.ts`
- Test: `packages/core/test/canvas-images.test.ts`, `packages/core/test/carousel-photos.test.ts`, `packages/core/test/canvas.test.ts`

**Interfaces:**
- Consumes: Task 1 (`findSlot`, campos), Task 3 (colunas).
- Produces:
  - `export const CANVAS_IMAGE_DAILY_LIMIT = 30`
  - `requestCanvasImage(deps: ActionDeps, ctx: RequestContext, a: { cardId: string; pageId: string; slot?: string; elementId?: string; source: { url: string } | { prompt: string }; cutout?: boolean; brief?: string }): Promise<{ jobId: string; elementId: string | null; target: 'element' | 'background' }>`
    1. valida (`url` http/https ≤ 2000; `prompt` 3–2000; `brief` ≤ 300); `prompt` sem `deps.imageGeneration` → `not_configured`;
    2. `prompt`: conta `carousel_photo` `source='generated'` + `job` `kind='canvas_image'` com `payload->>'mode'='prompt'` em `queued|running` da company desde 00:00 de SP; ≥ 30 → `ActionError('quota_exceeded', 'limite de 30 imagens geradas por dia; volta amanhã às 0h. Busque a imagem por URL')` **[RF 5]**;
    3. `applyCanvasOps` com `el.set { brief, cutout, pending: <uuid novo> }` no elemento do slot (ou `el.add` de imagem com `slot`, tamanho padrão: `x 0, y = metade da altura, w 1080, h = metade`), ou `page.set { background: { pending } }` no fundo **[RF 2]**;
    4. `deps.jobs.enqueueCanvasImage({ companyId, cardId, pageId, elementId|null, target, pending, mode: 'url'|'prompt', url?, prompt?, aspect, ...origin })`.
  - `JobsPort.enqueueCanvasImage(a): Promise<{ jobId: string }>`
  - `createCarouselPhoto(…, a: { bytes; width; height; mime?: 'image/jpeg'|'image/png'; cutoutOf?: string })`: PNG até 10 MB e caminho `.png`; `cutoutOf` precisa ser foto `ready` da company; grava `source = cutoutOf ? 'cutout' : 'upload'`. `completeCarouselPhoto` confere o `mime` gravado.
  - `warningsTx`: imagem `required` sem `photo_id` (e fundo com `slot` sem foto em página cujo layout exige — tratar `background.slot` como obrigatório) → `{ page, element?, code: 'image_missing' }`.
  - `listCarouselPhotosTx` devolve também `mime` e `cutout_of`.
- [ ] **Step 1: Testes que falham** (stack local, `JobsPort` falso): enfileira com o payload acima; grava `brief`/`cutout`/`pending` no elemento; slot inexistente cria elemento; fundo do `cover_photo`; card travado → `conflict`; `prompt` sem geração → `not_configured`; 30 gerações no dia → `quota_exceeded` e `url` segue ok; `image_missing` na capa vazia e ausente no `content` vazio; PNG de 9 MB aceito e JPEG de 6 MB recusado; `cutoutOf` de outra company → `not_found`.
- [ ] **Step 2:** `pnpm --filter @repo/core test test/canvas-images.test.ts` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** `pnpm --filter @repo/core test` → PASS; typecheck.
- [ ] **Step 5: Commit** `feat(canva): pedir imagem para uma página (core)`.

### Task 6: Job `canvas_image`

**Files:**
- Create: `packages/jobs/src/handlers/canvas-image.ts`
- Modify: `packages/jobs/src/enqueue.ts` (`enqueueCanvasImage` + `createJobsPort`), `packages/jobs/src/queues.ts`, `packages/jobs/src/boss.ts` (fila, `retryLimit: 2`, `localConcurrency: 2`), `packages/jobs/src/deps.ts`, `packages/jobs/src/config.ts`, `packages/jobs/src/index.ts`
- Test: `packages/jobs/test/canvas-image.test.ts`, `packages/jobs/test/fakes.ts`

**Interfaces:**
- Consumes: Task 4 (`downloadImage`, `AI.generateImage`, `ImageError`, `ImageGenerationRefused`), Task 5 (payload).
- Produces:
  - `CanvasImageData = { companyId; jobId; cardId; pageId; elementId: string | null; target: 'element'|'background'; pending: string; mode: 'url'|'prompt'; url?: string; prompt?: string; aspect: string }`
  - `JobDeps.applyCanvasImage?: (a: { companyId: string; userId: string; cardId: string; pageId: string; elementId: string | null; target: 'element'|'background'; pending: string; photoId: string }) => Promise<'applied' | 'card_locked' | 'element_gone' | 'superseded'>` — ligado na api (Task 7).
  - `JobDeps.images?: { download: typeof downloadImage }` (padrão o real), gerador = `deps.ai.generateImage`.
  - `canvasImage(deps: JobDeps, data: CanvasImageData): Promise<void>`
- Fluxo: `markJobRunning` → bytes (url ou prompt) → `sharp(bytes).rotate()`, `.resize({ width/height máx 2160, fit: 'inside', withoutEnlargement: true })`, PNG se `hasAlpha` (≤ 10 MB) senão JPEG q88 (≤ 5 MB, cai para 1600 px q80) → sobe em `carousel-photos` por `deps.carouselPhotos` → insere `carousel_photo` `ready`, `source` `url|generated`, `source_url`/`prompt` → `applyCanvasImage` → `finishJob(sql, jobId, { photo_id, applied, reason? })`.
- Erros definitivos (`failJob` sem lançar): `blocked_url`, `image_unreachable`, `not_an_image`, `too_large`, `generation_refused`, `decode_failed`. Erro de Storage/rede do Gemini lança (retry).
- [ ] **Step 1: Testes que falham** com fakes: url ok → foto `source 'url'` e `applyCanvasImage` chamado com o `pending`; prompt ok → `source 'generated'`; `not_an_image` → job `failed` com esse erro e nenhuma foto; recusa do Gemini → `generation_refused`; `applyCanvasImage` devolve `card_locked` → job `succeeded` com `{ applied: false, reason: 'card_locked' }` e foto mantida **[RF 3]**; `superseded` → idem **[RF 2]**; PNG com alpha continua PNG; JPEG de 4000 px sai com 2160.
- [ ] **Step 2:** `pnpm --filter @repo/jobs test test/canvas-image.test.ts` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** teste → PASS; `pnpm --filter @repo/jobs test test/boss.test.ts` (fila registrada) → PASS.
- [ ] **Step 5: Commit** `feat(canva): job canvas_image (baixar ou gerar e ligar à página)`.

### Task 7: API — rota, port do worker e env

**Files:**
- Modify: `apps/api/src/routes/canvas.ts` (`POST /v1/pipeline/:id/canvas/images`), `apps/api/src/routes/carousel-editor.ts` (`mime`, `cutoutOf` no `POST /carousel-photos`), `apps/api/src/server.ts` (`applyCanvasImage`, `imageGeneration`), `apps/api/src/env.ts` (`GEMINI_MODEL_IMAGE` opcional; cria o client Gemini também quando só ele estiver presente), `.env.example`
- Modify: `packages/core/src/actions/canvas-images.ts` → acrescentar `attachCanvasImage(deps, ctx, a: { cardId; pageId; elementId|null; target; pending; photoId }): Promise<'applied'|'card_locked'|'element_gone'|'superseded'>` (acrescentar nesta task; aplica `el.set { photo_id, pending: null }` só se o `pending` gravado é o mesmo; card com publicação travada → `card_locked`)
- Test: `apps/api/test/canvas-images.test.ts`, `packages/core/test/canvas-images.test.ts` (casos do `attachCanvasImage`)

**Interfaces:**
- Consumes: Tasks 5 e 6.
- Produces: rota `{ source, slot?, elementId?, cutout?, brief? }` → `202 { jobId, elementId, target }`; `server.ts` liga `applyCanvasImage` com `resolveRequestContext(sql, { userId, requestedCompanyId: companyId, action: 'canvas_image', origin: 'automation', originDetail: 'canvas_image' })` e chama `attachCanvasImage`.
- [ ] **Step 1: Testes que falham:** rota 202 e chama o port de jobs; sem JWT 401; `prompt` sem `GEMINI_MODEL_IMAGE` → 503 `not_configured`; `attachCanvasImage` com `pending` diferente → `superseded` e doc intacto.
- [ ] **Step 2:** `pnpm --filter @repo/api test test/canvas-images.test.ts` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** testes → PASS; `pnpm --filter @repo/api typecheck`; `curl -s localhost:8787/v1/health` com a api de pé → `{"ok":true}`.
- [ ] **Step 5: Commit** `feat(api): pedir imagem do Canva e ligar a foto pelo worker`.

### Task 8: MCP — tool `set_canvas_image`, kit e playbook

**Files:**
- Modify: `packages/core/src/mcp/tools/canvas.ts` (tool nova; `get_canvas_kit` com `image_generation: boolean`, `image_daily_limit`, `generated_today` e os slots por layout), `packages/core/src/mcp/index.ts`, `packages/core/src/mcp/prompts/escrever_carrossel.md` (+ `pnpm --filter @repo/core gen` se o `markdown.generated.ts` é gerado), `apps/mcp/src/env.ts` (`GEMINI_MODEL_IMAGE` só como chave), `apps/mcp/test/protocol.test.ts` (lista de tools)
- Test: `packages/core/test/mcp/canvas.test.ts`, `packages/core/test/mcp/prompts.test.ts`

**Interfaces:**
- Consumes: Task 5 (`requestCanvasImage`).
- Produces: tool `set_canvas_image` com input `{ card_id, page_id, slot?: string (padrão 'hero'), element_id?, url?: string, prompt?: string, cutout?: boolean, brief?: string }` (exatamente um de `url`/`prompt`, senão `invalid_args`), output `{ job_id, element_id, target }`. Descrição: "Use para pôr a imagem de uma página do Canva: `url` de uma imagem que você achou (o link direto do arquivo .jpg/.png, não a página) ou `prompt` para gerar (objeto, cena, conceito; o gerador recusa pessoas reais e personagens: busque esses). `cutout: true` tira o fundo no app. Não espere: escreva as outras páginas e confira com `get_job` no fim."
- Playbook (seção Canva do `escrever_carrossel`): estilo Impacto e a escolha da capa (`cover` personagem recortado × `cover_photo` foto inteira); para cada página com imagem, **buscar** (pessoa real, personagem, logo, print) ou **gerar** (objeto, cena, conceito); URL direta do arquivo, grande e sem marca d'água; `cutout: true` para personagem sobre fundo claro; escrever todas as páginas antes; no fim `get_job` de cada imagem e, se `generation_refused`/`quota_exceeded`, buscar por URL.
- [ ] **Step 1: Testes que falham:** tool registrada e listada no protocolo; `url` e `prompt` juntos → `invalid_args`; delega para `requestCanvasImage` (fake) e formata o resumo; kit mostra `image_generation` e os slots do Impacto; playbook menciona `set_canvas_image`.
- [ ] **Step 2:** `pnpm --filter @repo/core test test/mcp/canvas.test.ts` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** `pnpm --filter @repo/core test && pnpm --filter @repo/mcp test` → PASS.
- [ ] **Step 5: Commit** `feat(mcp): set_canvas_image e playbook do estilo Impacto`.

### Task 9: Helper de recorte (Swift) no app

**Files:**
- Create: `apps/video-editing/native/cutout/main.swift`, `apps/video-editing/scripts/build-cutout.mjs`, `apps/video-editing/src/cutout.js`
- Modify: `apps/video-editing/package.json` (`"cutout": "node scripts/build-cutout.mjs"`, chamado no `build` e no `dev`; `build.files`/`extraResources` com o binário), `apps/video-editing/scripts/dev.mjs`, `apps/video-editing/README.md`
- Test: `apps/video-editing/test/cutout.test.mjs`

**Interfaces:**
- Produces:
  - Binário `cutout <entrada> <saida.png>`: `VNGenerateForegroundInstanceMaskRequest` com todas as instâncias, `generateMaskedImage(…, croppedToInstancesExtent: true)`, PNG com alpha, lado maior ≤ 1600. Saídas: código 0 ok; 2 = nada encontrado; 3 = macOS < 14; 1 = erro. Compilado com `swiftc -O` para `build/bin/cutout`.
  - `src/cutout.js`: `cutout(bytes: Buffer, o?: { bin?: string }): Promise<{ ok: true; png: Buffer } | { ok: false; reason: 'no_subject' | 'unsupported_os' | 'failed' }>` (arquivos temporários em `os.tmpdir()`, apaga no fim).
- [ ] **Step 1: Teste que falha** com um `bin` falso (script shell que copia um PNG fixo / sai com 2 / sai com 3): mapeia cada saída para o resultado acima e apaga os temporários.
- [ ] **Step 2:** `cd apps/video-editing && npm test` → FAIL.
- [ ] **Step 3: Implementar** o Swift, o script de build e o wrapper.
- [ ] **Step 4:** `npm test` → PASS; `npm run cutout && ./build/bin/cutout <uma capa baixada na Recon> /tmp/x.png` → arquivo PNG com alpha (`sips -g hasAlpha` → `yes`).
- [ ] **Step 5: Commit** `feat(video-editing): helper nativo de recorte (Vision)`.

### Task 10: App — espaço de imagem, recorte automático, chave "Tirar o fundo" e exportação

**Files:**
- Modify: `apps/video-editing/src/canva.js` (`uploadPhoto` aceita `{ bytes, png?: true, cutoutOf? }`; `photos()` devolve `mime`, `cutout_of`), `apps/video-editing/src/main.js` + `src/preload.js` (`canva:cutout` → baixa a foto, `cutout()`, sobe PNG com `cutoutOf`, devolve `{ photoId } | { reason }`), `apps/video-editing/renderer/src/canva/useCanvaDoc.js` (fila de recortes), `renderer/src/canva/PageView.jsx` e `StylePreview.jsx` (espaço vazio pontilhado com o `brief`; "buscando imagem…" quando `pending`), `renderer/src/canva/Inspector.jsx` (chave **Tirar o fundo**), `src/export.js`/`useCanvaDoc.exportNow` (espera recortes)
- Create: `apps/video-editing/renderer/src/canva/cutouts.js`
- Test: `apps/video-editing/test/cutouts.test.mjs`

**Interfaces:**
- Consumes: Task 9 (`canva:cutout`), Task 1 (campos), Task 3 (`cutout_of`).
- Produces: `planCutouts(doc: CanvasDoc, photos: { id; mime; cutout_of }[]): { pageId; elementId; photoId; reuse?: string }[]` — imagens com `cutout: true` cuja foto não é recorte (`cutout_of` nulo); `reuse` = id de um recorte já existente daquela foto. Puro, testável.
- Regras: roda ao abrir o doc e a cada `photo_id` novo que chega ao vivo; um recorte por vez; troca o `photo_id` com `c.change(ops, { record: false })`; falha `no_subject`/`unsupported_os` deixa a original e marca o elemento só na UI (estado local, não no doc). Desligar a chave **Tirar o fundo** volta o `photo_id` para o `cutout_of` da foto atual e grava `cutout: false`; ligar grava `cutout: true` (o plano faz o resto). `exportNow` aguarda a fila de recortes vazia antes de gerar e mostra "tirando o fundo…" **[RF 4: foto nova com `cutout: true` entra no plano mesmo que a antiga já tivesse recorte]**.
- [ ] **Step 1: Testes que falham** para `planCutouts`: imagem com recorte pendente entra; já recortada não entra; reaproveita recorte existente; foto trocada depois do recorte entra de novo **[RF 4]**; `cutout: false` não entra.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implementar** o plano e a UI.
- [ ] **Step 4:** `npm test` → PASS. Manual com `npm run dev` + api local: criar carrossel Impacto, `POST /v1/pipeline/:id/canvas/images` com uma URL de personagem e `cutout: true`, ver o espaço "buscando imagem…", a imagem chegar e sair sem fundo; exportar e conferir o JPEG.
- [ ] **Step 5: Commit** `feat(video-editing): espaço de imagem, recorte automático e Tirar o fundo`.

### Task 11: Documentação e verificação final

**Files:**
- Modify: `CLAUDE.md` (exceção "gera imagem só no Canva, com Gemini — decisão do Gabriel em 2026-12-03"; estilo Impacto; `set_canvas_image`; `GEMINI_MODEL_IMAGE`; limite de 30; "Pendente antes de produção (Canva imagens)" copiado da spec), `.env.example`, `apps/video-editing/README.md`

- [ ] **Step 1:** Escrever.
- [ ] **Step 2:** `pnpm typecheck && pnpm test` (stack local de pé) → tudo verde; `cd apps/video-editing && npm test` → verde.
- [ ] **Step 3: Commit** `docs: Canva com imagens pelo assistente`.

---

## Recon (para a Task 2 e o teste manual da Task 9)

Capas do Gabriel (só leitura, VPS):

```bash
echo "select thumbnail_url from post where account_id='f8756f9b-e159-4dfc-a82a-50d6dbbee57e' and format='carousel' order by posted_at desc;" \
  | ssh vps 'docker exec -i supabase-db-roih772zok28jm80bnk5uyls psql -U postgres -d postgres -At'
```

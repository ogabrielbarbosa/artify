# H1 — Editor de carrossel: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** tela Carrosséis com editor slide a slide, prévia ao vivo no navegador, templates da company e o Claude visto ao vivo escrevendo pelo MCP.

**Architecture:** o `packages/render` ganha fontes/emoji injetáveis (`createRenderer`), entradas `browser` e `fit`, e o template resolvido (`base + style + options`). Slides ganham `id`; ações por slide no `core` gravam `card_activity` (Realtime), que o editor escuta para reler o card e redesenhar só o slide que mudou. Templates em `carousel_template` (sistema + company); o card guarda `carousel_template_id`.

**Tech Stack:** TypeScript, satori 0.33.5 + opentype.js 1.3.4 (já no repo), Postgres/Supabase (RLS, Realtime), Drizzle, Hono, Next.js 16 + React Query, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-23-h-editor-de-carrossel-design.md` (parte H1 + "Decisões do Gabriel").

## Global Constraints

- Node 22 (`nvm use`), pnpm 10. Worktree `/Users/gabrielbarbosa/projects/gabriel/autoria-worktrees/h-carrossel`, branch `ogabrielbarbosa/h-carrossel`. Commits com pathspec; sem merge, push ou deploy.
- Migration única `supabase/migrations/20261025000300_editor_carrossel.sql`, só soma. Aplicar no banco de teste com `docker exec -i supabase_db_creatorhub psql -U postgres -d postgres -v ON_ERROR_STOP=1 < arquivo`. **Nunca** `supabase db reset`; nunca na nuvem. Enquanto H1 não está na `main`, corrija o próprio arquivo e reaplique localmente com um script de desfazer no scratchpad (`drop … if exists`).
- O `core` importa do render só `@repo/render/hash` e `@repo/render/fit` (puros, sem sharp nem satori).
- Id de slide: `s_` + 8 caracteres `[0-9a-z]` (`/^s_[0-9a-z]{8}$/`).
- Limites (já existem, `RENDER_LIMITS`): 20 slides Instagram, 50 LinkedIn, título ≤ 200, texto ≤ 1200.
- `TemplateOptions` padrão: `show_brand true`, `show_counter true`, `cover_hint "Arrasta →"` (até 20 caracteres; `""` esconde), `number_style 'numero'`.
- Templates do sistema: uuid `00000000-0000-4000-8000-000000000001` (Clássico, base `classico`) e `00000000-0000-4000-8000-000000000002` (Tweet, base `tweet`), `style` = `DEFAULT_STYLE`, `company_id` nulo.
- `FIT_HINTS = { classico: { title: 60, body: 280 }, tweet: { title: 60, body: 400 } }`.
- `card_activity.action`: `slide_set|slide_added|slide_removed|slide_moved|slides_replaced|meta_set|template_applied|render_started`. Retenção 30 dias.
- Publicação `scheduled|publishing|published` → `conflict` com "cancele a publicação para editar os slides".
- Env nova `WEB_PUBLIC_URL` (api e MCP; padrão `http://localhost:3100`); `editor_url = ${WEB_PUBLIC_URL}/carrosseis/<id>`.
- Rotas web: `/carrosseis`, `/carrosseis/[id]`, `/carrosseis/templates`, `/carrosseis/templates/[id]`. Link do assistente: `/conexoes/assistente`.
- Texto da UI em português do Brasil; tools em inglês `snake_case` com descrição em português.
- Apify/Gemini/Storage nunca chamados em teste.

## Review Focus

1. **Card antigo sem `id` nos slides** (criado antes do backfill, ou regravado por código antigo): toda leitura/ação por slide deve funcionar; `normalizeSlides` cria os ids na primeira escrita e o editor nunca quebra com slide sem id (usa o id após recarregar). Teste em Task 5.
2. **Render antigo não pode virar "desatualizado"** depois da migração do `carousel_style` para "Meu visual": `renderHash` com `options` padrão igual ao hash gravado. Teste em Task 3 (hash fixo) e Task 7 (`cardRenderInfo` com template migrado).
3. **Dois escritores ao mesmo tempo** (pessoa no editor + Claude no MCP) em slides diferentes: nenhum patch perdido. Teste em Task 6.
4. **Template apagado** enquanto um card o usa ou um job está na fila: card cai no padrão; job usa a base gravada. Testes em Task 7 e Task 8.
5. **`apply_carousel_template` com nome ambíguo/inexistente ou de outra company**: `not_found` com as opções, nunca aplica template alheio. Teste em Task 9.

---

### Task 1: Prova do satori no navegador (Next 16)

Throwaway: decide entre prévia no navegador (spec) e o fallback `POST /v1/carousel/preview-slide` (SVG). Nada desta task fica no branch além da anotação no plano.

**Files:** temporário `apps/web/src/app/(dev)/ui/render-spike/page.tsx` (apagado no fim).

- [ ] **Step 1:** página `'use client'` que importa `satori` (default de `satori`), busca `/render/fonts/inter-400.ttf` (copiada à mão para `apps/web/public/render/fonts/` na prova), desenha `{type:'div', props:{style:{display:'flex',fontSize:64}, children:'Ação, não é opção 🚀'}}` 1080×1350 e põe o SVG num `<img>`; mostra `ok:<tamanho do svg>` ou `erro:<mensagem>` num `<pre data-testid="out">`.
- [ ] **Step 2:** `WEB_PORT=3199 pnpm --filter web dev` em background; um script Playwright de scratch abre `http://localhost:3199/ui/render-spike` e lê o `<pre>` em até 20 s.
  Expected: `ok:` com SVG > 1000 bytes. Também `pnpm --filter web build` não pode falhar por causa do import (rodar com a página no lugar).
- [ ] **Step 3:** anotar o resultado neste plano (linha "Resultado da prova" abaixo), apagar a página e as fontes copiadas, commitar só o plano. Se falhar: avisar o coordenador e trocar a Task 11 pelo fallback (rota `POST /v1/carousel/preview-slide` na api devolvendo `image/svg+xml`, cache por hash, limite por usuário com `createPreviewLimiter`), resto igual.

Resultado da prova (2026-10-23): **passou**, a prévia fica no navegador. Satori 0.33.5 desenhou o SVG
(11 444 bytes) em 28 ms no Chromium, e `pnpm --filter web build` passou com a página no lugar. Precisa de
quatro ajustes, que vão para a Task 11:

1. O satori importa `harfbuzzjs`, que tem `require("fs")` e carrega o `hb.wasm` pelo diretório do script.
   No `next.config.ts`: `turbopack.resolveAlias` = `{ fs: { browser: './src/lib/render/empty.js' },
   harfbuzzjs: { browser: './src/lib/render/harfbuzz-browser.js' } }`. O shim faz
   `createHarfBuzz({ locateFile: () => '/render/hb.wasm' }).then(hbjs)` a partir de `harfbuzzjs/hb.js` e
   `harfbuzzjs/hbjs.js` (`harfbuzzjs@0.10.0` vira dependência do web).
2. `hb.wasm` copiado para `public/render/` pelo mesmo script das fontes.
3. O `src/proxy.ts` redirecionava `/render/*` para o login (307): soma `render/` às exceções do `matcher`.
4. O renderer do navegador só pode carregar por `import()` dinâmico dentro do efeito: importado no topo,
   o SSR da página tenta carregar o `hb.wasm` no Node e quebra.

---

### Task 2: Fontes e emoji injetáveis, entradas `browser` e `fit`

**Files:**
- Create: `packages/render/src/sources.ts`, `packages/render/src/node-sources.ts`, `packages/render/src/renderer.ts`, `packages/render/src/browser.ts`, `packages/render/src/fit.ts`, `packages/render/src/base64.ts`
- Modify: `packages/render/src/fonts.ts`, `emoji.ts`, `render.ts`, `index.ts`, `templates/common.ts`, `package.json` (exports `./browser`, `./fit`)
- Test: `packages/render/test/renderer.test.ts`

**Interfaces:**
- Produces:
  - `type FontSource = (file: string) => Uint8Array` e `type EmojiSource = (name: string) => string | null` (`name` = codepoints hex com `-`, como o arquivo do Twemoji sem `.svg`; retorna o SVG em texto).
  - `setSources(s: { font: FontSource; emoji: EmojiSource }): void` em `sources.ts` (fontes/emoji globais do módulo; `fonts.ts`/`emoji.ts` leem dali, sem `fs`).
  - `node-sources.ts`: `nodeSources` com `fs` (o que `fonts.ts`/`emoji.ts` fazem hoje); `index.ts` (entrada Node) chama `setSources(nodeSources)` ao carregar.
  - `browser.ts`: `createBrowserRenderer(o: { loadFont(file: string): Promise<ArrayBuffer>; loadEmoji(name: string): Promise<string | null> }): { prepare(input: RenderInput): Promise<void>; renderSlideSvgs: typeof renderSlideSvgs; fitSlides: typeof fitSlides }` — `prepare` baixa as TTF da fonte do template + Inter e os emoji presentes no texto, guarda em `Map`s e registra `setSources` síncronos.
  - `fit.ts` (subpath `@repo/render/fit`): `fitSlides(input: Omit<RenderInput, 'brand'>): SlideWarning[]` — mesmos avisos de corte do `renderSlideSvgs` (sem `unsupported_chars`), sem satori; entrada Node do subpath registra `nodeSources`.
  - `toBase64(bytes: Uint8Array): string` em `base64.ts`; `common.ts` deixa de usar `Buffer`.
- [ ] **Step 1: testes que falham** em `renderer.test.ts`:
  - `paridade navegador × Node`: com `createBrowserRenderer` alimentado por `readFile` das TTF/Twemoji, `renderSlideSvgs(INPUT)` dá **o mesmo** `svgs` que a entrada Node para `INPUT` = 3 slides com acento e emoji (`'Ação, não é opção 🚀'`), template `classico` e `tweet`.
  - `fitSlides igual ao render`: para um slide de texto de 1200 caracteres, `fitSlides` devolve `[{ slide: 1, code: 'body_truncated' }]`, igual ao `warnings` do `renderSlideSvgs` sem os `unsupported_chars`.
  - `browser.ts sem node:`: lê `src/browser.ts`, `renderer.ts`, `fonts.ts`, `emoji.ts`, `layout.ts`, `text.ts`, `templates/*.ts` e afirma que nenhum contém `node:` nem `Buffer`.
- [ ] **Step 2:** `pnpm --filter @repo/render test test/renderer.test.ts` → FAIL (módulos inexistentes).
- [ ] **Step 3:** implementar. `render.ts` continua exportando `renderSlideSvgs` (o miolo vai para `renderer.ts`, que só usa `sources`). `fitSlides` reaproveita a mesma lógica de escada dos templates: extraia de `classicoSlide`/`tweetSlide` uma função `measure*` que devolve `{ warnings }` sem montar elementos, ou chame os templates e descarte o `el` (aceitável: não chama satori). `package.json`: exports `./browser` → `dist/browser.js`, `./fit` → `dist/fit.js`.
- [ ] **Step 4:** `pnpm --filter @repo/render test` → todos PASS (os snapshots do E2 sem mudança); `pnpm --filter @repo/render typecheck` limpo.
- [ ] **Step 5: commit** `feat(render): fontes e emoji injetáveis, entradas browser e fit`.

---

### Task 3: Template resolvido e opções no desenho

**Files:**
- Modify: `packages/render/src/hash.ts`, `renderer.ts`, `templates/classico.ts`, `templates/tweet.ts`, `fit.ts`
- Test: `packages/render/test/render.test.ts`, `packages/render/test/style.test.ts`, `packages/render/test/__snapshots__/`

**Interfaces:**
- Produces (em `hash.ts`, puro):
  - `type TemplateOptions = { show_brand?: boolean; show_counter?: boolean; cover_hint?: string; number_style?: 'numero' | 'nenhum' }`
  - `type ResolvedTemplate = { base: CarouselTemplate; style: CarouselStyle; options: TemplateOptions }`
  - `RenderInput` passa a ser `{ template: ResolvedTemplate; brand; slides: SlideInput[]; cta }`; `SlideInput = { id?: string; title: string; body: string }` (o `id` não desenha nem entra no hash).
  - `parseTemplateOptions(v: unknown): TemplateOptions` (descarta chave desconhecida; valida tipos e `cover_hint` ≤ 20; inválido → lança `Error('options.<chave>')`).
  - `renderHash(input: Omit<RenderInput, 'brand'>): string` — JSON canônico `{ template: base, style, slides:[{title,body}], cta, options? }` com `options` só quando alguma chave difere do padrão.
  - `FIT_HINTS` (valores das Global Constraints), `SYSTEM_TEMPLATE_IDS = { classico: '00000000-0000-4000-8000-000000000001', tweet: '00000000-0000-4000-8000-000000000002' }`.
- [ ] **Step 1: testes que falham:**
  - `renderHash compatível`: `renderHash({ template: { base: 'classico', style: DEFAULT_STYLE, options: {} }, slides: [{ title: 'Capa', body: 'x' }], cta: null })` igual ao valor calculado **antes** da mudança (rode a versão atual primeiro, cole o hex literal no teste); com `options: { show_counter: true }` (padrão) o mesmo hash; com `{ show_counter: false }` hash diferente; `id` no slide não muda o hash.
  - snapshots novos: `classico-sem-cabecalho.svg` (`show_brand:false`), `classico-sem-contador-e-numero.svg` (`show_counter:false, number_style:'nenhum'`), `classico-capa-sem-dica.svg` (`cover_hint:''`), `tweet-sem-cabecalho.svg`; snapshots antigos inalterados com `options: {}`.
  - `parseTemplateOptions({ cover_hint: 'x'.repeat(21) })` lança; `{ foo: 1 }` → `{}`.
- [ ] **Step 2:** `pnpm --filter @repo/render test` → FAIL.
- [ ] **Step 3:** implementar. Sem cabeçalho, a caixa de texto ganha a altura do cabeçalho (72 no Clássico + margem 64; 96 + 40 no Tweet). Atualize os chamadores atuais (`apps/api/src/routes/carousel.ts`, `packages/jobs/src/handlers/render-carousel.ts`, `packages/core/src/actions/carousel.ts`, `apps/web/src/components/pipeline/RenderSection.tsx`, testes) para a forma nova com `options: {}` — sem mudar comportamento.
- [ ] **Step 4:** `pnpm --filter @repo/render test && pnpm typecheck` → PASS.
- [ ] **Step 5: commit** `feat(render): template resolvido com opções; hash compatível`.

---

### Task 4: Migration, Drizzle e RLS

**Files:**
- Create: `supabase/migrations/20261025000300_editor_carrossel.sql`, `packages/db/test/editor-carrossel.test.ts`
- Modify: `packages/db/src/schema/domain.ts` (bloco de H)

**Interfaces:**
- Produces (SQL): tabela `carousel_template` (colunas do spec; `style jsonb` com check `public.carousel_style_valid(style)`; `options jsonb not null default '{}'`; único `(company_id, lower(name))`; único parcial `(company_id) where is_default`); os 2 templates do sistema; cópia de cada `carousel_style` para "Meu visual" `is_default`; `pipeline_card.carousel_template_id` (FK set null, índice, `grant update`) + trigger `pipeline_card_template_check` (`security invoker`: recusa com `check_violation` se o template não é do sistema nem da `company_id` do card); `carousel_render.template_id` (FK set null) e o check do `template` intacto; `card_activity` (spec) com RLS (select `authenticated, app_user`; insert `app_user` com `created_by is null or = current_profile_id()`), índice `(card_id, created_at desc)`, `alter publication supabase_realtime add table public.card_activity`; função `public.backfill_slide_ids()` (id = `'s_' || substr(md5(random()::text), 1, 8)`, hex cabe em `[0-9a-z]`) aplicada a `content->'slides'` dos cards `carousel`/`document`, chamada no fim da migration; `revoke` de `public, anon, authenticated, app_user`.
- Produces (Drizzle): `schema.carouselTemplate`, `schema.cardActivity`, `pipelineCard.carouselTemplateId`, `carouselRender.templateId`.
- [ ] **Step 1: testes que falham** em `editor-carrossel.test.ts` (padrão de `carrossel.test.ts`: `createTestUser`, `asUser`/`withUser`):
  - sistema visível para A e B e `update`/`delete` como `app_user` afetam 0 linhas; insert com `company_id` nulo recusado;
  - A cria template, B não vê; nome repetido (caixa diferente) → `23505`; dois `is_default` na mesma company → `23505`;
  - card de A com `carousel_template_id` de B → erro `23514`; com template do sistema → ok;
  - `card_activity`: A insere como `app_user` e lê; B não lê; `authenticated` não insere;
  - backfill: card inserido antes (via `adminSql`, sem ids) e a função de backfill reaplicada (`select public.backfill_slide_ids()`; a migration define a função e a chama) → todo slide com `id` casando `/^s_[0-9a-z]{8}$/`.
- [ ] **Step 2:** aplicar a migration no banco de teste (comando das Global Constraints); `pnpm --filter @repo/db test test/editor-carrossel.test.ts test/drift.test.ts` → editor FAIL antes do Drizzle/implementação, depois PASS. O `drift` pode acusar tabelas de outros branches no banco compartilhado: só as de H importam.
- [ ] **Step 3:** Drizzle no bloco de H do `domain.ts`.
- [ ] **Step 4:** testes PASS; `pnpm --filter @repo/db typecheck`.
- [ ] **Step 5: commit** `feat(db): carousel_template, card_activity e id de slide (H1)`.

---

### Task 5: Slides com `id` no conteúdo

**Files:**
- Modify: `packages/core/src/actions/pipeline-content.ts`, `packages/core/src/actions/pipeline.ts` (create, createMany, update, adapt), `packages/jobs/src/render/content.ts`
- Create: `packages/core/src/actions/slides.ts`
- Test: `packages/core/test/slides.test.ts`, `packages/core/test/pipeline.test.ts`

**Interfaces:**
- Produces: `newSlideId(): string`; `normalizeSlides<T extends { id?: string }>(slides: T[]): (T & { id: string })[]` (sem id ou repetido → novo); `slidesOf(content: unknown): { slides: { id?: string; title: string; body: string }[]; cta: string | null; caption: string | null }` (move o `slidesOf` de `carousel.ts` para cá); `logActivity(tx: Tx, ctx: RequestContext, a: { cardId: string; slideId?: string | null; action: CardActivityAction; fields?: string[] }): Promise<void>`; `type CardActivityAction` (lista das Global Constraints).
- [ ] **Step 1: testes que falham:**
  - `normalizeSlides([{title:'a',body:''},{id:'s_aaaaaaaa',title:'b',body:''},{id:'s_aaaaaaaa',title:'c',body:''}])` → 3 ids válidos, o 2º mantido, o 3º novo.
  - `createPipelineCard` carrossel com slides sem id grava todos com id; `updatePipelineCard` com `content.slides` mantém os ids enviados e cria os que faltam; card `reel` não ganha nada.
  - `updatePipelineCard` vindo de `origin: 'mcp'` em carrossel grava `card_activity` `slides_replaced` (quando `content.slides` veio) ou `meta_set` com `fields` = chaves mudadas (`cta`, `caption`); origem `web` não grava.
  - `CarouselContent.parse({ slides: [{ id: 'xx', title: '', body: '' }] })` → `invalid_content` no caminho `slides.0.id`.
- [ ] **Step 2:** `pnpm --filter @repo/core test test/slides.test.ts test/pipeline.test.ts` → FAIL.
- [ ] **Step 3:** implementar (normalização dentro do `parseContent` só para `carousel`/`document`).
- [ ] **Step 4:** PASS; `pnpm --filter @repo/jobs test test/render` (o content dos jobs aceita `id`).
- [ ] **Step 5: commit** `feat(core): slides com id e atividade do card`.

---

### Task 6: Ações do editor

**Files:**
- Create: `packages/core/src/actions/carousel-editor.ts`
- Modify: `packages/core/src/index.ts` (exports), `packages/core/package.json` (dependência já existe em `@repo/render`)
- Test: `packages/core/test/carousel-editor.test.ts`

**Interfaces:**
- Consumes: `lockCard`, `slidesOf`, `normalizeSlides`, `logActivity`, `fitSlides` (`@repo/render/fit`), `resolveCardTemplate` (Task 7 — nesta task use o Clássico do sistema; a Task 7 troca).
- Produces:
  - `type EditorSlide = { id: string; position: number; title: string; body: string }`
  - `setCarouselSlide(deps, ctx, a: { cardId: string; slideId?: string; position?: number; title?: string; body?: string }): Promise<{ slide: EditorSlide; total: number; fit: SlideWarning[] }>` — ação `slide_added` (sem id), `slide_set` (campos) e/ou `slide_moved` (position); `fit` só do slide.
  - `removeCarouselSlide(deps, ctx, a: { cardId: string; slideId: string }): Promise<{ total: number }>`
  - `setCarouselMeta(deps, ctx, a: { cardId: string; cta?: string | null; caption?: string | null; order?: string[] }): Promise<{ slides: EditorSlide[] }>`
  - `createCarouselFromCard(deps, ctx, a: { sourceCardId: string; platform?: Platform }): Promise<{ cardId: string }>` — plataforma padrão = a da origem; formato `carousel` (IG) ou `document` (LI); `status 'script'`, `title`/`research` copiados, `parent_card_id`, slides vazios.
  - `cardEditorUrl(webUrl: string, cardId: string): string`
- [ ] **Step 1: testes que falham:**
  - criar no fim e na posição 1 (o resto desloca); patch só de `title` não muda `body`; `position` move; slide inexistente → `not_found`; 21º slide no Instagram → `invalid_content` "slides: no máximo 20"; título de 201 → `invalid_content`;
  - card `reel` → `invalid_format`; `publish_status 'scheduled'` → `conflict` com a mensagem das Global Constraints; card de outra company → `not_found`;
  - **dois escritores**: `Promise.all([setCarouselSlide(A no slide 1), setCarouselSlide(B no slide 2)])` → os dois textos ficam;
  - atividade: `slide_added`/`slide_set` com `fields ['title']`/`slide_moved`/`slide_removed`, `origin_detail` do ctx (`'Claude'`);
  - `fit`: body de 1200 caracteres → `[{ slide: <pos>, code: 'body_truncated' }]`;
  - `setCarouselMeta({ order })` faltando um id → `invalid_args`; com todos → nova ordem e atividade `slide_moved` sem `slide_id`;
  - `createCarouselFromCard` de um reel do Instagram → card `carousel` com `parent_card_id` da origem e `research` copiada; de um texto do LinkedIn → `document`.
- [ ] **Step 2:** `pnpm --filter @repo/core test test/carousel-editor.test.ts` → FAIL.
- [ ] **Step 3:** implementar (tudo em `withUser` + `lockCard`; `updated_at = now()`).
- [ ] **Step 4:** PASS.
- [ ] **Step 5: commit** `feat(core): ações do editor de carrossel por slide`.

---

### Task 7: Templates no core e render com o template do card

**Files:**
- Create: `packages/core/src/actions/carousel-templates.ts`
- Modify: `packages/core/src/actions/carousel.ts` (`renderCarousel`, `cardRenderInfo`; sai `getCarouselStyle`/`updateCarouselStyle` na Task 14), `carousel-editor.ts` (fit com o template do card), `deps.ts` (`enqueueRenderCarousel` ganha `templateId: string`)
- Test: `packages/core/test/carousel-templates.test.ts`, `packages/core/test/carousel.test.ts`

**Interfaces:**
- Produces:
  - `type CarouselTemplateOut = { id: string; name: string; base: CarouselTemplate; style: CarouselStyle; options: TemplateOptions; is_default: boolean; system: boolean }`
  - `listCarouselTemplates(deps, ctx): Promise<CarouselTemplateOut[]>` (sistema primeiro, depois por nome)
  - `createCarouselTemplate(deps, ctx, a: { name: string; base?: CarouselTemplate; style?: CarouselStyle; options?: unknown; fromTemplateId?: string }): Promise<CarouselTemplateOut>`
  - `updateCarouselTemplate(deps, ctx, id: string, patch: Partial<{ name; base; style; options }>): Promise<CarouselTemplateOut>`
  - `deleteCarouselTemplate(deps, ctx, id): Promise<{ cards: number }>` (quantos cards usavam)
  - `setDefaultCarouselTemplate(deps, ctx, id): Promise<void>`
  - `resolveCardTemplate(tx: Tx, companyId: string, templateId: string | null): Promise<CarouselTemplateOut>` (id → padrão da company → Clássico do sistema)
  - `findTemplateRef(tx, companyId, ref: string): Promise<CarouselTemplateOut>` — uuid, nome exato (sem caixa) ou `classico`/`tweet`; senão `ActionError('not_found', …, { options: nomes })`.
  - `applyCarouselTemplate(deps, ctx, a: { cardId: string; template: string }): Promise<{ template: CarouselTemplateOut }>` (atividade `template_applied`)
  - `renderCarousel(deps, ctx, a: { cardId; template?: string; replace? })` → `{ jobId, slideCount, template: CarouselTemplate, templateId: string }`; grava atividade `render_started`.
  - `getCarouselKit(deps, ctx, a: { cardId?: string; webUrl: string }): Promise<{ templates: CarouselTemplateOut[]; default_template_id: string; fit_hints: typeof FIT_HINTS; card?: { id; title; platform; template: CarouselTemplateOut; slides: EditorSlide[]; cta; caption; render: CardRenderInfo | null; editor_url: string } }>`
- [ ] **Step 1: testes que falham:**
  - sistema → `updateCarouselTemplate`/`deleteCarouselTemplate` dão `forbidden`; nome repetido → `conflict`; `style.background: 'neon'` → `invalid_body`; `options.cover_hint` de 21 → `invalid_body`;
  - `createCarouselTemplate({ name:'X', fromTemplateId: SYSTEM tweet })` copia base/style/options;
  - `setDefaultCarouselTemplate` troca o padrão (só um);
  - `resolveCardTemplate(null)` sem padrão → Clássico do sistema; com padrão → ele; template apagado → padrão (Review Focus 4);
  - `findTemplateRef('meu visual')` acha "Meu visual"; nome de template de outra company → `not_found` com `options` só dos visíveis (Review Focus 5);
  - `renderCarousel` sem `template` usa o do card → `enqueueRenderCarousel` recebe `templateId` dele e `template` = base;
  - `cardRenderInfo` com o render feito antes (hash de `{base, style da company}`) e o template "Meu visual" migrado com o mesmo style → `stale: false` (Review Focus 2).
- [ ] **Step 2:** FAIL. **Step 3:** implementar; `setCarouselSlide.fit` passa a usar `resolveCardTemplate`. **Step 4:** `pnpm --filter @repo/core test` (pacote inteiro) PASS.
- [ ] **Step 5: commit** `feat(core): templates de carrossel e render pelo template do card`.

---

### Task 8: Worker do render e limpeza da atividade

**Files:**
- Modify: `packages/jobs/src/handlers/render-carousel.ts` (payload `templateId`; lê `carousel_template`; grava `template_id` e `style` = `{ ...style, options }`), `packages/jobs/src/enqueue.ts`, o handler do `card_media_cleanup` (apaga `card_activity` > 30 dias)
- Test: `packages/jobs/test/` (os arquivos de render e de cleanup que existem; acrescentar casos)

**Interfaces:** `RenderCarouselData` ganha `templateId?: string` (ausente = jobs antigos na fila: usa `carousel_style`/padrão como hoje).

- [ ] **Step 1: testes que falham:** render com template da company `show_counter:false` → `carousel_render.template_id` = ele, `style.options.show_counter === false`, `content_hash` = `renderHash` com essas opções; `templateId` apagado antes do job → desenha com a base do payload e `DEFAULT_STYLE`, job `succeeded`; job antigo sem `templateId` → comportamento de hoje; cleanup apaga atividade de 31 dias e mantém a de 29.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** `pnpm --filter @repo/jobs test` PASS.
- [ ] **Step 5: commit** `feat(jobs): render com o template do card e retenção da atividade`.

---

### Task 9: MCP — quatro tools, `get_pipeline_card` e playbooks

**Files:**
- Create: `packages/core/src/mcp/tools/carousel-editor.ts`
- Modify: `packages/core/src/mcp/index.ts` (bloco de H no `TOOLS`), `packages/core/src/mcp/tools/carousel.ts` (`template` aceita string), `packages/core/src/mcp/tools/pipeline.ts` (`get_pipeline_card`: slides com `id`, `carousel_template`, `editor_url`), `packages/core/src/actions/deps.ts` (`ActionDeps.webUrl?: string`), `apps/mcp/src/env.ts` e `apps/api/src/env.ts` (`WEB_PUBLIC_URL`), `.env.example`, `fly.toml` (`[env] WEB_PUBLIC_URL`), `packages/core/src/mcp/prompts/escrever_carrossel.md`, `escrever_post_linkedin.md`, `_regras.md` (e regerar `markdown.generated.ts` pelo script do pacote)
- Test: `packages/core/test/mcp/carousel-editor.test.ts`, `packages/core/test/mcp/prompts.test.ts`, `apps/mcp/test/protocol.test.ts`

**Interfaces:**
- Tools: `get_carousel_kit` (`readOnlyHint`; `card_id?`), `set_carousel_slide` (`card_id`, `slide_id?`, `position?` int ≥ 1, `title?`, `body?`; sem nenhum de `title/body/position` com `slide_id` → `missing_argument`), `remove_carousel_slide` (`destructiveHint`; `card_id`, `slide_id`), `apply_carousel_template` (`idempotentHint`; `card_id`, `template`).
- Textos fixos: kit com card começa por `Peça para a pessoa abrir ${editor_url} para acompanhar ao vivo.`; `set_carousel_slide` responde `Slide ${pos} de ${total} salvo (id ${id}).` + aviso por código: `body_truncated` → `Aviso: o texto do slide ${pos} não cabe no template ${nome}; encurte e chame de novo com o mesmo slide_id.` (análogos para título e CTA).
- `render_carousel.template`: `z.string()` (id, nome, `classico`/`tweet`).
- [ ] **Step 1: testes que falham:** cada tool pelo `makeCaller` (caminho feliz, erros `not_found`/`invalid_format`/`conflict`, `apply_carousel_template` com nome de outra company → `isError` com `_meta.options`); `get_pipeline_card` traz `editor_url` com `WEB_PUBLIC_URL`; `prompts.test.ts`: `escrever_carrossel` e `escrever_post_linkedin` somam `get_carousel_kit`, `set_carousel_slide`, `remove_carousel_slide`, `apply_carousel_template`; `protocol.test.ts`: os 4 nomes na lista.
- [ ] **Step 2:** FAIL. **Step 3:** implementar; playbooks com os 5 passos do spec e a linha nova do `_regras.md` (texto exato do spec). **Step 4:** `pnpm --filter @repo/core test test/mcp` e `pnpm --filter @repo/mcp test test/protocol.test.ts` PASS.
- [ ] **Step 5: commit** `feat(mcp): tools do editor de carrossel e playbooks slide a slide`.

---

### Task 10: Rotas da api

**Files:**
- Create: `apps/api/src/routes/carousel-editor.ts`
- Modify: `apps/api/src/app.ts` (montar em `/v1`), `apps/api/src/routes/carousel.ts` (`RenderBody.template: z.string().optional()`)
- Test: `apps/api/test/carousel-editor.test.ts`

**Interfaces:** rotas da tabela "API" do spec; corpos zod: slide `{ title?, body?, position? }`, carrossel `{ cta?, caption?, order?, templateId? }`, `carousel-from` `{ platform? }`, templates `{ name, base?, style?, options?, fromTemplateId? }`. Respostas: `201 { slide, total, fit }`, `200 { slide, total, fit }`, `200 { total }`, `200 { slides }`/`{ template }`, `201 { cardId }`, `201/200 { template }`, `200 { cards }`, `204`.
- [ ] **Step 1:** testes (padrão de `apps/api/test/carousel.test.ts`): cada rota, corpo inválido → 400 `invalid_body`, token OAuth → 401.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** `pnpm --filter @repo/api test` PASS.
- [ ] **Step 5: commit** `feat(api): rotas do editor de carrossel e dos templates`.

---

### Task 11: Prévia no navegador (web)

**Files:**
- Create: `apps/web/scripts/copy-render-assets.mjs` (copia `packages/render/fonts/*.ttf` → `public/render/fonts/` e `@twemoji/svg/*.svg` → `public/render/emoji/`), `apps/web/src/lib/render/preview.ts`, `apps/web/src/lib/render/useSlidePreviews.ts`
- Modify: `apps/web/package.json` (`predev`/`prebuild`/`pretest` rodam o script; dep `@repo/render`), `apps/web/.gitignore` (`public/render/`)
- Test: `apps/web/test/render/preview.test.ts`

**Interfaces:**
- `getRenderer(): ReturnType<typeof createBrowserRenderer>` (singleton; `loadFont` = `fetch('/render/fonts/'+file)`, `loadEmoji` = `fetch('/render/emoji/'+name+'.svg')` com 404 → `null`).
- `slideKey(template: ResolvedTemplate, slide: SlideInput, index: number, total: number, cta: string | null): string` (hash do que muda o desenho do slide).
- `useSlidePreviews(a: { template: ResolvedTemplate | undefined; brand: Brand | undefined; slides: SlideInput[]; cta: string | null }): { svgs: (string | null)[]; warnings: SlideWarning[]; ready: boolean }` — redesenha só os slides cujo `slideKey` mudou; debounce de 150 ms; resultado em `data:image/svg+xml;charset=utf-8,` + `encodeURIComponent`.
- `useBrand(platform: PlatformName): Brand | undefined` (conta `own` da rede pelo Supabase; avatar público → PNG via `fetch` + `toBase64`).
- [ ] **Step 1:** teste do `slideKey` (muda com texto/posição/total/template; não muda com `id`) e do hook com `getRenderer` falso (redesenha só o slide alterado).
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** `pnpm --filter web test test/render` PASS.
- [ ] **Step 5: commit** `feat(web): prévia dos slides no navegador`.

---

### Task 12: Lista `/carrosseis` e item na sidebar

**Files:**
- Create: `apps/web/src/app/(app)/carrosseis/page.tsx`, `apps/web/src/components/carousel/CarouselList.tsx`, `apps/web/src/components/carousel/NewCarouselDialog.tsx`, `apps/web/src/components/carousel/CarouselTabs.tsx`, `apps/web/src/lib/queries/carousel-editor.ts`
- Modify: `apps/web/src/components/shell/AppSidebar.tsx` (uma linha no `NAV` depois de Pipeline: `{ href: '/carrosseis', label: 'Carrosséis', icon: GalleryHorizontal, scoped: true }`)
- Test: `apps/web/test/carousel/list.test.tsx`

**Interfaces (queries):** `useCarouselCards(companyId, { platform?, statuses })` → `{ id, title, platform, format, status, slideCount, templateName, render: { created_at, content_hash, slide_paths[0] } | null, lastMcpAt: string | null }[]` (Supabase: `pipeline_card` filtrado por `company_id` e formatos `carousel`/`document`, join `carousel_render`, `carousel_template`, última `card_activity` com `origin = 'mcp'`); `carouselEditorApi` com `createFrom(sourceId, platform?)`, `createBlank(platform, title)` (reusa `POST /v1/pipeline`).
- [ ] **Step 1:** testes: filtros (padrão Roteiro+Pronto), selo "Claude editando agora" com `lastMcpAt` < 60 s, "Novo carrossel" chama `createBlank`, "A partir de um conteúdo" chama `createFrom` e navega para `/carrosseis/<id>?origem=1`; estado vazio.
- [ ] **Step 2:** FAIL. **Step 3:** implementar (ler `apps/web/node_modules/next/dist/docs/01-app` sobre rotas dinâmicas e `PageProps` antes). **Step 4:** `pnpm --filter web test test/carousel` PASS.
- [ ] **Step 5: commit** `feat(web): tela Carrosséis e item na sidebar`.

---

### Task 13: Editor `/carrosseis/[id]` ao vivo

**Files:**
- Create: `apps/web/src/app/(app)/carrosseis/[id]/page.tsx`, `apps/web/src/components/carousel/CarouselEditor.tsx`, `SlideStrip.tsx`, `SlideStage.tsx`, `SlidePanel.tsx`, `CarouselPanel.tsx`, `ActivityDrawer.tsx`, `AskAssistantBox.tsx`, `useCarouselLive.ts`
- Modify: `apps/web/src/components/pipeline/RenderSection.tsx` (recebe `template: ResolvedTemplate` no lugar de `style`; usado na aba Imagens), `apps/web/src/lib/queries/carousel-editor.ts`
- Test: `apps/web/test/carousel/editor.test.tsx`

**Interfaces:**
- `useCarouselLive(companyId, cardId): { card: EditorCard | undefined; activity: ActivityRow[]; touched: Set<string>; claudeActive: boolean }` — Realtime `postgres_changes` em `card_activity` com `filter: card_id=eq.<id>`; em cada evento relê o card e marca `touched` (slide_id) por 2 s; `claudeActive` = atividade `mcp` < 60 s.
- Salvamento por slide: debounce 600 ms → `PATCH /v1/pipeline/:id/slides/:slideId`; campo em foco com rascunho local não é sobrescrito por evento remoto; o feed mostra "Claude também mudou este slide" com "Ver a versão do Claude".
- Textos fixos: "Claude editando agora"; caixa `AskAssistantBox` com a frase do spec e link `/conexoes/assistente` quando não há grant.
- [ ] **Step 1:** testes: digitar no título salva um `PATCH` só do slide após 600 ms; arrastar manda `order`; evento remoto em outro slide redesenha e destaca; evento remoto no slide em foco não apaga o rascunho e mostra o aviso; "+ slide" chama `POST`; remover pede confirmação; aba Imagens mostra o `RenderSection`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar (layout de 3 colunas no desktop, carrossel + abas no celular). **Step 4:** `pnpm --filter web test test/carousel test/pipeline/render-section.test.tsx` PASS.
- [ ] **Step 5: commit** `feat(web): editor de carrossel ao vivo`.

---

### Task 14: Templates no web; sai o Visual do carrossel; painel só leitura

**Files:**
- Create: `apps/web/src/app/(app)/carrosseis/templates/page.tsx`, `apps/web/src/app/(app)/carrosseis/templates/[id]/page.tsx`, `apps/web/src/components/carousel/TemplateList.tsx`, `TemplateEditor.tsx`
- Modify: `apps/web/src/app/(app)/configuracoes/page.tsx` (tira import e `<CarouselStyleForm />`, comentário), `apps/web/src/components/pipeline/CardEditor.tsx` (carrossel/documento: `CarouselFields readOnly` + "Abrir no editor de carrossel"; tira `RenderSection` e o `useCarouselStyle`; mostra miniatura + selo), `CarouselFields.tsx` (prop `readOnly`), `apps/web/src/lib/queries/carousel.ts` (sai style/preview; entra `useCarouselTemplates`)
- Delete: `apps/web/src/components/settings/CarouselStyleForm.tsx`, `apps/web/test/settings/carousel-style.test.tsx`, rotas `PATCH /v1/carousel-style` e `GET /v1/carousel-style/preview` + `apps/api/src/preview-rate.ts` se ficar sem uso + testes delas, `getCarouselStyle`/`updateCarouselStyle` do core
- Test: `apps/web/test/carousel/templates.test.tsx`, `apps/web/test/pipeline/card-editor*.test.tsx` (ajustes)

- [ ] **Step 1:** testes: sistema mostra "Duplicar para editar" e não edita; editar fundo/destaque/fonte/opções chama `PATCH` e a prévia de 3 slides redesenha; "Usar como padrão"; apagar mostra quantos cards usam; Configurações não tem "Visual do carrossel"; painel do card de carrossel não tem input de slide e tem o link para `/carrosseis/<id>`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar e remover. **Step 4:** `pnpm --filter web test && pnpm --filter @repo/api test && pnpm --filter @repo/core test` PASS.
- [ ] **Step 5: commit** `feat(web): templates de carrossel; sai o Visual do carrossel de Configurações`.

---

### Task 15: Seed, tipos, CLAUDE.md, E2E e verificação final

**Files:** `apps/web/e2e/seed.ts` (template "Meu visual" padrão e uma atividade `mcp` no carrossel do seed), `apps/web/src/lib/database.types.ts` (`pnpm --filter web gen:types`), `apps/web/e2e/carrosseis.spec.ts`, `CLAUDE.md` (trocas e seção do spec)

- [ ] **Step 1:** E2E: abrir Carrosséis → abrir o carrossel do seed → escrever no título do slide 1 → recarregar e ver o texto; "Gerar imagens" deixa o job "na fila". Rodar em porta livre: `E2E_API_PORT=8797 NEXT_PUBLIC_API_URL=http://localhost:8797 pnpm --filter web e2e e2e/carrosseis.spec.ts` (se a 3000 estiver ocupada, registrar e pular o E2E).
- [ ] **Step 2:** `pnpm build && pnpm typecheck` limpos; testes dos pacotes tocados: `@repo/render`, `@repo/db` (`editor-carrossel`, `drift`, `carrossel`), `@repo/core`, `@repo/jobs`, `@repo/api`, `@repo/mcp` (`protocol`), `web`.
- [ ] **Step 3: commit** `docs: editor de carrossel no CLAUDE.md; seed e tipos`.

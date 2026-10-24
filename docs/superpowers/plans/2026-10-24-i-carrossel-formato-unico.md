# I — Carrossel de formato único: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trocar os templates do carrossel por um formato único (Tweet) com visual customizável, um editor que desenha os slides em DOM com edição no próprio slide e animação do Claude ao vivo, e tools/playbook de MCP com o método do Noe.

**Architecture:** O `@repo/render` passa a montar uma árvore `El` por slide a partir de um `CarouselDesign` (padrão ← marca ← card). A mesma árvore vira React no editor (com layout medido num Web Worker) e SVG/JPEG/PDF no worker (satori). Estrutura e visual entram por ações do `core`, expostas no `/v1` e no MCP; cada escrita grava `card_activity`, que o editor escuta pelo Realtime e anima.

**Tech Stack:** TypeScript, pnpm + Turborepo, satori + opentype.js + sharp + pdf-lib, Drizzle + Supabase (Postgres, RLS, Storage, Realtime), Hono, MCP SDK, Next.js 16 + React Query, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-24-i-carrossel-formato-unico-design.md` (leia antes de cada task; os números de seção abaixo são dela).

## Global Constraints

- Node 22 (`nvm use`); testes de banco só no Supabase local (`pnpm exec supabase start`, `db reset`), nunca na nuvem.
- Migration nova: `supabase/migrations/20261026000100_carrossel_formato_unico.sql`, **só soma** (nada de drop nesta entrega).
- O `core` acessa o banco como `app_user` via `withUser`; coluna editável nova precisa de `grant update (col) ... to app_user`; policies usam `public.current_profile_id()`/`current_company_ids()`.
- O `core` importa do render só `@repo/render/hash` e `@repo/render/fit`; o web, `hash`, `layout` e `browser` (este por `import()` dinâmico).
- `CarouselDesign` exatamente como a tabela da spec §3 (chaves, faixas e padrões).
- Destaque segue `**trecho**` (já implementado em `parseRuns`).
- Limites: slides por rede `RENDER_LIMITS.slides` (Instagram 20, LinkedIn 50), título ≤ 200, texto ≤ 1200.
- Avisos nunca bloqueiam escrita.
- Textos de UI em português do Brasil, como o resto do app; comentários no estilo do código vizinho (curtos, em português).
- Apify, Gemini, Meta e LinkedIn nunca chamados em teste.
- Commits com pathspec (`git commit -- <arquivos>`), mensagem terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Durante as tasks 1–13 o código antigo de templates continua compilando; ele só sai na Task 14. `pnpm typecheck` tem de passar ao fim de toda task.

## Review Focus

- **Card antigo sem `carousel_design` e company sem `carousel_look`** → visual = `DEFAULT_DESIGN`, editor e render funcionam (Task 5 e Task 6 testam).
- **Foto apagada da biblioteca ainda referenciada por um slide** → editor mostra o slide sem foto; worker desenha sem foto com aviso `photo_missing`; nada lança (Task 6 e Task 8).
- **Pessoa digitando no campo que o Claude acabou de mudar** → o texto dela não é sobrescrito; toast oferece o do Claude (Task 13).
- **Texto colado com quebras e emoji no `EditableField`** → `plaintext-only`, `\r\n` vira `\n`, emoji conta como 1 caractere no contador (Task 11).
- **Visual com contraste ruim ou foto com overlay 0** → aviso `low_contrast` só para texto × fundo sem foto; com foto vale `photo_text` (Task 2).

---

### Task 1: Fontes novas no `@repo/render`

**Files:**
- Create: `packages/render/fonts/{poppins,dm-sans,space-grotesk,playfair-display,merriweather,archivo,ibm-plex-sans}-{400,700}.woff`, `packages/render/fonts/OFL-<família>.txt`
- Modify: `packages/render/src/hash.ts` (`FontKey`, `FONTS`), `packages/render/fonts/README.md`, `apps/web/scripts/copy-render-assets.mjs` (copiar `.woff` também — já copia tudo menos `.md/.txt`; conferir)
- Test: `packages/render/test/fonts.test.ts`

**Interfaces:**
- Produces: `type FontKey = 'inter'|'montserrat'|'lora'|'poppins'|'dm-sans'|'space-grotesk'|'playfair-display'|'merriweather'|'archivo'|'ibm-plex-sans'`; `FONTS: Record<FontKey, { label: string; family: string; file400: string; file700: string }>` (labels: Inter, Montserrat, Lora, Poppins, DM Sans, Space Grotesk, Playfair Display, Merriweather, Archivo, IBM Plex Sans).

- [ ] **Step 1:** Baixar os WOFF de `https://cdn.jsdelivr.net/npm/@fontsource/<pacote>@5/files/<pacote>-latin-{400,700}-normal.woff` (pacotes: `poppins`, `dm-sans`, `space-grotesk`, `playfair-display`, `merriweather`, `archivo`, `ibm-plex-sans`) para `packages/render/fonts/<chave>-{400,700}.woff`, e a licença OFL de cada um (`.../LICENSE`). Conferir com `file` que são `Web Open Font Format`.
- [ ] **Step 2: Teste que falha** — `fonts.test.ts`: para cada `FontKey`, com `setSources(nodeSources)`, `measureText('ação é ótima', key, 64, 400) > 0`, `measureText(..., 700)` > largura do 400 ou diferente, e `hasGlyph(key, 'ã') === true`.
- [ ] **Step 3:** `pnpm --filter @repo/render test test/fonts.test.ts` → FAIL (chaves novas não existem).
- [ ] **Step 4:** Estender `FontKey`/`FONTS` em `hash.ts` (o resto do código que itera `FONTS` continua valendo). Atualizar `fonts/README.md` com a origem.
- [ ] **Step 5:** Rodar o teste → PASS; `pnpm --filter @repo/render test` inteiro → PASS; `pnpm typecheck` → PASS.
- [ ] **Step 6:** Commit `feat(render): sete fontes novas (WOFF do fontsource)`.

### Task 2: `CarouselDesign`, hash e avisos em `@repo/render/hash`

**Files:**
- Create: `packages/render/src/design.ts` (reexportado por `hash.ts`)
- Modify: `packages/render/src/hash.ts`
- Test: `packages/render/test/design.test.ts`

**Interfaces:**
- Produces (todos exportados de `@repo/render/hash`):
  - `type CarouselDesign = { background; text; muted; accent; photo_text: string; overlay: number; title_font; body_font: FontKey; title_size; body_size; line_height: number; align: 'left'|'center'; vertical: 'top'|'center'; show_header; show_verified; show_counter: boolean; cover_hint: string }`
  - `DEFAULT_DESIGN: CarouselDesign` (valores da spec §3)
  - `parseDesign(v: unknown): Partial<CarouselDesign>` — só chaves conhecidas; valor inválido lança `Error('design.<chave>')`; hex aceita `#rgb`/`#rrggbb` e normaliza para `#RRGGBB` maiúsculo; números fora da faixa lançam.
  - `mergeDesign(...layers: (Partial<CarouselDesign> | null | undefined)[]): CarouselDesign` (começa do `DEFAULT_DESIGN`)
  - `diffDesign(base: CarouselDesign, next: CarouselDesign): Partial<CarouselDesign>` (só chaves diferentes)
  - `DESIGN_PRESETS: Record<'branco'|'creme'|'grafite'|'preto', { label: string; background: string; text: string; muted: string }>`
  - `type SlideInput = { id?: string; title: string; body: string; photo_id?: string | null }` (estende o atual)
  - `type DeckInput = { design: CarouselDesign; brand?: Brand; slides: SlideInput[]; cta: string | null; photos?: Record<string, string> }` (`photos`: `photo_id → src`)
  - `deckHash(input: Omit<DeckInput, 'brand'|'photos'>): string` — FNV-1a 64 do `canonical({ design, slides: [{title, body, photo_id}], cta })`
  - `deckStale(a: { contentHash: string; renderDesign: unknown | null; current: Omit<DeckInput,'brand'|'photos'> }): boolean` — `renderDesign == null || deckHash(current) !== contentHash`
  - `type SlideWarningCode` += `'low_contrast'|'cover_over_10_words'|'body_over_15_words'|'over_8_slides'|'photo_missing'`; `type SlideWarning = { slide: number; code: SlideWarningCode; overflow_chars?: number }`
  - `methodWarnings(design: CarouselDesign, slides: SlideInput[]): SlideWarning[]` — `cover_over_10_words` (título do slide 1 > 10 palavras), `body_over_15_words` (slides 2..n-1, `body` > 15 palavras, sem contar marcação `**`), `over_8_slides` (slide 9 em diante, um aviso no slide 9), `low_contrast` (por slide sem `photo_id`: `contrastRatio(text, background) < 4.5`; com foto: `contrastRatio(photo_text,'#000000') < 4.5`)
  - `fitHints(design: CarouselDesign): { title: number; body: number }` — o que cabe no degrau 0 (constante derivada: `round(60 * 64 / title_size)`, `round(400 * 48 / body_size)`)

- [ ] **Step 1: Testes que falham** em `design.test.ts`:
  - `parseDesign({ background: '#fff', title_size: 70, foo: 1 })` → `{ background: '#FFFFFF', title_size: 70 }`
  - `parseDesign({ title_size: 30 })` lança `design.title_size`; `{ overlay: 81 }` lança `design.overlay`; `{ align: 'right' }` lança `design.align`; `{ title_font: 'comic' }` lança; `{ cover_hint: 'x'.repeat(21) }` lança
  - `mergeDesign(null, { accent: '#FF0000' }, { title_size: 80 })` = `{ ...DEFAULT_DESIGN, accent: '#FF0000', title_size: 80 }`
  - `diffDesign(DEFAULT_DESIGN, { ...DEFAULT_DESIGN, overlay: 10 })` = `{ overlay: 10 }`
  - `deckHash` muda ao mudar `design.accent`, `slides[0].photo_id`, `cta`; igual com `slides[0].id` diferente
  - `deckStale({ renderDesign: null, ... })` = `true`
  - `methodWarnings`: 11 palavras no título do slide 1 → `cover_over_10_words` no slide 1; 16 palavras no slide 2 de 3 → `body_over_15_words`; 16 palavras no último → nenhum; 9 slides → `over_8_slides` no 9; `{ text: '#777777', background: '#888888' }` → `low_contrast`; mesmo slide com `photo_id` → nenhum
- [ ] **Step 2:** `pnpm --filter @repo/render test test/design.test.ts` → FAIL.
- [ ] **Step 3:** Implementar em `design.ts`; `hash.ts` reexporta. Não remover nada do código de template ainda.
- [ ] **Step 4:** Teste → PASS; `pnpm typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(render): CarouselDesign, deckHash e avisos do método`.

### Task 3: Layout do formato único (`format.ts`) e satori por design

**Files:**
- Create: `packages/render/src/format.ts`, `packages/render/src/deck.ts`
- Modify: `packages/render/src/layout.ts` (`fitLadder` devolve `overflow` por bloco), `packages/render/src/templates/common.ts` (`avatar` aceita `avatarUrl`), `packages/render/src/renderer.ts` (novas `renderDeckSvgs`/`renderDeckSvgsAt`), `packages/render/src/fit.ts` (exporta `fitDeck`), `packages/render/src/index.ts` (exporta `renderDeckJpegs`/`renderDeckPdf` — olhar `render.ts`/`raster.ts`/`pdf.ts` e espelhar as funções atuais com `DeckInput`)
- Test: `packages/render/test/format.test.ts`, `packages/render/test/deck-render.test.ts`

**Interfaces:**
- Consumes: Task 2 (`CarouselDesign`, `DeckInput`, `SlideWarning`).
- Produces:
  - `layoutSlide(ctx: { design: CarouselDesign; brand: Brand; title: string; body: string; cta: string | null; index: number; total: number; photoSrc?: string }): { el: El; warnings: SlideWarningCode[]; overflow: number }`
  - `layoutDeck(input: DeckInput, o?: { emojiOk?: (g: string) => boolean; only?: number[] }): { els: El[]; warnings: SlideWarning[] }` (em `deck.ts`; `only` = índices a montar, avisos de todos)
  - `fitDeck(input: Omit<DeckInput,'brand'|'photos'>): SlideWarning[]` (corte + `methodWarnings`, sem `unsupported_chars`)
  - `renderDeckSvgs(input: DeckInput)`, `renderDeckSvgsAt(input, indices)` com a mesma forma de retorno das atuais
  - `Brand` ganha `avatarUrl?: string`
  - Nós de texto: `props['data-field']` ∈ `'title'|'body'|'cta'`, raiz com `props['data-slide'] = index`; o container de cada campo também leva `props['data-size']` (px do degrau) e `props['data-width']` (largura da coluna)

Regras do desenho (spec §5): canvas 1080×1350; coluna de 920 (centro horizontal); cabeçalho como o `tweetSlide` de hoje (foto 96, nome 40/700, @ 34, verificado 36, margem 40) quando `show_header`; verificado só com `show_verified && brand.isVerified`; caixa do texto 860 de altura (+136 sem cabeçalho); `vertical: 'top'` alinha a coluna a 120 do topo, `center` centraliza; `align` aplica `textAlign` e alinha as linhas; degrau k ∈ 0..7: `round(size·(1−k/16))`; título até 4 linhas; título com `title_font`, texto com `body_font`; o CTA vira o último parágrafo do texto no último slide (como hoje); dica da capa (`cover_hint`, 26 px, `muted`) embaixo à esquerda só no slide 1; contador `i/n` (26 px, `muted`) embaixo à direita com `show_counter`; com `photoSrc`: `img` 1080×1350 `objectFit: cover` absoluto, camada `rgba(0,0,0,overlay/100)`, cores de texto `photo_text` e muted `photo_text` com alpha 0.75. `overflow` = caracteres que não couberam no último degrau (soma dos blocos) → vai em `overflow_chars` do aviso de corte.

- [ ] **Step 1: Testes que falham** em `format.test.ts` (com `setSources(nodeSources)`; procure nós na árvore com um helper `find(el, pred)`):
  - padrão: raiz `background: '#FFFFFF'`, existe nó com `data-field: 'title'` e `'body'`, contador `'2/5'` no slide índice 1
  - `show_header: false` → nenhum `img` de avatar nem nó com o nome; `show_counter: false` → sem `'2/5'`
  - `cover_hint: 'Desliza'` aparece só no índice 0; `''` some
  - `align: 'center'` → container do título com `textAlign: 'center'`
  - `title_font: 'poppins'` → `fontFamily` do título `'Poppins'`; corpo continua `'Inter'`
  - `photoSrc` → primeiro filho `img` com esse `src`, camada com `rgba(0,0,0,0.45)`, linhas do título com `color: '#FFFFFF'`
  - texto de 1200 caracteres → `warnings` contém `body_truncated` e `overflow > 0`
  - `title_size: 96` produz `data-size` do título maior que com `title_size: 40` para o mesmo texto curto
- [ ] **Step 2:** `deck-render.test.ts`: `renderDeckSvgs` com 3 slides e `design` com `body_font: 'merriweather'` devolve 3 SVGs não vazios; com `photos` de um PNG 1×1 em data URL, o SVG do slide contém `<image`.
- [ ] **Step 3:** Rodar os dois → FAIL.
- [ ] **Step 4:** Implementar (`format.ts` reaproveita `fitLadder`, `textLines`, `avatar`, `verifiedBadge`; `renderer.ts` ganha `fontsFor(design)` com `title_font`, `body_font` e `inter`, sem duplicar família).
- [ ] **Step 5:** Rodar → PASS; `pnpm --filter @repo/render test` → PASS; `pnpm typecheck` → PASS.
- [ ] **Step 6:** Commit `feat(render): layout do formato único com design, foto e data-field`.

### Task 4: Entrada `@repo/render/layout` (navegador, sem satori)

**Files:**
- Create: `packages/render/src/layout-entry.ts`
- Modify: `packages/render/package.json` (`exports["./layout"]` → `dist/layout-entry.{js,d.ts}`), `packages/render/src/browser.ts` (prepara fontes por `design` e expõe `renderDeckSvgsAt`)
- Test: `packages/render/test/layout-entry.test.ts`

**Interfaces:**
- Consumes: Task 3 (`layoutDeck`).
- Produces: `createLayoutEngine(o: { loadFont(file: string): Promise<ArrayBuffer> }): { prepare(design: CarouselDesign): Promise<void>; layout(input: DeckInput, only?: number[]): { els: El[]; warnings: SlideWarning[] } }` e `export type { El }`, reexporta `@repo/render/hash`. `createBrowserRenderer(...).prepareDeck(input: DeckInput)` e `.renderDeckSvgsAt(input, indices)`.
- Restrição: `layout-entry.ts` não pode importar `satori`, `sharp` nem `node:*` (o teste confere pelo grafo de import com um `grep` no `dist` ou lendo o arquivo).

- [ ] **Step 1: Teste que falha**: `createLayoutEngine` com `loadFont` lendo de `packages/render/fonts`; `prepare(DEFAULT_DESIGN)` chama `loadFont` com `inter-400.ttf` e `inter-700.ttf`; `layout({ design, slides:[{title:'Oi',body:'Tudo'}], cta:null })` devolve 1 `El`; chamar `layout` antes do `prepare` com outra fonte lança `fonte não baixada`. Segundo teste: o fonte de `layout-entry.ts` (lido como texto, e recursivamente seus imports locais) não contém `'satori'` nem `'sharp'`.
- [ ] **Step 2:** Rodar → FAIL.
- [ ] **Step 3:** Implementar; build (`pnpm --filter @repo/render build`) gera `dist/layout-entry.js`.
- [ ] **Step 4:** Rodar → PASS; `pnpm typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(render): entrada @repo/render/layout para o navegador`.

### Task 5: Migration e schema Drizzle

**Files:**
- Create: `supabase/migrations/20261026000100_carrossel_formato_unico.sql`
- Modify: `packages/db/src/schema/domain.ts` (tabelas `carouselLook`, `carouselPhoto`; colunas `pipelineCard.carouselDesign`, `carouselRender.design`; tipo `CardActivityAction` com as 3 ações novas), `apps/web/src/lib/database.types.ts` (`pnpm --filter web gen:types`)
- Test: `packages/db/test/carousel-look.test.ts`

**Interfaces:**
- Produces: tabelas e colunas da spec §4; `CardActivityAction` += `'outline_set'|'design_set'|'photo_set'`; bucket `carousel-photos` (privado, 5 MB, `image/jpeg`) com policy de select em `storage.objects` para `(storage.foldername(name))[1]::uuid in (select current_company_ids())` a `authenticated`.

SQL do backfill (o resto da migration segue o padrão de `20261025000300_editor_carrossel.sql`):
```sql
insert into public.carousel_look (company_id, design)
select t.company_id, jsonb_strip_nulls(jsonb_build_object(
  'background', case t.style->>'background' when 'creme' then '#F6F1E7' when 'grafite' then '#1F2328' when 'preto' then '#0B0B0C' else null end,
  'text',  case when t.style->>'background' in ('grafite','preto') then '#F5F5F5' end,
  'muted', case when t.style->>'background' in ('grafite','preto') then '#A8A8A8' end,
  'accent', case t.style->>'accent' when 'verde' then '#16A34A' when 'laranja' then '#F97316' when 'rosa' then '#EC4899'
    when 'roxo' then '#7C3AED' when 'vermelho' then '#DC2626' when 'amarelo' then '#EAB308' when 'turquesa' then '#0D9488' else null end,
  'title_font', nullif(t.style->>'font','inter'), 'body_font', nullif(t.style->>'font','inter'),
  'show_header', t.options->'show_brand', 'show_counter', t.options->'show_counter', 'cover_hint', t.options->'cover_hint'))
from public.carousel_template t where t.company_id is not null and t.is_default
on conflict (company_id) do nothing;
```
(Conferir os nomes reais das colunas `style`/`options`/`is_default` na migration de H antes de escrever.)

- [ ] **Step 1: Teste que falha** `carousel-look.test.ts` (stack local, helpers de `@repo/db/testing`): usuário A grava `carousel_look` da company A como `app_user`; usuário B não lê a linha de A; `authenticated` não consegue `update`; `pipeline_card.carousel_design` atualizável por `app_user`; inserir `card_activity` com `action = 'outline_set'` funciona; `carousel_photo` de A invisível para B.
- [ ] **Step 2:** `pnpm exec supabase db reset` e `pnpm --filter @repo/db test test/carousel-look.test.ts` → FAIL.
- [ ] **Step 3:** Escrever a migration e o schema; `db reset`; `pnpm --filter web gen:types`.
- [ ] **Step 4:** Rodar → PASS; `pnpm --filter @repo/db test` → PASS; `pnpm typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(db): carousel_look, carousel_photo e design do card`.

### Task 6: Core — visual efetivo, `setCarouselDesign` e fotos

**Files:**
- Create: `packages/core/src/actions/carousel-design.ts`, `packages/core/src/actions/carousel-photos.ts`
- Modify: `packages/core/src/index.ts` (exportar), `packages/core/src/actions/deps.ts` (porta de Storage para fotos: reaproveitar a de `card_media` se existir — `ActionDeps.cardMedia` ou similar; conferir)
- Test: `packages/core/test/carousel-design.test.ts`, `packages/core/test/carousel-photos.test.ts`

**Interfaces:**
- Consumes: Task 2 (`parseDesign`, `mergeDesign`, `diffDesign`), Task 5 (schema).
- Produces:
  - `loadDesignTx(tx: Tx, companyId: string, card?: { carouselDesign: unknown }): Promise<{ brand: CarouselDesign; effective: CarouselDesign; override: Partial<CarouselDesign> | null }>` (JSON inválido no banco → ignora a camada)
  - `setCarouselDesign(deps, ctx, a: { cardId?: string; scope: 'card'|'company'; patch?: unknown; reset?: boolean; promote?: boolean }): Promise<{ brand: CarouselDesign; effective: CarouselDesign | null; override: Partial<CarouselDesign> | null; warnings: SlideWarning[] }>`
    - `card` exige `cardId` (`missing_argument`); grava `diffDesign(brand, mergeDesign(brand, override, patch))` ou `null` se vazio/`reset`; trava com `lockSlideCard`; atividade `design_set` com `fields` = chaves do patch
    - `company` grava `carousel_look` (upsert) com `diffDesign(DEFAULT_DESIGN, mergeDesign(brandAtual, patch))`; com `promote` + `cardId`: patch = override do card, depois limpa o card (atividade `design_set`, `fields: ['promote']`)
    - `parseDesign` lança → `ActionError('invalid_args', 'design.<chave>: …')`
    - `warnings` = `low_contrast` do efetivo (via `methodWarnings` só com contraste) quando há `cardId`
  - `createCarouselPhoto(deps, ctx, a: { bytes: number; width: number; height: number }): Promise<{ photoId: string; uploadUrl: string; path: string }>` (bytes ≤ 5 MB senão `invalid_args`)
  - `completeCarouselPhoto(deps, ctx, a: { photoId: string }): Promise<{ id: string }>` (confere que o objeto existe)
  - `deleteCarouselPhoto(deps, ctx, a: { photoId: string }): Promise<void>` (apaga a linha e manda o objeto para a lixeira que `card_media` usa, ou apaga direto se não houver lixeira compatível — decidir lendo `card_media_trash`)
  - `listCarouselPhotosTx(tx, companyId): Promise<{ id: string; width: number; height: number; path: string }[]>`

- [ ] **Step 1: Testes que falham** (`carousel-design.test.ts`, stack local, padrão de `carousel-editor.test.ts`):
  - company sem look e card sem override → `effective` = `DEFAULT_DESIGN`
  - `scope: 'company', patch: { accent: '#FF0000' }` → `carousel_look.design` = `{ accent: '#FF0000' }`
  - `scope: 'card', patch: { accent: '#FF0000' }` com a marca já vermelha → override `null`
  - `scope: 'card', patch: { overlay: 10 }` → override `{ overlay: 10 }`; depois `reset` → `null`
  - `promote` → marca ganha `overlay: 10`, card volta a `null`; atividades `design_set` gravadas
  - `patch: { title_size: 10 }` → `invalid_args` com `design.title_size`
  - card de outra company → `not_found`; card publicado → `conflict`
- [ ] **Step 2:** `carousel-photos.test.ts` com Storage fake na `ActionDeps`: criar devolve URL e linha; `bytes: 6_000_000` → `invalid_args`; foto de outra company no `delete` → `not_found`.
- [ ] **Step 3:** Rodar → FAIL. **Step 4:** Implementar. **Step 5:** Rodar → PASS; `pnpm --filter @repo/core test` → PASS; `pnpm typecheck` → PASS.
- [ ] **Step 6:** Commit `feat(core): visual da marca e do card, biblioteca de fotos`.

### Task 7: Core — outline, slide com foto, reordenar, avisos e kit

**Files:**
- Modify: `packages/core/src/actions/carousel-editor.ts`, `packages/core/src/actions/slides.ts` (`slidesOf` lê `photo_id`; `CardSlide` ganha `photo_id?: string | null`)
- Test: `packages/core/test/carousel-editor.test.ts` (estender), `packages/core/test/carousel-outline.test.ts`

**Interfaces:**
- Consumes: Task 6 (`loadDesignTx`, `listCarouselPhotosTx`), Task 3 (`fitDeck` via `@repo/render/fit`), Task 2 (`fitHints`, `methodWarnings`).
- Produces:
  - `EditorSlide` += `photo_id: string | null`
  - `setCarouselOutline(deps, ctx, a: { cardId: string; slides: { slideId?: string; title: string }[] }): Promise<{ slides: EditorSlide[]; warnings: SlideWarning[] }>` — 1..max da rede (`invalid_content` fora disso); `slideId` desconhecido → `not_found`; ids repetidos → `invalid_args`; atividade `outline_set` (sem `slide_id`)
  - `setCarouselSlide` aceita `photoId?: string | null` (foto de outra company/inexistente → `not_found` `photo_id`) e `afterSlideId?: string` (cria logo depois; exclusivo com `position`); `fit` passa a vir de `fitDeck` com o design efetivo; retorno troca `templateName` por `warnings: SlideWarning[]` (os do slide, incluindo método e contraste) e mantém `fit` (só corte) por compatibilidade com o web atual até a Task 14
  - `reorderCarouselSlides(deps, ctx, a: { cardId: string; order: string[] }): Promise<{ slides: EditorSlide[] }>` (validação do `setCarouselMeta` de hoje; atividade `slide_moved`)
  - `CarouselKitV2 = { brand_design: CarouselDesign; fonts: { key: FontKey; label: string }[]; presets: typeof DESIGN_PRESETS; photos: { id: string; width: number; height: number }[]; rules: string; card?: { id; title; platform; design: CarouselDesign; design_override: Partial<CarouselDesign> | null; fit_hints: { title: number; body: number }; slides: EditorSlide[]; cta; caption; render: CardRenderInfoV2 | null; warnings: SlideWarning[]; editor_url: string } }` retornado por `getCarouselKitV2(deps, ctx, { cardId?, webUrl })`
  - `CardRenderInfoV2 = { created_at: string; slide_count: number; stale: boolean; warnings: SlideWarning[] }` via `cardRenderInfoV2(tx, companyId, card)` usando `deckStale`
  - `NOE_RULES: string` (em `carousel-editor.ts`): 6–8 linhas com formatos, limites (capa ≤ 10 palavras, texto 10–15, 5–7 slides, nunca > 8), estrutura igual em todos, CTA com `**PALAVRA**`, nunca "grátis".

- [ ] **Step 1: Testes que falham** (`carousel-outline.test.ts`):
  - card vazio + outline de 3 títulos → 3 slides com `body: ''`, ids `s_…`, atividade `outline_set`
  - card com slides A,B,C + outline `[{slideId:C,title:'c2'},{title:'novo'}]` → `[C(title c2, body mantido), novo]`, A e B saem
  - 21 títulos no Instagram → `invalid_content`; `slideId` inexistente → `not_found`
  - `setCarouselSlide({ afterSlideId: A, title: 'x' })` entre A e B
  - `setCarouselSlide({ slideId, photoId: <foto de outra company> })` → `not_found`; com foto própria grava `photo_id` e atividade `photo_set`
  - 9 slides → `warnings` do 9º traz `over_8_slides`; capa com 11 palavras → `cover_over_10_words`
  - `reorderCarouselSlides` com ids faltando → `invalid_args`
  - `getCarouselKitV2` com card: `design` efetivo, `photos`, `rules` não vazio, `render: null`
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar (o kit e o render info antigos ficam até a Task 14). **Step 4:** Rodar → PASS; `pnpm --filter @repo/core test` → PASS; `pnpm typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(core): outline, foto do slide, reordenar e kit do formato único`.

### Task 8: Render pelo worker com design e fotos

**Files:**
- Modify: `packages/core/src/actions/carousel.ts` (`renderCarousel` sem `template`: grava `design` efetivo no payload, não toca em `carousel_template_id`), `packages/jobs/src/handlers/render-carousel.ts`, `packages/jobs/src/enqueue.ts` (payload), `packages/jobs/src/render/content.ts` (`SlideContent` com `photo_id`), `packages/core/src/actions/deps.ts` (`JobsPort.enqueueRenderCarousel` com `design`)
- Test: `packages/jobs/test/render-carousel.test.ts` (estender), `packages/core/test/carousel.test.ts` (ajustar)

**Interfaces:**
- Consumes: Task 3 (`renderDeckSvgs` + funções de JPEG/PDF da Task 3), Task 6 (`loadDesignTx` no core).
- Produces: `RenderCarouselData = { jobId; companyId; cardId; design?: CarouselDesign; replace?: boolean; template?: …; templateId?: … }` (os dois últimos só para jobs antigos na fila); `carousel_render.design` gravado; `content_hash = deckHash(...)`; aviso `photo_missing` no slide cuja foto não baixou.
- O worker baixa `carousel-photos/<path>` pela service role (o mesmo cliente de Storage que o `card-media` usa no `JobDeps`) e passa `photos: { [photo_id]: 'data:image/jpeg;base64,…' }`.

- [ ] **Step 1: Testes que falham**: job com `design: { ...DEFAULT_DESIGN, background: '#000000' }` grava `carousel_render.design.background = '#000000'` e `content_hash = deckHash(...)`; slide com `photo_id` cuja foto não existe → render conclui com aviso `photo_missing`; job antigo só com `templateId` → usa o visual efetivo do card (não falha).
- [ ] **Step 2:** Rodar `pnpm --filter @repo/jobs test test/render-carousel.test.ts` → FAIL. **Step 3:** Implementar. **Step 4:** PASS; `pnpm --filter @repo/core test` e `pnpm typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(jobs): render do formato único com design e fotos`.

### Task 9: MCP — tools e playbook do método do Noe

**Files:**
- Modify: `packages/core/src/mcp/tools/carousel-editor.ts`, `packages/core/src/mcp/tools/carousel.ts` (`render_carousel` sem `template`), `packages/core/src/mcp/index.ts` (registro; remover `apply_carousel_template`), `packages/core/src/mcp/prompts/escrever_carrossel.md`, `packages/core/src/mcp/prompts/escrever_post_linkedin.md` (trecho do `document`), `packages/core/src/mcp/resources/carrossel.md`
- Test: `apps/mcp/test/protocol.test.ts` (estender), `packages/core/test/mcp-carousel-tools.test.ts` (se o padrão de testes de tool existir no core; senão só o de protocolo)

**Interfaces:**
- Consumes: Tasks 6–8.
- Produces tools (nomes e argumentos em snake_case):
  - `get_carousel_kit { card_id? }` → `CarouselKitV2`
  - `set_carousel_outline { card_id, slides: [{ slide_id?, title }] }`
  - `set_carousel_slide { card_id, slide_id?, after_slide_id?, position?, title?, body?, photo_id? (string|null) }` → `{ slide, total, warnings }`
  - `remove_carousel_slide { card_id, slide_id }`
  - `reorder_carousel_slides { card_id, order: string[] }`
  - `set_carousel_design { card_id?, scope: 'card'|'company', design?: object, reset?: boolean, promote?: boolean }`
  - `render_carousel { card_id, replace? }`
- Texto das descrições: curto, em português, dizendo que cada chamada aparece ao vivo no editor e que avisos não bloqueiam.
- Playbook: exatamente os passos 0–8 da spec §7 (com o resto do arquivo atual — perfil, brief, evidência, hooks, checklist — reaproveitado onde a spec não muda). Remover menções a template/`fit_hints` por base/`apply_carousel_template`.

- [ ] **Step 1: Testes que falham** em `protocol.test.ts`: `tools/list` contém `set_carousel_outline`, `reorder_carousel_slides`, `set_carousel_design` e não contém `apply_carousel_template`; `tools/call set_carousel_outline` num card do seed devolve `slides` com 2 itens; `set_carousel_design { scope:'card', design:{ title_size: 10 } }` volta `isError` com código `invalid_args`; `get_carousel_kit` traz `rules`.
- [ ] **Step 2:** Rodar `pnpm --filter @repo/mcp test test/protocol.test.ts` → FAIL. **Step 3:** Implementar; `pnpm --filter @repo/core gen:md`. **Step 4:** PASS; `pnpm --filter @repo/core test`, `pnpm --filter @repo/mcp test`, `pnpm typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(mcp): tools do formato único e playbook com o método do Noe`.

### Task 10: API `/v1`

**Files:**
- Modify: `apps/api/src/routes/carousel-editor.ts`, `apps/api/src/routes/carousel.ts` (render sem `template`)
- Test: `apps/api/test/carousel-editor.test.ts`

**Interfaces:**
- Consumes: Tasks 6–8.
- Produces (spec §6): `PATCH /v1/pipeline/:id/slides/:slideId { title?, body?, photoId? }` → `{ slide, total, warnings }`; `PATCH /v1/pipeline/:id/carousel { cta?, caption? }`; `PATCH /v1/pipeline/:id/carousel-design { patch?, reset?, promote? }` → retorno de `setCarouselDesign`; `PUT /v1/carousel-look { design }`; `POST /v1/carousel-photos { bytes, width, height }` → 201 `{ photoId, uploadUrl }`; `POST /v1/carousel-photos/:id/complete`; `DELETE /v1/carousel-photos/:id` → 204. Nesta task as rotas antigas de estrutura e template **continuam** (o web antigo ainda as usa); saem na Task 14.

- [ ] **Step 1: Testes que falham**: cada rota nova com corpo válido (status e forma) e um corpo inválido (`invalid_body`); `carousel-design` com `title_size: 10` → 400 `invalid_args`.
- [ ] **Step 2:** Rodar `pnpm --filter @repo/api test test/carousel-editor.test.ts` → FAIL. **Step 3:** Implementar. **Step 4:** PASS; `pnpm typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(api): rotas do visual e das fotos do carrossel`.

### Task 11: Web — dados, layout no Worker e `SlideView` editável

**Files:**
- Create: `apps/web/src/lib/queries/carousel-deck.ts` (leituras e escritas do editor novo), `apps/web/src/lib/render/layout.worker.ts`, `apps/web/src/lib/render/useDeckLayout.ts`, `apps/web/src/components/carousel/deck/elToReact.tsx`, `apps/web/src/components/carousel/deck/SlideView.tsx`, `apps/web/src/components/carousel/deck/EditableField.tsx`, `apps/web/src/components/carousel/deck/fonts.css.ts` (gera os `@font-face` de `FONTS` apontando para `/render/fonts/<arquivo>`)
- Test: `apps/web/test/carousel/deck-view.test.tsx`, `apps/web/test/carousel/deck-queries.test.ts`

**Interfaces:**
- Consumes: Task 4 (`createLayoutEngine`), Task 10 (rotas), Task 5 (tipos gerados).
- Produces:
  - `type DeckCard = { id; title; platform: PlatformName; format: 'carousel'|'document'; status: CardStatus; publishStatus: string; slides: { id: string; title: string; body: string; photo_id: string | null }[]; cta: string | null; caption: string | null; override: Partial<CarouselDesign> | null }`
  - `type DeckApi = { loadCard(companyId, cardId): Promise<DeckCard>; loadBrandDesign(companyId): Promise<Partial<CarouselDesign> | null>; loadBrand(companyId): Promise<Brand>; loadPhotos(companyId): Promise<{ id; url; width; height }[]>; loadActivity; subscribeActivity (os de hoje); saveSlide(cardId, slideId, patch: { title?; body?; photoId? }): Promise<{ warnings: SlideWarning[] }>; saveMeta(cardId, { cta?, caption? }); saveCardDesign(cardId, { patch?, reset?, promote? }); saveBrandDesign(design); uploadPhoto(file: Blob, w, h): Promise<{ id }>; deletePhoto(id) }` e `deckApi: DeckApi` (padrão de `carousel-editor.ts`: injetável)
  - `useDeckLayout(input: DeckInput | null, only?: number[]): { els: El[] | null; warnings: SlideWarning[]; ready: boolean }` — manda para o Worker (`postMessage`), ignora respostas velhas (id de pedido), cai para a engine na thread principal se `Worker` não existir (testes)
  - `elToReact(el: El, o: { editing?: { slide: number; field: 'title'|'body'|'cta' }; renderField?: (field, node: El) => ReactNode }): ReactNode` — `type` → tag, `props.style` → `style` (números em px como o React já faz), `data-*` mantidos, `src` mantido
  - `<SlideView el={El} scale={number} editing? onFieldClick?(field) renderEditor?(field, node) />` — caixa 1080×1350 com `transform: scale(scale)`, `transformOrigin: top left`, wrapper do tamanho escalado
  - `<EditableField value field size width font weight lineHeight color align maxChars onChange(text) onExit() />` — `contentEditable="plaintext-only"`, normaliza `\r\n`→`\n`, Esc chama `onExit`, mostra a etiqueta "Título · 31/200" / "Texto · 87/1200" (contagem por grafema)

- [ ] **Step 1: Testes que falham** (`deck-view.test.tsx`, jsdom):
  - `elToReact` de um `El` com `data-field="title"` gera um elemento com esse atributo e o `style` certo
  - `SlideView` com `editing={{slide:0, field:'title'}}` e `renderEditor` mostra o editor no lugar do nó do título
  - `EditableField` com valor "Oi 👋" mostra "Título · 4/200"; colar "a\r\nb" dispara `onChange('a\nb')`; Esc chama `onExit`
  - `useDeckLayout` sem Worker devolve `els` com 2 itens para 2 slides
- [ ] **Step 2:** `deck-queries.test.ts`: `deckApi.saveCardDesign` chama `PATCH /v1/pipeline/:id/carousel-design` com o corpo dado (mock de `apiFetch`); `loadCard` lê `carousel_design` e filtra por `company_id`.
- [ ] **Step 3:** Rodar `pnpm --filter web test test/carousel/deck-view.test.tsx test/carousel/deck-queries.test.ts` → FAIL. **Step 4:** Implementar (ler `apps/web/node_modules/next/dist/docs/` sobre Web Workers/`new URL(..., import.meta.url)` antes). **Step 5:** PASS; `pnpm typecheck` → PASS.
- [ ] **Step 6:** Commit `feat(web): SlideView em DOM com layout no Worker e edição no slide`.

### Task 12: Web — editor novo (Palco, Faixa, Visual, Legenda, celular)

**Files:**
- Create: `apps/web/src/components/carousel/deck/DeckEditor.tsx`, `TopBar.tsx`, `Stage.tsx`, `SlideRail.tsx`, `CutNotice.tsx`, `VisualPanel.tsx`, `PhotoPicker.tsx`, `CaptionDrawer.tsx`, `EmptyDeck.tsx`, `SeeExport.tsx` (satori lazy via `@repo/render/browser`)
- Modify: `apps/web/src/app/(app)/carrosseis/[id]/page.tsx` (renderiza `DeckEditor`), `apps/web/src/components/carousel/CarouselList.tsx` (sem coluna de template; estado do render por `deckStale`)
- Test: `apps/web/test/carousel/deck-editor.test.tsx`

**Interfaces:**
- Consumes: Task 11.
- Produces: `<DeckEditor cardId api?={DeckApi} renderApi? />`; comportamento da spec §8. Valores fixos: salvar texto 600 ms + blur + `pagehide` (copiar o mecanismo do `CarouselEditor` atual, com token em ref); visual 400 ms; breakpoint 768 px; textos da UI copiados dos frames do Pencil ("Slide 3 de 8", "N slides · peça ao Claude para adicionar ou reordenar", "Texto cortado: encurte ~N caracteres", "A fonte já está no mínimo. O que passa da linha não sai na imagem.", "Usar como padrão da marca", "Voltar ao visual da marca", "Este carrossel tem visual próprio", "Toque no texto para editar · deslize para trocar").
- `VisualPanel` monta o patch só com as chaves tocadas; presets aplicam `background/text/muted`; foto: escolher da biblioteca, enviar (comprimir no canvas para JPEG ≤ 1080×1350, qualidade 0.85), "Usar em todos" (salva `photoId` em cada slide), "Tirar foto".

- [ ] **Step 1: Testes que falham** (`deck-editor.test.tsx`, `DeckApi` fake, timers falsos):
  - carrega 3 slides, mostra "Slide 1 de 3"; → avança para "Slide 2 de 3"
  - clicar no título, digitar, esperar 600 ms → `saveSlide(card, s2, { title })` uma vez
  - Visual → preset Grafite → 400 ms → `saveCardDesign(card, { patch: { background: '#1F2328', text: '#F5F5F5', muted: '#A8A8A8' } })`
  - "Usar como padrão da marca" → `saveCardDesign(card, { promote: true })`
  - aviso `body_truncated` com `overflow_chars: 30` → "Texto cortado: encurte ~30 caracteres"
  - card sem slides → texto do `EmptyDeck` e botão copiar
  - publicação agendada → clicar no texto não abre edição
  - nenhum botão "Adicionar", "Duplicar", "Remover" na tela
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar. **Step 4:** PASS; `pnpm --filter web test` → PASS; `pnpm typecheck` → PASS.
- [ ] **Step 5:** Verificação visual: `pnpm --filter web dev` (stack local, `pnpm seed:dev`), abrir `/carrosseis/<id>` a 1440 e a 390 de largura e comparar com os frames do Pencil (screenshot pelo Chrome). Anotar diferenças e corrigir.
- [ ] **Step 6:** Commit `feat(web): editor de carrossel do formato único`.

### Task 13: Web — Claude ao vivo

**Files:**
- Modify: `apps/web/src/components/carousel/useCarouselLive.ts`, `apps/web/src/components/carousel/ActivityDrawer.tsx`, `DeckEditor.tsx`, `Stage.tsx`, `SlideRail.tsx`
- Create: `apps/web/src/components/carousel/deck/useTypewriter.ts`, `apps/web/src/lib/carousel-activity.ts` (frases)
- Test: `apps/web/test/carousel/live.test.tsx`

**Interfaces:**
- Consumes: Task 12.
- Produces:
  - `diffFields(prev: DeckCard, next: DeckCard): { slideId: string; field: 'title'|'body'|'cta'; from: string; to: string }[]`
  - `useTypewriter(): { shown(slideId, field, actual: string): string; start(changes): void; active: { slideId; field } | null }` — prefixo comum, 40 car/s, teto 1,5 s por campo, apagar instantâneo, um campo por vez na ordem recebida
  - `activitySentence(row: ActivityRow, slideNumber: (id) => number | null, me: string): string` — exemplos fixos da spec §9 ("Claude mudou o título do slide 6", "Claude criou o plano com 8 slides", "Você mudou o visual", "Claude adicionou o slide 7", "Claude tirou um slide", "Claude reordenou os slides", "Claude mudou a foto do slide 2")
  - Seguir o Claude: o Palco pula para o slide da atividade remota; clicar/digitar desliga; volta a seguir quando chega atividade remota depois de 10 s sem interação
  - Esqueleto: slide com `body === ''` e atividade `outline_set` remota nos últimos 10 min → linhas cinza + "Claude criando o slide N"
  - Selo "novo" por 5 s; presença "Claude escrevendo agora" < 60 s, senão "Claude editou há N min"
  - Conflito: campo em edição local recebe mudança remota → mantém o local, toast "O Claude mudou este texto" com ações "Ver" e "Usar o do Claude"

- [ ] **Step 1: Testes que falham** (`live.test.tsx`, timers falsos, `subscribeActivity` fake que dispara uma linha `mcp` depois de trocar o card do fake):
  - `diffFields` acha só os campos mudados
  - após a linha remota o Palco mostra o slide dela e o texto cresce: em 0 ms = prefixo comum, em 1500 ms = texto completo; aparece "Claude escrevendo…"
  - editando o mesmo campo → o texto local fica e o toast aparece; "Usar o do Claude" troca
  - `activitySentence` para `slide_set` com `fields:['title']` no slide 6 → "Claude mudou o título do slide 6"
  - slide com body vazio depois de `outline_set` remoto → "Claude criando o slide 2"
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar. **Step 4:** PASS; `pnpm --filter web test`, `pnpm typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(web): Claude ao vivo no editor (digitação, seguir, esqueleto, conflito)`.

### Task 14: Tirar os templates e trocar os nomes V2

**Files:**
- Delete: `packages/render/src/templates/{classico,tweet}.ts`, `packages/render/src/layout-slides.ts` (se não sobrar uso), `packages/core/src/actions/carousel-templates.ts`, `apps/web/src/app/(app)/carrosseis/templates/**`, `apps/web/src/components/carousel/{CarouselEditor,SlidePanel,SlideStage,CarouselPanel,CarouselTabs,TemplateEditor,TemplateList,AskAssistantBox,SlideStrip}.tsx`, `apps/web/src/lib/render/{preview,useSlidePreviews}.ts`, `apps/web/src/lib/queries/carousel-editor.ts` (o que ainda for usado vai para `carousel-deck.ts`), testes deles (`packages/core/test/carousel-templates.test.ts`, `apps/web/test/carousel/templates.test.tsx`, `editor.test.tsx`, `apps/web/test/render/preview.test.ts`)
- Modify: `packages/render/src/hash.ts` (sai `CarouselTemplate`, `TEMPLATES`, `Background`, `Accent`, `CarouselStyle`, `DEFAULT_STYLE`, `TemplateOptions`, `ResolvedTemplate`, `RenderInput`, `SYSTEM_TEMPLATE_IDS`, `FIT_HINTS`, `renderHash`, `renderStale`, `BACKGROUNDS`, `ACCENTS`), `packages/render/src/style.ts`, `browser.ts`, `index.ts`; `packages/core/src/actions/carousel-editor.ts` (`getCarouselKitV2` → `getCarouselKit`, `CarouselKitV2` → `CarouselKit`, `cardRenderInfoV2` → `cardRenderInfo`; sai `setCarouselMeta.order`; `fit` sai do retorno de `setCarouselSlide`), `packages/core/src/index.ts`, `apps/api/src/routes/carousel-editor.ts` (saem `POST /pipeline/:id/slides`, `DELETE …/slides/:slideId`, `order`/`templateId` do `PATCH …/carousel`, `/carousel-templates*`), `packages/jobs/src/handlers/render-carousel.ts` (sai o caminho de `carousel_style`/template; job antigo → design efetivo), `apps/web/src/components/pipeline/{CarouselFields,RenderSection,CardEditor}.tsx` (sem template; stale por `deckStale`), `apps/web/src/app/(dev)/ui/showcase.tsx`, `apps/web/scripts/copy-render-assets.mjs` (se o `hb.wasm` ainda for usado pelo "Ver como vai sair", mantém), `apps/web/e2e/seed.ts` (sem `carousel_template`; grava um `carousel_look` e um card de carrossel com 3 slides), `CLAUDE.md` (seções "Carrossel desenhado" e "Editor de carrossel" reescritas para o formato único, tools novas, nova pendência de produção da `20261026000100`)
- Test: `pnpm test` inteiro.

- [ ] **Step 1:** `grep -rn "carousel_template\|carouselTemplate\|SYSTEM_TEMPLATE_IDS\|apply_carousel_template\|classico\|TemplateOptions\|renderHash\|renderStale\|FIT_HINTS" packages apps --include='*.ts' --include='*.tsx' --include='*.md'` (fora de `node_modules`, migrations e `database.types.ts`) e listar cada uso.
- [ ] **Step 2:** Remover/renomear até o grep do Step 1 só achar migrations, `database.types.ts` e o schema Drizzle de `carouselTemplate` (a tabela fica).
- [ ] **Step 3:** `pnpm typecheck` → PASS; `pnpm test` (stack local de pé) → PASS; `pnpm build` → PASS.
- [ ] **Step 4:** Commit `refactor: formato único substitui os templates do carrossel`.

### Task 15: E2E e teste do bundle

**Files:**
- Modify: `apps/web/e2e/carrossel.spec.ts`, `apps/web/e2e/fixture.ts` (helper para inserir `card_activity` + alterar o card como `postgres`)
- Test: o próprio e2e; `pnpm --filter @repo/mcp test:bundle`

- [ ] **Step 1:** Reescrever `carrossel.spec.ts`: abrir o carrossel do seed; clicar no título do slide 1, digitar " agora", esperar "Salvo" e conferir no banco; abrir Visual, escolher Grafite e a fonte Poppins, conferir `pipeline_card.carousel_design`; alterar o body do slide 2 pelo helper e inserir `card_activity` (`origin 'mcp'`, `action 'slide_set'`, `fields {body}`) → ver "Claude escrevendo…" e o texto novo; viewport 390×844 → pontos de navegação visíveis.
- [ ] **Step 2:** `pnpm build && pnpm --filter web e2e e2e/carrossel.spec.ts` → PASS.
- [ ] **Step 3:** `pnpm --filter @repo/mcp test:bundle` → PASS (WOFF novos no pacote).
- [ ] **Step 4:** Commit `test(e2e): editor do formato único e Claude ao vivo`.

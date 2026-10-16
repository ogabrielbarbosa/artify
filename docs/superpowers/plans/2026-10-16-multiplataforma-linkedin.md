# Multiplataforma e LinkedIn Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pôr o LinkedIn no mesmo nível do Instagram (sua conta, rivais, posts analisados, pipeline e MCP) sobre uma base em que rede nova seja um adaptador.

**Architecture:** As tabelas continuam únicas e ganham `platform_data jsonb` e a pessoa (`creator`) que agrupa uma conta por rede. Em `packages/integrations`, um `PlatformSource` por rede, escolhido por um registro (`deps.platforms[platform]`). A análise escolhe o caminho pela mídia (`post_media_kind`: vídeo/slides/texto). Web, api e MCP recebem um filtro `platform`.

**Tech Stack:** Postgres/Supabase (migrations SQL + Drizzle espelho), TypeScript, Zod, pg-boss, Apify (`harvestapi/*`), Gemini, Hono, Next.js 16, Vitest, Playwright.

**Spec:** [`docs/superpowers/specs/2026-10-16-multiplataforma-linkedin-design.md`](../specs/2026-10-16-multiplataforma-linkedin-design.md)

## Global Constraints

- Branch novo `multiplataforma` cortado do `perfil-da-conta` já concluído, direto na raiz do repo (sem worktree).
- Node 22 (`nvm use`), pnpm 10. Testes só no Supabase local (`pnpm exec supabase start`), nunca na nuvem.
- Migrations em `supabase/migrations/` (fonte da verdade); Drizzle em `packages/db/src/schema/domain.ts` só descreve; `packages/db/test/drift.test.ts` tem de continuar verde.
- Toda tabela de domínio: RLS por `current_company_ids()`; select `to authenticated, app_user`, escrita `to app_user`, `public.current_profile_id()` (nunca `auth.uid()`); coluna editável precisa de `grant update (col) ... to app_user`; view nova `security_invoker = true`.
- Tudo que é criado grava `origin`, `origin_detail`, `created_by` do `RequestContext`.
- Ações em `packages/core/src/actions` (recebem `ActionDeps`); `apps/api` e `apps/mcp` só autenticam e delegam. Só `packages/jobs` escreve com conexão privilegiada.
- Apify e Gemini nunca são chamados em teste: fakes + fixtures em `packages/integrations/fixtures/`.
- Actors do LinkedIn: perfil `harvestapi/linkedin-profile-scraper` (`profileScraperMode: "Profile details no email ($4 per 1k)"`); posts `harvestapi/linkedin-profile-posts` (`includeReposts: false`, `includeQuotePosts: false`).
- Formatos: Instagram post `reel | carousel | image`, card `reel | carousel`; LinkedIn post e card `text | image | document | video`.
- Score do LinkedIn: `likes + 2 * comments + 3 * shares`, ÷ mediana da mesma métrica nos 20 posts anteriores da conta.
- Gancho de texto: primeiras linhas antes do "ver mais", até 210 caracteres ou 3 quebras de linha, o que vier primeiro.
- Documento: no máximo 20 páginas viram slides.
- Códigos de erro novos: `own_exists`, `invalid_format`, `unsupported_platform`.
- Textos de UI e mensagens em português; nomes de tool em inglês `snake_case`.
- O tipo `Platform` no `core` e no web vem do enum do banco (`(typeof schema.platform.enumValues)[number]`, exportado de `@repo/db` como `Platform`); o `core` não importa `@repo/integrations`. O `Platform` de `integrations/src/platform.ts` tem os mesmos valores.

## Review Focus

1. **Variações de URL do LinkedIn** (`pt.linkedin.com`, `/in/Nome-Sobrenome-1a2b/?utm=…`, `/posts/fulano_slug-activity-7123…-AbCd`, `/feed/update/urn:li:activity:7123…/`): devem dar o mesmo handle/id. Teste na Task 7.
2. **Migração de dados de uma company com conta própria, rivais e referências**: cada own/rival ganha um creator; referências ficam com `creator_id` nulo; o trigger não recusa nada. Teste na Task 1.
3. **Mediana zero** (conta do LinkedIn com os 20 posts anteriores sem engajamento): score nulo, sem divisão por zero. Teste na Task 2.
4. **Repost que o actor devolve mesmo com o filtro** (`repostId` ou `repostedBy` presentes): descartado na normalização. Teste na Task 8.
5. **Adaptar card para a mesma rede, ou apagar um irmão**: adaptar para a mesma rede é `invalid_format`; apagar um card não mexe nos irmãos. Teste na Task 6.

---

## Fatia 1 — Base multiplataforma (o Instagram continua igual)

### Task 1: Banco — enums, `creator`, contas por rede, `platform_data`, card por rede

**Files:**
- Create: `supabase/migrations/20261017000001_multiplataforma_enums.sql` (só `alter type ... add value`: um valor de enum novo não pode ser usado na mesma transação em que foi criado)
- Create: `supabase/migrations/20261017000002_multiplataforma.sql`
- Modify: `packages/db/src/schema/domain.ts` (enums, `creator`, colunas novas, índices)
- Test: `packages/db/test/multiplataforma.test.ts`

**Interfaces:**
- Produces (SQL):
  - enums: `platform += 'linkedin'`; `post_format += 'text','document','video'`; `card_format += 'text','image','document','video'`; novo `creator_kind ('own','rival')`.
  - tabela `creator(id, company_id, kind creator_kind, display_name text not null, notes text, origin, origin_detail, created_by, created_at, updated_at)`; unique parcial `creator_one_own_per_company (company_id) where kind = 'own'`; grants: `update (display_name, notes)`.
  - `account.creator_id uuid references creator on delete cascade`; check `account_creator_required` (`(kind = 'reference') = (creator_id is null)`); trigger `account_kind_matches_creator` (before insert/update de `kind`/`creator_id`); sai `account_one_own_per_company`; entram `account_one_own_per_platform (company_id, platform) where kind = 'own'` e `account_one_per_creator_platform (creator_id, platform)`; `grant update (creator_id, kind) to app_user`.
  - `platform_data jsonb not null default '{}'` em `account`, `account_snapshot`, `post`.
  - `pipeline_card.platform public.platform not null` (backfill `instagram`), `pipeline_card.sibling_group_id uuid` (índice), check `pipeline_card_format_by_platform`; `grant update (platform, sibling_group_id)`.
  - `public.post_media_kind(p_platform platform, p_format post_format) returns text immutable` → `'video' | 'slides' | 'text'`.
- Produces (Drizzle): `creatorKind`, `creator`, `account.creatorId`, `account.platformData`, `accountSnapshot.platformData`, `post.platformData`, `pipelineCard.platform`, `pipelineCard.siblingGroupId`.

- [ ] **Step 1: Write the failing tests** em `multiplataforma.test.ts` (padrão de `perfil.test.ts`/`domain-rls.test.ts`):
  - `migra cada own/rival para um creator e deixa referência sem creator`: o backfill vive na função `public._backfill_creators()` (chamada pela migration antes de criar a check e o trigger, idempotente: só contas `kind <> 'reference' and creator_id is null`). O teste, numa transação que termina em `rollback` (DDL é transacional), faz `alter table account drop constraint account_creator_required` e `alter table account disable trigger account_kind_matches_creator`, insere own + 2 rivais + 1 referência sem creator, chama `select public._backfill_creators()` e confere: `count(creator) = 3`, `creator.id = account.id`, `creator.display_name = coalesce(account.display_name, account.handle)`, referência com `creator_id is null`. Revogue `execute` da função de `public`/`authenticated`/`app_user`.
  - `uma conta própria por rede`: own instagram + own linkedin na mesma company passam; segunda own instagram → erro `23505` (`account_one_own_per_platform`).
  - `uma conta por pessoa por rede`: duas contas instagram no mesmo creator → `23505`.
  - `kind da conta segue o creator`: conta `rival` num creator `own` → erro do trigger (`P0001`, mensagem contém `account_kind_matches_creator`).
  - `um creator próprio por company`: segundo creator `own` → `23505`.
  - `RLS do creator`: usuário da company A não lê nem grava creator da company B (`withUser`); `authenticated` não grava.
  - `card do LinkedIn aceita só text/image/document/video`: `linkedin`+`reel` → `23514`; `instagram`+`text` → `23514`; `linkedin`+`document` passa.
  - `post_media_kind`: `('instagram','reel')→'video'`, `('linkedin','video')→'video'`, `('instagram','carousel')→'slides'`, `('linkedin','document')→'slides'`, `('linkedin','image')→'slides'`, `('linkedin','text')→'text'`.

- [ ] **Step 2: Run** `pnpm --filter @repo/db test test/multiplataforma.test.ts` → FAIL (tabela/coluna inexistente).

- [ ] **Step 3: Write the two migrations.** Ordem na migration 2: tabela `creator` + RLS → colunas novas (nulas) → `_backfill_creators()` e a chamada → check, trigger e uniques. O backfill cria o creator com `id = account.id` (determinístico, dispensa join), `kind = account.kind::text::creator_kind`, `display_name = coalesce(display_name, handle)` e a origem da conta, e depois `update account set creator_id = id`. Exporte `Platform` de `@repo/db`.

- [ ] **Step 4: Mirror in Drizzle**; `pnpm exec supabase db reset` e `pnpm --filter @repo/db test` → PASS (inclusive `drift.test.ts`).

- [ ] **Step 5: Regenerate web types** `pnpm --filter web gen:types`; `pnpm typecheck` → PASS (nada consome as colunas ainda).

- [ ] **Step 6: Commit** `feat(db): creator, contas por rede, platform_data e card por rede`.

### Task 2: Banco — score por rede e `p_platform` nas funções do frontend

**Files:**
- Create: `supabase/migrations/20261017000003_score_por_rede.sql`
- Modify: `packages/db/src/schema/domain.ts` (se a view estiver espelhada)
- Test: `packages/db/test/post-score.test.ts`, `packages/db/test/frontend.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `post_with_score` com as colunas atuais + `score_metric text` (`'views'` | `'engagement'`); métrica = `views` no instagram, `coalesce(likes,0) + 2*coalesce(comments,0) + 3*coalesce(shares,0)` no linkedin; mediana zero ou nula → score nulo.
  - `dashboard_summary`, `followers_series`, `posting_heatmap`, `rivals_summary`, `search_posts` com `p_platform public.platform default null` como último parâmetro (nulo = todas). `followers_series` devolve também `platform`. `admin_companies` soma seguidores das contas own de todas as redes. Drop + create mantendo `security`, `search_path` e grants atuais.

- [ ] **Step 1: Write failing tests:**
  - `post-score.test.ts` › `score do LinkedIn usa engajamento`: 21 posts linkedin, os 20 primeiros com `likes=10, comments=0, shares=0` e o 21º com `likes=10, comments=5, shares=0` → score do 21º = `20/10 = 2`, `score_metric = 'engagement'`.
  - › `mediana zero dá score nulo`: 20 posts com engajamento 0 e o 21º com 5 → `score is null`.
  - › `instagram continua por views` (o teste atual continua passando, com `score_metric = 'views'`).
  - `frontend.test.ts` › `dashboard_summary filtra por rede`: company com own instagram (1.000 seguidores) e own linkedin (300) → sem `p_platform` soma 1.300 no total de seguidores; com `'linkedin'` → 300.
  - › `followers_series devolve uma série por rede` (duas linhas distintas de `platform`).

- [ ] **Step 2: Run** `pnpm --filter @repo/db test test/post-score.test.ts test/frontend.test.ts` → FAIL.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** `pnpm exec supabase db reset && pnpm --filter @repo/db test` → PASS; `pnpm --filter web gen:types`.
- [ ] **Step 5: Commit** `feat(db): score por rede e filtro de plataforma nas funções do frontend`.

### Task 3: Integrations — `PlatformSource` neutro e Instagram dentro dele

**Files:**
- Create: `packages/integrations/src/platform.ts`
- Modify: `packages/integrations/src/apify/instagram.ts`, `packages/integrations/src/index.ts`
- Test: `packages/integrations/test/instagram.test.ts`, `packages/integrations/test/platform.test.ts`

**Interfaces:**
- Produces (`platform.ts`):

```ts
export type Platform = 'instagram' | 'linkedin'
export type PostFormat = 'reel' | 'carousel' | 'image' | 'text' | 'document' | 'video'

export type Profile = {
  handle: string; externalId: string; displayName: string | null
  avatarUrl: string | null; avatarSourceId: string | null
  bio: string | null; externalUrl: string | null
  isVerified: boolean; isBusiness: boolean; category: string | null
  followers: number | null; following: number | null; postCount: number | null
  isPrivate: boolean
  platformData: Record<string, unknown>
}

export type Post = {
  externalId: string; ownerHandle: string; format: PostFormat; url: string
  thumbnailUrl: string | null; caption: string | null; postedAt: Date
  durationSeconds: number | null; isPinned: boolean
  views: number | null; likes: number | null; comments: number | null; shares: number | null
  platformData: Record<string, unknown>
  media: { videoUrl: string | null; slideUrls: string[] } // transitório
}

export interface PlatformSource {
  platform: Platform
  /** null = inexistente ou privado */
  fetchProfile(handle: string): Promise<Profile | null>
  fetchPosts(handle: string, opts: { limit: number; newerThan?: Date }): Promise<Post[]>
  /** null = apagado, privado ou inválido */
  fetchPost(url: string): Promise<Post | null>
}

export type Platforms = Record<Platform, PlatformSource>
```

  - `IgProfile`/`IgPost`/`InstagramSource` viram aliases (`= Profile`, `= Post`, `= PlatformSource`) para não quebrar o resto até a Task 4; somem na Task 4.
  - `normalizeIgPost`/`normalizeIgProfile` passam a preencher `platformData: {}`; `createInstagramSource` devolve `platform: 'instagram'`.
  - Diferença deliberada da spec §5.1: `parseHandle`/`parsePostUrl` **não** entram na interface; a normalização é pura e fica no core (Task 7), que não importa integrations.

- [ ] **Step 1: Write failing test** `instagram.test.ts` › `normaliza com platformData vazio e platform instagram` (`createInstagramSource(...).platform === 'instagram'`, `normalizeIgPost(fixture).platformData` igual a `{}`).
- [ ] **Step 2: Run** `pnpm --filter @repo/integrations test` → FAIL.
- [ ] **Step 3: Implement** `platform.ts`, ajuste do instagram e exports.
- [ ] **Step 4: Run** `pnpm --filter @repo/integrations test && pnpm typecheck` → PASS.
- [ ] **Step 5: Commit** `refactor(integrations): PlatformSource neutro com Instagram dentro`.

### Task 4: Jobs — registro de plataformas, `platform`/`platform_data` gravados

**Files:**
- Modify: `packages/jobs/src/deps.ts` (`instagram` → `platforms: Platforms`; `AnalyzePostData.media: Post['media']`), `handlers/profile.ts`, `handlers/ingest-account.ts`, `handlers/analyze-url.ts`, `handlers/reanalyze-post.ts`, `store/posts.ts`, `enqueue.ts` (`enqueueAnalyzeUrl` recebe `platform`), `apps/api/src/server.ts` e `apps/mcp/src/server.ts` (onde montam deps), `packages/core/src/actions/deps.ts` (`JobsPort.enqueueAnalyzeUrl` ganha `platform: Platform`), `packages/core/src/actions/accounts.ts` (`analyzePostUrl` passa `'instagram'` até a Task 7)
- Create: `packages/integrations/src/platforms.ts` com `createPlatforms(env: { apifyToken: string }, opts?: { runActor?: RunActor }): Platforms` (LinkedIn entra na Task 8; até lá a chave `linkedin` lança `Error('linkedin ainda não suportado')`)
- Modify: `packages/jobs/test/fakes.ts` (`fakePlatforms({ instagram?, linkedin? })`, default em `fakeDeps`)
- Test: `packages/jobs/test/ingest.test.ts`, `analyze-url.test.ts`, `profile.test.ts`

**Interfaces:**
- Consumes: `Platforms`, `Profile`, `Post` (Task 3); colunas da Task 1.
- Produces:
  - `JobDeps.platforms: Platforms`.
  - `upsertPosts(sql, { companyId, accountId, platform: Platform, jobId, posts: Post[], capturedAt })` grava `platform` e `platform_data` (no conflito, `platform_data = excluded.platform_data`).
  - `insertAccountSnapshot(sql, companyId, accountId, p: Profile, avatarPath, capturedAt)` grava `platform_data`; `refreshProfile` copia `profile.platformData` para `account.platform_data`.
  - `AnalyzeUrlData.platform: Platform`; `analyzeUrl` cria a referência com essa rede.
  - handlers leem `account.platform` e usam `deps.platforms[account.platform]`.

- [ ] **Step 1: Write failing tests:**
  - `ingest.test.ts` › `usa o adaptador da rede da conta`: conta `linkedin` com `fakePlatforms({ linkedin: fakeSource({ posts: [post texto] }) })` → `post.platform = 'linkedin'`, `fakeLinkedIn.calls.fetchPosts[0].handle` = handle da conta, `fakeInstagram.calls.fetchPosts` vazio.
  - › `grava platform_data do post e do perfil`: `platformData: { reactions: { LIKE: 3 } }` aparece em `post.platform_data`; `platformData: { experience: [...] }` aparece em `account.platform_data` e no último `account_snapshot.platform_data`.
  - `analyze-url.test.ts` › `referência criada na rede do job` (`platform: 'linkedin'` → `account.platform = 'linkedin'`, `kind = 'reference'`, `creator_id is null`).
- [ ] **Step 2: Run** `pnpm --filter @repo/jobs test` → FAIL.
- [ ] **Step 3: Implement**; remova os aliases `Ig*` da Task 3 e troque os imports.
- [ ] **Step 4: Run** `pnpm --filter @repo/jobs test && pnpm --filter @repo/core test && pnpm typecheck` → PASS.
- [ ] **Step 5: Commit** `refactor(jobs): coleta pelo registro de plataformas`.

### Task 5: Core + api — pessoas (`creator`) e contas por rede

**Files:**
- Create: `packages/core/src/actions/creators.ts`
- Modify: `packages/core/src/actions/accounts.ts` (`addAccount`), `packages/core/src/actions/deps.ts` (códigos `own_exists`, `unsupported_platform`), `packages/core/src/index.ts`, `apps/api/src/routes/accounts.ts`, create `apps/api/src/routes/creators.ts`, `apps/api/src/app.ts`, `apps/api/src/http.ts` (`own_exists` → 409, `unsupported_platform`/`invalid_format` → 400)
- Test: `packages/core/test/creators.test.ts`, `packages/core/test/actions.test.ts`, `apps/api/test/creators.test.ts`

**Interfaces:**
- Consumes: Task 1; `detectProfile` vem na Task 7 (até lá, `addAccount` aceita só Instagram via `normalizeHandle` e `platform: 'instagram'`).
- Produces:

```ts
export type CreatorRow = typeof schema.creator.$inferSelect
export function createCreator(deps: ActionDeps, ctx: RequestContext,
  a: { displayName: string; kind: 'own' | 'rival'; notes?: string | null }): Promise<CreatorRow>
export function updateCreator(deps: ActionDeps, ctx: RequestContext, creatorId: string,
  a: { displayName?: string; notes?: string | null }): Promise<CreatorRow>
/** Remove a pessoa e, em cascata, as contas e os posts dela. */
export function removeCreator(deps: ActionDeps, ctx: RequestContext, creatorId: string): Promise<{ deletedAccounts: number }>
/** Move uma conta own/rival para outra pessoa do mesmo kind; mesma rede já ligada → `account_exists`. */
export function linkAccountToCreator(deps: ActionDeps, ctx: RequestContext, a: { accountId: string; creatorId: string }): Promise<AccountRow>

// addAccount passa a ser:
export function addAccount(deps: ActionDeps, ctx: RequestContext,
  a: { input: string; kind: 'own' | 'rival'; creatorId?: string; displayName?: string })
  : Promise<{ account: AccountRow; creator: CreatorRow; jobId: string }>
```

  - `addAccount` sem `creatorId`: kind `own` → usa o creator own da company (cria se não houver, `displayName` = nome da company); kind `rival` → cria creator com `displayName ?? handle`. Com `creatorId`: o creator tem de ser da company e do mesmo kind.
  - Segunda own na mesma rede → `own_exists` (detail: `já existe uma conta própria no <Instagram|LinkedIn>; remova-a antes`); mesmo handle já own/rival → `account_exists` (como hoje); promoção de referência continua e passa a ligar o creator.
  - Rotas (sem GET: o web lê pelo Supabase): `POST /v1/creators`, `PATCH /v1/creators/:id`, `DELETE /v1/creators/:id`, `POST /v1/accounts/:id/creator { creatorId }`; `POST /v1/accounts` aceita `{ input, kind, creatorId?, displayName? }` (mantenha `handle` como sinônimo de `input` para o web atual até a Task 11).

- [ ] **Step 1: Write failing tests** (`creators.test.ts`, `actions.test.ts`):
  - `addAccount own cria o creator own uma vez` (duas contas own em redes diferentes → mesmo `creator_id`; até a Task 7 simule a segunda inserindo uma conta linkedin direto no banco).
  - `addAccount own repetida na rede → own_exists`.
  - `addAccount rival com creatorId liga à pessoa existente`; `creatorId` de outra company → `not_found`; `creatorId` de kind diferente → `invalid_body`.
  - `removeCreator apaga contas e posts` (`deletedAccounts = 2`).
  - `linkAccountToCreator` move a conta; destino já com conta na mesma rede → `account_exists`.
  - api: `POST /v1/creators` 201; `DELETE` de outra company 404; `own_exists` → 409.
- [ ] **Step 2: Run** `pnpm --filter @repo/core test && pnpm --filter @repo/api test` → FAIL.
- [ ] **Step 3: Implement** (tudo via `withUser`; origem por `originOf(ctx)`).
- [ ] **Step 4: Run** de novo → PASS; `pnpm typecheck`.
- [ ] **Step 5: Commit** `feat(core,api): pessoas com uma conta por rede`.

### Task 6: Core + api — card por rede, formatos novos e irmãos

**Files:**
- Modify: `packages/core/src/actions/pipeline-content.ts`, `packages/core/src/actions/pipeline.ts`, `packages/core/src/index.ts`, `apps/api/src/routes/pipeline.ts`
- Test: `packages/core/test/pipeline.test.ts`, `apps/api/test/pipeline.test.ts`

**Interfaces:**
- Consumes: Task 1 (`pipeline_card.platform`, `sibling_group_id`).
- Produces:

```ts
export type CardFormat = 'reel' | 'carousel' | 'text' | 'image' | 'document' | 'video'
export const CARD_FORMATS: Record<Platform, readonly CardFormat[]> = {
  instagram: ['reel', 'carousel'],
  linkedin: ['text', 'image', 'document', 'video'],
}
export const TextContent   // { hook, body, cta: nullable, hashtags: string[] } .strict(), defaults null/[]
export const ImageContent  // TextContent + { image_brief: nullable }
export const DocumentContent // CarouselContent + { caption: nullable }
// video reaproveita ReelContent; parseContent(format, content) cobre os seis
export function assertFormat(platform: Platform, format: CardFormat): void // senão ActionError('invalid_format', 'no LinkedIn os formatos são text, image, document, video')

// NewPipelineCard ganha `platform: Platform` (obrigatório)
export function adaptPipelineCard(deps: ActionDeps, ctx: RequestContext,
  a: { cardId: string; platform: Platform; format: CardFormat }): Promise<PipelineCardRow>
```

  - `adaptPipelineCard`: rede igual à do original → `invalid_format`; cria em `idea` com o `title` do original e `content` vazio do formato; se o original não tem `sibling_group_id`, grava um novo uuid nele e no irmão (mesma transação, `lockCard`).
  - `updatePipelineCard` não muda `platform`; mudar `format` valida com `assertFormat`.
  - `listPipelineCards` (se existir no core) e a rota aceitam `platform` como filtro.
  - Rotas: `POST /v1/pipeline` exige `platform`; `POST /v1/pipeline/:id/adapt { platform, format }` → 201.

- [ ] **Step 1: Write failing tests:**
  - `cria card do LinkedIn em text com defaults` (`content = { hook: null, body: null, cta: null, hashtags: [] }`).
  - `linkedin + reel → invalid_format`; `instagram + text → invalid_format`.
  - `adapta para outra rede e liga os irmãos` (original instagram/reel → irmão linkedin/text; ambos com o mesmo `sibling_group_id` não nulo; irmão em `idea`).
  - `adaptar para a mesma rede → invalid_format`.
  - `apagar um irmão mantém o outro com o grupo`.
  - `update de format inválido para a rede → invalid_format`.
- [ ] **Step 2: Run** `pnpm --filter @repo/core test test/pipeline.test.ts` → FAIL.
- [ ] **Step 3: Implement.** Ajuste os chamadores atuais (tools do MCP e web) para passar `platform: 'instagram'` onde criam card, até as Tasks 13 e 14.
- [ ] **Step 4: Run** `pnpm --filter @repo/core test && pnpm --filter @repo/api test && pnpm typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(core,api): card por rede, formatos do LinkedIn e cards irmãos`.

## Fatia 2 — LinkedIn na coleta e na análise

### Task 7: Core — normalização por rede

**Files:**
- Modify: `packages/core/src/normalize.ts`, `packages/core/src/actions/accounts.ts` (`addAccount`, `analyzePostUrl`), `packages/core/src/mcp/refs.ts`
- Test: `packages/core/test/normalize.test.ts`, `packages/core/test/actions.test.ts`

**Interfaces:**
- Produces:

```ts
/** `@fulano`, `fulano`, URL do Instagram ou `linkedin.com/in/<id>` → rede + handle; null se nada casar. */
export function detectProfile(input: string): { platform: Platform; handle: string } | null
/** URL de post do Instagram ou do LinkedIn → rede + URL canônica + id; null se nada casar. */
export function detectPost(input: string): { platform: Platform; url: string; externalId: string } | null
```

  - LinkedIn perfil: host `(?:[a-z]{2,3}\.|www\.)?linkedin\.com`, caminho `/in/<id>`; handle = `<id>` decodificado e em minúsculas; `/company/...` → `null` (`unsupported_platform` na ação).
  - LinkedIn post: `/posts/<slug>-activity-<digits>-<x>` ou `/feed/update/urn:li:activity:<digits>` → `externalId = <digits>`, `url = https://www.linkedin.com/feed/update/urn:li:activity:<digits>/`.
  - A check do banco para `handle` (minúsculo, sem `@`) aceita o id do LinkedIn (letras, dígitos, `-`); se a regex atual de `HANDLE` recusar `-`, a regra do LinkedIn usa `^[a-z0-9-]{3,100}$`.
  - `normalizeHandle`/`normalizePostUrl` continuam (Instagram) para quem já usa.
  - `addAccount` usa `detectProfile`; input de rede desconhecida → `unsupported_platform`; `analyzePostUrl` usa `detectPost` e passa `platform` ao `enqueueAnalyzeUrl`.
  - `resolveAccountRef(tx, ctx, ref)` aceita URL de perfil do LinkedIn (resolve por `platform`+`handle`); `@x` continua Instagram.

- [ ] **Step 1: Write failing tests** (`normalize.test.ts`):
  - `detectProfile('https://pt.linkedin.com/in/Gabriel-Barbosa-1a2b/?utm_source=x')` → `{ platform: 'linkedin', handle: 'gabriel-barbosa-1a2b' }`.
  - `detectProfile('@ogabarbosa')` e `'https://instagram.com/ogabarbosa/'` → `{ platform: 'instagram', handle: 'ogabarbosa' }`.
  - `detectProfile('https://www.linkedin.com/company/acme/')` → `null`.
  - `detectPost('https://www.linkedin.com/posts/fulano_slug-activity-7251234567890123456-AbCd?utm=1')` e `detectPost('https://www.linkedin.com/feed/update/urn:li:activity:7251234567890123456/')` → mesmo `{ platform: 'linkedin', externalId: '7251234567890123456', url: 'https://www.linkedin.com/feed/update/urn:li:activity:7251234567890123456/' }`.
  - `detectPost('https://www.instagram.com/reel/ABC123/?igsh=x')` → `{ platform: 'instagram', externalId: 'ABC123', url: 'https://www.instagram.com/p/ABC123/' }`.
  - `actions.test.ts` › `addAccount com URL do LinkedIn cria conta linkedin`; `addAccount com /company/ → unsupported_platform`.
- [ ] **Step 2: Run** `pnpm --filter @repo/core test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(core): detecta Instagram ou LinkedIn em perfis e posts`.

### Task 8: Integrations — adaptador do LinkedIn

**Files:**
- Create: `packages/integrations/src/apify/linkedin.ts`
- Create fixtures: `packages/integrations/fixtures/li-profile.json`, `li-profile-notfound.json`, `li-posts.json` (um post de cada: texto, imagem, documento, vídeo, e um repost que precisa ser descartado), `li-post-single.json`, `li-document-manifest.json`
- Modify: `packages/integrations/src/platforms.ts` (liga `linkedin`), `src/index.ts`, `scripts/record-fixtures.ts` (`LI_HANDLE=...` grava perfil e posts reais), `fixtures/README.md`
- Test: `packages/integrations/test/linkedin.test.ts`

**Interfaces:**
- Consumes: `PlatformSource`, `Profile`, `Post` (Task 3); `RunActor`.
- Produces:

```ts
export function normalizeLiProfile(raw: unknown): Profile | null
/** null para repost/quote (`repostId`, `repostedBy` ou `repost` presentes). */
export function normalizeLiPost(raw: unknown, pages?: string[]): Post | null
export function createLinkedInSource(token: string, opts?: { runActor?: RunActor; fetch?: typeof fetch }): PlatformSource
```

  - Perfil (spec §4.3): `displayName = firstName + ' ' + lastName`; `bio = about`; `category = headline`; `isVerified = verified`; `externalUrl = companyWebsites[0]?.url ?? null`; `followers = followerCount`; `following = null`; `postCount = null`; `avatarUrl = profilePicture?.url ?? photo`; `avatarSourceId` = último segmento do caminho da URL sem extensão (ou null); `externalId = id`; `handle = publicIdentifier` minúsculo; `isBusiness = false`; `isPrivate = false`; `platformData = { experience, education, topSkills, skills: skills.map(s => s.name), featured, connectionsCount, location: location?.linkedinText, creator, influencer }` com `experience[i] = { position, companyName, duration, startDate: startDate?.text, endDate: endDate?.text, description }`.
  - Post: `externalId` = dígitos de `shareUrn`/`entityId`/`id` (`urn:li:activity:<d>`); `url` canônica de `detectPost`; `ownerHandle = author.publicIdentifier`; `caption = content`; `postedAt = new Date(postedAt.timestamp)`; `likes = engagement.likes` (total de reações), `comments`, `shares`; `views = null`; formato: `document` se `document` → `image` se `postImages.length` → `video` se houver URL de vídeo → senão `text`; `thumbnailUrl` = primeira imagem / capa do documento; `platformData = { reactions: Object.fromEntries(engagement.reactions.map(r => [r.type, r.count])), article, document_title, page_count }`.
  - Mídia: `image` → `slideUrls = postImages.map(i => i.url)`; `document` → `fetch(manifestUrl)` e as URLs de cada página (até 20) em `slideUrls`; `video` → `videoUrl`; sem URL de vídeo baixável, formato `video` com `videoUrl: null` e `platformData.video_unavailable = true` (a Task 9 manda para o caminho de texto).
  - `fetchProfile(handle)`: `run(token, 'harvestapi/linkedin-profile-scraper', { profileScraperMode: 'Profile details no email ($4 per 1k)', queries: [`https://www.linkedin.com/in/${handle}`] })`; item vazio/erro → null.
  - `fetchPosts(handle, { limit, newerThan })`: `run(token, 'harvestapi/linkedin-profile-posts', { targetUrls: [perfil], maxPosts: limit, includeReposts: false, includeQuotePosts: false, ...(newerThan ? { postedLimitDate: newerThan.toISOString() } : {}) })`, normaliza e descarta nulos.
  - `fetchPost(url)`: mesmo actor com `targetUrls: [url], maxPosts: 1`.

- [ ] **Step 1: Write fixtures** sintéticas com os nomes de campo do output schema dos actors (o mapa de campos está acima) e **failing tests**:
  - `normaliza o perfil` (todas as chaves acima; `followers` = `followerCount` da fixture; `platformData.experience[0].companyName`).
  - `formato de cada post` (texto→`text`, imagem→`image` com `slideUrls` = URLs da fixture, documento→`document`, vídeo→`video`).
  - `descarta repost` (`li-posts.json` tem 5 itens, `fetchPosts` devolve 4).
  - `documento vira até 20 páginas` (manifest com 25 páginas → `slideUrls.length = 20`; `fetch` injetado).
  - `vídeo sem URL marca video_unavailable`.
  - `fetchPosts envia includeReposts=false e postedLimitDate` (inspeciona a chamada do `runActor` fake).
- [ ] **Step 2: Run** `pnpm --filter @repo/integrations test test/linkedin.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter @repo/integrations test` → PASS.
- [ ] **Step 5: Commit** `feat(integrations): adaptador do LinkedIn (perfil e posts)`.

### Task 9: Jobs — análise pela mídia e caminho de texto

**Files:**
- Create: `packages/jobs/src/analysis/prompts/text.md`
- Modify: `packages/jobs/src/analysis/schemas.ts` (`TextAnalysis`), `analysis/analyze.ts` (`analyzeText`, `{{platform}}` nos três prompts), `prompts/reel.md`, `prompts/slides.md`, `handlers/analyze-post.ts`, `packages/jobs/test/fakes.ts` (fixtures do LinkedIn)
- Test: `packages/jobs/test/analyze.test.ts`, `packages/jobs/test/ingest.test.ts`

**Interfaces:**
- Consumes: `post_media_kind` (Task 1), `Platforms` (Task 4), fixtures (Task 8).
- Produces:

```ts
export const TextAnalysis = z.object({
  text_hook: text(), hook_framework: text(), hook_structure: text(),
  topic: text(), topic_summary: text(), content_structure: text(), cta: text(),
})
export function analyzeText(deps: JobDeps, a: { platform: Platform; caption: string; imageUrls: string[] }): Promise<TextAnalysis>
export function analyzeReel(deps, a: { platform: Platform; caption: string | null; videoUrl: string }): Promise<ReelAnalysis>
export function analyzeSlides(deps, a: { platform: Platform; caption: string | null; slideUrls: string[] }): Promise<SlidesAnalysis>
```

  - `analyzePost` lê `platform` e `post_media_kind(platform, format)` do post. `video` sem `videoUrl` e `slides` sem `slideUrls`: se houver `caption`, cai no caminho de texto; senão `no_media` (como hoje).
  - Caminho texto: `text_hook` vem do modelo, mas o prompt instrui o corte da regra global (210 caracteres ou 3 quebras); `embeddingText(topic_summary, text_hook)`.
  - `text.md` explica o gancho antes do "ver mais", estrutura de post de LinkedIn, CTA; `{{platform}}` é substituído por uma linha de contexto (`instagram`: "post do Instagram"; `linkedin`: "post do LinkedIn: o gancho é o que aparece antes do 'ver mais'").

- [ ] **Step 1: Write failing tests** (`analyze.test.ts`, com `fakeAI` que registra `system`/`text`):
  - `post de texto do LinkedIn usa o prompt de texto` (`post_analysis.text_hook` = valor do fake, `spoken_hook` nulo, `system` contém "antes do 'ver mais'").
  - `documento do LinkedIn vai pelos slides`.
  - `vídeo sem URL com legenda cai no texto`.
  - `reel do Instagram continua pelo vídeo` (o teste atual, agora com `platform`).
  - `ingest.test.ts` › `coleta de ponta a ponta de conta LinkedIn` (fixtures da Task 8 → 4 posts, 4 `analyze_post` enfileirados).
- [ ] **Step 2: Run** `pnpm --filter @repo/jobs test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter @repo/jobs test && pnpm typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(jobs): análise pelo tipo de mídia com caminho de texto`.

## Fatia 3 — App web

Antes de cada task do web: ler o guia do Next 16 em `apps/web/node_modules/next/dist/docs/` para o que for usar (searchParams, `proxy.ts`).

### Task 10: Web — seletor global de rede e dashboard por rede

**Files:**
- Create: `apps/web/src/lib/platform.ts`, `apps/web/src/components/shell/PlatformSelect.tsx`, `apps/web/src/components/ui/platform-icon.tsx` (Instagram e LinkedIn; reaproveita `instagram-icon.tsx`)
- Modify: `components/shell/AppShell.tsx` (seletor no topo), `lib/queries/dashboard.ts` (`p_platform`), `app/(app)/page.tsx`, `components/dashboard/FollowersChart.tsx` (uma linha por rede), `MetricsRow.tsx` (engajamento no LinkedIn), `lib/labels.ts`
- Test: `apps/web/test/shell/platform-select.test.tsx`, `apps/web/test/dashboard/*.test.tsx`, `apps/web/e2e/platform.spec.ts`

**Interfaces:**
- Produces:

```ts
export type PlatformFilter = Platform | null // null = Todas
export const PLATFORM_PARAM = 'rede'
export function readPlatform(params: URLSearchParams | Record<string, string | string[] | undefined>): PlatformFilter
export function withPlatform(href: string, p: PlatformFilter): string
export const PLATFORM_LABEL: Record<Platform, string> // { instagram: 'Instagram', linkedin: 'LinkedIn' }
/** Redes com ao menos uma conta own ou rival na company. */
export function usePlatforms(): { data: Platform[] | undefined }
```

  - `PlatformSelect` (Segmented): "Todas" + as redes de `usePlatforms`; uma rede só → não renderiza. Troca escreve `?rede=` mantendo os outros parâmetros; links do `AppSidebar` usam `withPlatform`.
  - Dashboard em Todas: um `MetricCard` de audiência por rede + total; com rede: as métricas dela, rótulo "Engajamento" no LinkedIn (vem de `score_metric`).

- [ ] **Step 1: Write failing tests:** `readPlatform({ rede: 'linkedin' }) === 'linkedin'`, valor desconhecido → `null`; `PlatformSelect` com `['instagram']` não renderiza; com duas redes mostra "Todas · Instagram · LinkedIn" e o clique em LinkedIn chama o router com `?rede=linkedin&periodo=30d` (preserva o resto); dashboard chama a RPC com `p_platform: 'linkedin'`.
- [ ] **Step 2: Run** `pnpm --filter web test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test` → PASS.
- [ ] **Step 5: E2E** `platform.spec.ts` (seed com own instagram + own linkedin): Todas mostra dois cards de audiência; LinkedIn mostra um; a URL leva `rede=linkedin` ao navegar para Biblioteca e Pipeline. Run `pnpm build && pnpm --filter web e2e e2e/platform.spec.ts` → PASS (ajuste `apps/web/e2e/seed.ts` para criar a conta linkedin e o creator).
- [ ] **Step 6: Commit** `feat(web): seletor global de rede e dashboard por rede`.

### Task 11: Web — Conexões por pessoa, perfil do LinkedIn e onboarding

**Files:**
- Create: `apps/web/src/components/connections/CreatorCard.tsx`, `components/connections/LinkedInProfile.tsx` (headline, sobre, experiências), `components/connections/AddCreatorForm.tsx`
- Modify: `components/connections/OwnAccountSection.tsx` (um bloco por rede + "Conectar LinkedIn"), `RivalsSection.tsx` (cards por pessoa), `ProfileHeader.tsx`/`ProfileHoverCard.tsx` (ícone da rede, "Abrir no LinkedIn"), `lib/queries/connections.ts` (lê `creator` + contas), `lib/api.ts` (rotas da Task 5), `components/onboarding/StepOwnAccount.tsx` ("Conecte suas redes"), `StepRivals.tsx` (aceita URL de qualquer rede)
- Test: `apps/web/test/connections/*.test.tsx`, `apps/web/test/onboarding/*.test.tsx`

**Interfaces:**
- Consumes: rotas `POST /v1/creators`, `PATCH/DELETE /v1/creators/:id`, `POST /v1/accounts` (`{ input, kind, creatorId?, displayName? }`), `POST /v1/accounts/:id/creator`.
- Produces: `fetchCreators(companyId): Promise<{ creator: CreatorRow; accounts: AccountRow[] }[]>` em `lib/queries/connections.ts`.

  - `LinkedInProfile`: foto, nome, headline, seguidores, "sobre" (mesmo `Bio` com "ver mais"), experiências (as 3 mais recentes abertas, o resto recolhido) de `account.platform_data.experience`.
  - `CreatorCard`: nome editável, uma linha por conta (ícone, handle, números), "+ LinkedIn"/"+ Instagram" para a rede que falta, remover conta, remover pessoa (confirmação diz quantas contas e posts saem).
  - Erro `own_exists` mostra o `detail` da api.

- [ ] **Step 1: Write failing tests:** `CreatorCard` com conta instagram mostra "+ LinkedIn"; submeter URL do LinkedIn chama `POST /v1/accounts` com `creatorId`; `LinkedInProfile` com 5 experiências mostra 3 e "ver mais 2"; onboarding avança com só LinkedIn.
- [ ] **Step 2: Run** `pnpm --filter web test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(web): Conexões por pessoa e perfil do LinkedIn`.

### Task 12: Web — Biblioteca com posts do LinkedIn

**Files:**
- Modify: `lib/library-url.ts` e `components/library/PostFilters.tsx` (formatos por rede; lê `rede`), `lib/queries/posts.ts` (filtro `platform`, `score_metric`), `PostCard.tsx`, `PostHeader.tsx` ("Abrir no LinkedIn", texto como peça principal, proporção pela mídia), `PostDetail.tsx`, `AnalysisSections.tsx` (decide por `post_media_kind`: bloco de texto mostra `text_hook`, estrutura, CTA), `AnalyzeLinkField.tsx` (aceita link do LinkedIn; texto de ajuda cita as duas redes), `components/ui/outlier-badge.tsx` (tooltip "por views" / "por engajamento"), `components/ui/format-badge.tsx` (rótulos dos formatos novos)
- Test: `apps/web/test/library/*.test.tsx`

**Interfaces:**
- Consumes: `readPlatform`/`PLATFORM_LABEL` (Task 10); `score_metric` (Task 2).
- Produces: `FORMATS_BY_PLATFORM: Record<Platform, PostFormat[]>` em `lib/library-url.ts`; `mediaKind(platform, format): 'video' | 'slides' | 'text'` em `lib/format.ts` (mesma tabela do SQL).

- [ ] **Step 1: Write failing tests:** filtros com `rede=linkedin` mostram Texto, Imagem, Documento, Vídeo; `mediaKind('linkedin','document') === 'slides'`; detalhe de post `text` mostra o texto inteiro e o bloco "Gancho (antes do ver mais)"; outlier badge do LinkedIn diz "por engajamento".
- [ ] **Step 2: Run** `pnpm --filter web test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(web): biblioteca com posts e análises do LinkedIn`.

### Task 13: Web — Pipeline com rede, formatos novos e irmãos

**Files:**
- Create: `components/pipeline/TextFields.tsx` (hook, body com contador e linha do "ver mais", cta, hashtags), `components/pipeline/ImageFields.tsx` (TextFields + image_brief), `components/pipeline/AdaptDialog.tsx`
- Modify: `CardEditor.tsx` (campos por formato: `document` reaproveita `CarouselFields` + caption, `video` reaproveita `ReelFields`), `PipelineCard.tsx` (ícone da rede, chips dos irmãos), `PipelineFilters.tsx` (formatos da rede), `Board.tsx`/`app/(app)/pipeline/page.tsx` (filtro `rede`, criação com rede pré-preenchida), `lib/queries/pipeline.ts`, `lib/api.ts` (`adaptCard`)
- Test: `apps/web/test/pipeline/*.test.tsx`

**Interfaces:**
- Consumes: `CARD_FORMATS` (Task 6, importe de `@repo/core` se já exportado para o web; senão replique em `lib/labels.ts` com teste de igualdade), rota `POST /v1/pipeline/:id/adapt`.

  - Linha do "ver mais" em `TextFields`: marca a posição do corte (regra global de 210 caracteres / 3 quebras) dentro do textarea com um divisor abaixo do trecho que aparece.
  - Chips de irmãos: "também no LinkedIn · Roteiro", clique abre o irmão.

- [ ] **Step 1: Write failing tests:** novo card com `rede=linkedin` só oferece os quatro formatos do LinkedIn; `TextFields` com 300 caracteres mostra o divisor depois do caractere 210; "Adaptar para outra rede" num card instagram oferece só LinkedIn e chama a api com `{ platform: 'linkedin', format }`; card com irmão mostra o chip.
- [ ] **Step 2: Run** `pnpm --filter web test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test && pnpm --filter web e2e` → PASS.
- [ ] **Step 5: Commit** `feat(web): pipeline por rede com cards irmãos`.

## Fatia 4 — MCP

### Task 14: MCP — tools com rede, pessoas e adaptação

**Files:**
- Create: `packages/core/src/mcp/tools/creators.ts`
- Modify: `tools/accounts.ts`, `tools/posts.ts`, `tools/pipeline.ts`, `tools/workspace.ts`, `mcp/index.ts` (registro), `mcp/format.ts` (textos de erro sem "só Instagram"; `own_exists`, `invalid_format`, `unsupported_platform`), `mcp/refs.ts`
- Test: `packages/core/test/mcp/{accounts,posts,pipeline,workspace,creators}.test.ts`, `apps/mcp/test/protocol.test.ts` (lista de tools)

**Interfaces:**
- Consumes: ações das Tasks 5, 6, 7; `post_with_score.score_metric`.
- Produces:
  - `platformArg = z.enum(['instagram', 'linkedin'])` exportado de `tools/accounts.ts`.
  - `platform` opcional em `list_accounts`, `list_posts`, `search_posts`, `top_outliers`, `posting_time_performance`, `get_account_overview`, `list_pipeline`; obrigatório em `create_pipeline_card` e em cada item de `create_pipeline_cards`.
  - `add_account`: `{ account: string /* @, URL do Instagram ou URL /in/ do LinkedIn */, kind, creator?: string /* id ou nome da pessoa */ }`.
  - Novas: `list_creators` (readOnly; `{ creators: [{ id, kind, display_name, accounts: [{ id, platform, handle, followers }] }] }`), `link_account_to_creator` (`{ account, creator }`), `adapt_pipeline_card` (`{ card_id, platform, format }` → card criado).
  - `get_workspace`: `platforms: Platform[]`; `me: { creator_id, display_name, profiles: [{ platform, handle, display_name, bio, category, followers, experience?: [...] }] }`; `rivals` agrupados por pessoa.
  - Saídas de post/conta com `platform`; posts com `score_metric`.
  - Descrições das tools citam as duas redes e dizem quando passar `platform`.

- [ ] **Step 1: Write failing tests:** `top_outliers` com `platform: 'linkedin'` só devolve posts linkedin e `score_metric: 'engagement'`; `create_pipeline_card` sem `platform` → erro de validação; `linkedin`+`reel` → `[invalid_format] …`; `add_account` com URL do LinkedIn cria a conta; `adapt_pipeline_card` cria irmão; `get_workspace` com duas redes traz `platforms: ['instagram','linkedin']` e as experiências em `me.profiles`; `list_creators` agrupa; `protocol.test.ts` lista as 3 tools novas.
- [ ] **Step 2: Run** `pnpm --filter @repo/core test test/mcp && pnpm --filter @repo/mcp test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(mcp): tools com plataforma, pessoas e adaptação de card`.

### Task 15: MCP — prompts por rede e `escrever_post_linkedin`

**Files:**
- Create: `packages/core/src/mcp/prompts/escrever_post_linkedin.md`, `packages/core/src/mcp/prompts/_redes.md` (regras de formato por rede)
- Modify: `mcp/prompts.ts` (argumento `plataforma` em `gerar_ideias`, `analisar_meu_conteudo`, `analisar_rivais`, `descobrir_rivais`; registro do novo), `gerar_ideias.md`, `analisar_meu_conteudo.md`, `analisar_rivais.md`, `descobrir_rivais.md`, `_regras.md`, `markdown.generated.ts` (regerar pelo script que já existe), `apps/web/src/components/connect/PromptList.tsx` (se listar prompts fixos)
- Test: `packages/core/test/mcp/prompts.test.ts`, `apps/web/test/mcp-prompts.test.ts`

**Interfaces:**
- Produces: `plataforma` opcional (`instagram` | `linkedin`, padrão: a única rede conectada; com duas, o prompt manda o modelo perguntar). O texto renderizado inclui a seção da rede de `_redes.md` e manda chamar as tools com `platform`.
  - `escrever_post_linkedin` (`{ tema?, card_id?, formato?: 'text' | 'document' }`): gancho de 2 linhas antes do "ver mais", parágrafos curtos, CTA, usa `get_workspace().me.profiles` (experiências) como autoridade, salva com `create_pipeline_card(platform: 'linkedin')` ou `update_pipeline_card`.

- [ ] **Step 1: Write failing tests:** `gerar_ideias` com `plataforma: 'linkedin'` contém "antes do 'ver mais'" e `platform: "linkedin"`; sem plataforma, com duas redes, contém a instrução de perguntar; `escrever_post_linkedin` aparece no `prompts/list`.
- [ ] **Step 2: Run** `pnpm --filter @repo/core test test/mcp/prompts.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter @repo/core test && pnpm --filter web test` → PASS.
- [ ] **Step 5: Commit** `feat(mcp): prompts por rede e escrever_post_linkedin`.

## Fatia 5 — Entrega

### Task 16: Docs, nuvem, fixtures reais e conferência

**Files:**
- Modify: `CLAUDE.md` (multiplataforma: `creator`, `platform_data`, registro de plataformas, actors do LinkedIn, `LI_HANDLE` no record-fixtures), `docs/superpowers/specs/2026-10-12-autor-ai-mvp-design.md` (§5/§6 apontam para esta spec; "Fora do MVP" deixa de listar LinkedIn), `packages/integrations/fixtures/*` (reais)

- [ ] **Step 1:** `pnpm typecheck && pnpm test && pnpm build` na stack local → tudo verde (cole o resumo).
- [ ] **Step 2:** Gravar fixtures reais (custa centavos): `APIFY_TOKEN=... LI_HANDLE=<handle do Gabriel> pnpm --filter @repo/integrations exec tsx scripts/record-fixtures.ts`. Conferir se algum post de vídeo traz URL baixável; se não, registrar no `fixtures/README.md` que vídeo do LinkedIn cai no caminho de texto. Rodar `pnpm --filter @repo/integrations test` com as reais.
- [ ] **Step 3:** Aplicar as migrations na nuvem: `pnpm exec supabase db push --db-url "$DATABASE_URL"` (do `.env.cloud`); conferir que cada conta own/rival ganhou creator (`select count(*) from creator` = contas own+rival).
- [ ] **Step 4:** No app (`pnpm dev`, web em :3100): conectar o LinkedIn do Gabriel e um rival com Instagram + LinkedIn; esperar coleta e análise; conferir seletor, dashboard, biblioteca (um post de cada formato) e pipeline (adaptar um card). No MCP local, `get_workspace` e `top_outliers(platform: linkedin)`.
- [ ] **Step 5: Commit** `docs: multiplataforma e LinkedIn no CLAUDE.md e no design do MVP`.

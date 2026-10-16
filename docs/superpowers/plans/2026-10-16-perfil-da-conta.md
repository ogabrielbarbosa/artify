# Perfil da conta Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Conexões mostra a conta como o cabeçalho do Instagram (foto guardada,
nome, bio, link, selo, métricas), com histórico completo do perfil e uma
sincronização de perfil (`sync_profile`) separada da de posts, diária às 3h.

**Architecture:** `@repo/integrations` passa a ler o perfil pelo
`apify/instagram-profile-scraper` com os campos novos. `@repo/jobs` ganha
`refreshProfile` (snapshot + estado atual + foto no Storage por um port
`AvatarStore`), o job `sync_profile` e o cron `daily_profiles`. `@repo/core`
ganha a ação `syncProfileNow`, exposta pelo `apps/api` (`POST
/v1/accounts/:id/sync-profile`) e pelo MCP (tool `sync_profile`). O web lê
`avatar_path` e monta a URL pública do bucket `avatars`.

**Tech Stack:** TypeScript, Drizzle, Supabase (Postgres, Storage), pg-boss,
Hono, Next.js 16, vitest.

**Spec:** [`docs/superpowers/specs/2026-10-16-perfil-da-conta-design.md`](../specs/2026-10-16-perfil-da-conta-design.md)

## Global Constraints

- Node 22 (`nvm use`), pnpm 10. Testes contra o Supabase **local**
  (`pnpm exec supabase start` + `pnpm exec supabase db reset`), nunca a nuvem.
- Apify e Storage **nunca** são chamados em teste: fixtures e fakes.
- Só `packages/jobs` escreve com conexão privilegiada; nenhuma coluna de perfil
  ganha `grant update` para o `app_user`.
- `SUPABASE_SERVICE_ROLE_KEY` só no `apps/api`; obrigatória com `ENABLE_WORKERS=true`.
- Bucket `avatars`: público, 5 MB, `image/jpeg`, `image/png`, `image/webp`.
  Caminho `{company_id}/{account_id}/{avatar_source_id}.jpg`.
- Download da foto: teto de 5 MB, timeout de 15 s; falha não lança.
- Cron `daily_profiles` = `'0 3 * * *'` em `America/Sao_Paulo`, origem
  `automation` / `daily_profiles`, contas `active` de todos os tipos.
- `account_snapshot` só cresce; snapshots antigos ficam com os campos novos `null`.
- Textos de tela em pt-BR, no tom das telas existentes.

## Review Focus

1. **Conta sem foto** (`profilePicUrl` ausente, ou URL sem nome de arquivo
   reconhecível): o perfil é salvo, `avatar_path` fica como estava, sem lançar.
   → teste em Task 3.
2. **Bio com várias linhas, emoji e `@menção`**: a quebra de linha é mantida e
   a menção vira link `https://www.instagram.com/<handle>/`; texto que só
   *parece* menção dentro de e-mail (`a@b.com`) não vira link. → teste em Task 7.
3. **Clique duplo no "Sincronizar perfil"** ou botão + cron ao mesmo tempo: um
   `sync_profile` só por conta ativo (reaproveita o `jobId`). → teste em Task 5.
4. **Conta `paused`**: não entra na rotina das 3h; a sincronização manual
   continua permitida. → testes em Task 4 e Task 5.
5. **Link da bio sem `https://`** ou com `javascript:`: só `http(s)` vira link;
   o resto aparece como texto. → teste em Task 7.

---

### Task 1: Banco — colunas do perfil, `sync_profile` e bucket

**Files:**
- Create: `supabase/migrations/20261016000001_perfil.sql`
- Modify: `packages/db/src/schema/domain.ts` (`jobKinds`, `account`, `accountSnapshot`, check do `job.kind`)
- Test: `packages/db/test/perfil.test.ts`

**Interfaces:**
- Produces: colunas `account.{bio, external_url, is_verified, is_business, category, avatar_path, avatar_source_id}`;
  `account_snapshot.{display_name, bio, external_url, is_verified, is_business, category, avatar_path}`;
  `jobKinds` inclui `'sync_profile'`; bucket `avatars`.
  Drizzle: `isVerified`, `isBusiness`, `externalUrl`, `avatarPath`, `avatarSourceId` etc. (camelCase).
- `avatar_url` **não** sai aqui (sai na Task 7, junto com o web que ainda lê a coluna).

- [ ] **Step 1: Write the failing test** `packages/db/test/perfil.test.ts`, no padrão do `domain-rls.test.ts`:
  - `it('account e account_snapshot têm as colunas do perfil')`: o service grava `bio`, `is_verified = true`, `avatar_path` e lê de volta.
  - `it('outra company não lê bio nem avatar_path')`: um usuário de outra company, via `withUser`, recebe 0 linhas.
  - `it('app_user não atualiza as colunas do perfil')`: `update account set bio = 'x'` dentro de `withUser` rejeita com `permission denied`.
  - `it('job aceita sync_profile')`: insert com `kind = 'sync_profile'` passa.
  - `it('bucket avatars é público e restrito a imagem')`: `select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'avatars'` → `true`, `5242880`, `{image/jpeg,image/png,image/webp}`.
- [ ] **Step 2: Run to verify it fails**: `pnpm --filter @repo/db test test/perfil.test.ts` → FAIL (coluna `bio` não existe).
- [ ] **Step 3: Write the migration** com:
  - os `alter table ... add column`;
  - a troca do check `job_kind_check` (mesmo nome do check atual da tabela `job`) para incluir `'sync_profile'`;
  - `insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('avatars', 'avatars', true, 5242880, array['image/jpeg','image/png','image/webp']) on conflict (id) do nothing`.
  Atualize o Drizzle para descrever o mesmo.
- [ ] **Step 4: Apply and test**: `pnpm exec supabase db reset && pnpm --filter @repo/db test` → PASS (todos os testes do db). `pnpm typecheck` → sem erros.
- [ ] **Step 5: Commit**: `feat(db): colunas do perfil, job sync_profile e bucket avatars`

### Task 2: Integrations — perfil pelo profile-scraper

**Files:**
- Modify: `packages/integrations/src/apify/instagram.ts`
- Create: `packages/integrations/fixtures/ig-profile-scraper-public.json` (o retorno real de `ogabarbosa` que o Gabriel colou em 2026-10-16, mais `"externalUrls": [{"url":"https://liderhub.ai","title":""}]`, `"isBusinessAccount": false`, `"businessCategoryName": null`, `"id": "5512345678"`), `ig-profile-scraper-private.json` (mesmo formato, `"private": true`)
- Modify: `packages/integrations/scripts/record-fixtures.ts` (grava também as duas acima pelo actor novo)
- Test: `packages/integrations/test/instagram.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type IgProfile = {
    handle: string; externalId: string; displayName: string | null
    avatarUrl: string | null
    /** Nome do arquivo na URL do Instagram, sem extensão; null se não der para extrair. */
    avatarSourceId: string | null
    bio: string | null; externalUrl: string | null
    isVerified: boolean; isBusiness: boolean; category: string | null
    followers: number | null; following: number | null; postCount: number | null
    isPrivate: boolean
  }
  export function avatarSourceId(url: string | null): string | null
  ```
  `fetchProfile` chama `apify/instagram-profile-scraper` com `{ usernames: [handle] }`.

- [ ] **Step 1: Write failing tests**:
  - `normalizeIgProfile(fixture scraper-public)` → `{ handle: 'ogabarbosa', displayName: 'Gabriel Barbosa', bio: 'SJC - SP\n@liderhub.ai', isVerified: true, isBusiness: false, category: null, externalUrl: 'https://liderhub.ai', followers: 7965, following: 302, postCount: 9, avatarSourceId: '835657978_18644270869045178_2584919403442794194_n' }`.
  - `biography: ''` → `bio: null`.
  - `externalUrl` presente vence `externalUrls[0].url`.
  - `avatarSourceId('https://x.fbcdn.net/v/t51/abc_n.jpg?stp=1')` → `'abc_n'`; `avatarSourceId(null)` → `null`; `avatarSourceId('not a url')` → `null`.
  - `fetchProfile` com `runActor` fake: chamado com o actor `'apify/instagram-profile-scraper'` e input `{ usernames: ['ogabarbosa'] }`; perfil privado → `null`.
  - Os testes do `ig-profile-public.json` antigo continuam passando (o normalizador aceita os dois formatos).
- [ ] **Step 2: Run**: `pnpm --filter @repo/integrations test` → FAIL.
- [ ] **Step 3: Implement**: amplie o `rawProfileSchema` (`biography`, `externalUrl`, `externalUrls`, `verified`, `isBusinessAccount`, `businessCategoryName`, todos `nullish`). `avatarSourceId` = último segmento do `pathname`, sem a extensão.
- [ ] **Step 4: Run**: `pnpm --filter @repo/integrations test && pnpm typecheck` → PASS. O `fakeInstagram` do jobs usa `fixtureProfile()`, então continua compilando.
- [ ] **Step 5: Commit**: `feat(integrations): perfil pelo instagram-profile-scraper com bio, link e verificado`

### Task 3: Jobs — `AvatarStore` e `refreshProfile`

**Files:**
- Create: `packages/jobs/src/avatars.ts`, `packages/jobs/src/handlers/profile.ts`
- Modify: `packages/jobs/src/deps.ts` (`avatars: AvatarStore`), `packages/jobs/src/store/posts.ts` (`insertAccountSnapshot` grava os campos novos), `packages/jobs/src/index.ts`, `packages/jobs/test/fakes.ts` (`fakeAvatars()` + default em `fakeDeps`)
- Test: `packages/jobs/test/profile.test.ts`

**Interfaces:**
- Consumes: `IgProfile`, `avatarSourceId` (Task 2); colunas da Task 1.
- Produces:
  ```ts
  // avatars.ts
  export type AvatarStore = {
    download(url: string): Promise<{ bytes: Uint8Array; contentType: string }>
    put(path: string, bytes: Uint8Array, contentType: string): Promise<void>
  }
  export const AVATAR_MAX_BYTES = 5 * 1024 * 1024
  export const AVATAR_TIMEOUT_MS = 15_000
  export const AVATAR_BUCKET = 'avatars'
  export function createAvatarStore(o: { supabaseUrl: string; serviceRoleKey: string }): AvatarStore
  // handlers/profile.ts
  export function refreshProfile(deps: JobDeps, a: { companyId: string; accountId: string }): Promise<'ok' | 'not_found' | 'account_deleted'>
  ```
  `createAvatarStore`:
  - `download` faz `fetch` com `AbortSignal.timeout(AVATAR_TIMEOUT_MS)` e lança acima de `AVATAR_MAX_BYTES` (pelo `content-length` e pelo corpo lido);
  - `put` faz `POST {supabaseUrl}/storage/v1/object/avatars/{path}` com `Authorization: Bearer {key}`, `apikey: {key}`, `x-upsert: true` e o `content-type` da imagem; status não-2xx lança.
  `fakeAvatars(opts?: { failDownload?: boolean })` guarda `puts: { path, contentType }[]` e `downloads: string[]`.

- [ ] **Step 1: Write failing tests** (`profile.test.ts`, com `insertAccount`/`getAccount` do `helpers.ts`):
  - `it('grava snapshot completo e atualiza a conta')`: depois de `refreshProfile`, há 1 snapshot com `bio`, `isVerified`, `displayName`, `avatarPath = '{companyId}/{accountId}/{sourceId}.jpg'` e `capturedAt = FIXED_NOW`; a conta tem os mesmos campos, `avatarSourceId` e `lastSyncedAt = FIXED_NOW`; volta `'ok'`.
  - `it('não baixa a foto de novo quando o id não muda')`: 2 chamadas → 2 snapshots, `downloads.length === 1`, os dois snapshots com o mesmo `avatarPath`.
  - `it('foto nova quando o id muda')`: na segunda coleta, perfil com outra `avatarUrl` → 2 `puts` e `avatarPath` novo; o 1º snapshot mantém o caminho antigo.
  - `it('falha no download mantém a foto anterior e não lança')`: conta com `avatarPath`/`avatarSourceId` antigos e `fakeAvatars({ failDownload: true })` → volta `'ok'`; conta e snapshot ficam com o caminho antigo; o `avatarSourceId` da conta continua o antigo.
  - `it('perfil sem foto não baixa nada')` (Review Focus 1): `avatarUrl: null` → nenhum download, `avatarPath` inalterado.
  - `it('not_found marca a conta e não grava snapshot')`: `fakeInstagram({ profile: null })` → `'not_found'`, `status = 'not_found'`, 0 snapshots.
  - `it('perfil que volta reativa a conta; paused continua paused')`.
  - `it('conta removida → account_deleted')`.
  - `createAvatarStore` com `fetch` stubado (`vi.stubGlobal`): `put` monta a URL e os headers acima; `download` acima de 5 MB lança.
- [ ] **Step 2: Run**: `pnpm --filter @repo/jobs test test/profile.test.ts` → FAIL.
- [ ] **Step 3: Implement** `refreshProfile` na ordem do spec §3:
  1. ler a conta (`handle`, `avatarPath`, `avatarSourceId`);
  2. `fetchProfile`;
  3. resolver a foto (try/catch com `console.error`);
  4. `insertAccountSnapshot` (assinatura nova: recebe também `avatarPath: string | null`);
  5. `update account`.
  Erros do Apify propagam.
- [ ] **Step 4: Run**: `pnpm --filter @repo/jobs test && pnpm typecheck` → PASS.
- [ ] **Step 5: Commit**: `feat(jobs): refreshProfile com histórico do perfil e foto no Storage`

### Task 4: Jobs — `sync_profile`, ingestão, `sync_account` só de posts e `daily_profiles`

**Files:**
- Modify:
  - `packages/jobs/src/queues.ts` (`sync_profile`, `daily_profiles`)
  - `packages/jobs/src/boss.ts` (`sync_profile` em `JOB_QUEUES`, `daily_profiles` com `retries`, workers, `scheduleCrons`)
  - `packages/jobs/src/config.ts` (`DAILY_PROFILES_CRON = '0 3 * * *'`)
  - `packages/jobs/src/handlers/ingest-account.ts`, `handlers/sync-account.ts`, `handlers/daily.ts`
  - `packages/jobs/src/enqueue.ts` (`enqueueSyncProfile`, no `createJobsPort`)
  - `packages/jobs/src/index.ts`
- Create: `packages/jobs/src/handlers/sync-profile.ts`
- Test: `packages/jobs/test/sync-profile.test.ts`; ajustar `ingest.test.ts`, `sync.test.ts`, `boss.test.ts`, `enqueue.test.ts`

**Interfaces:**
- Consumes: `refreshProfile` (Task 3).
- Produces:
  ```ts
  export function syncProfile(deps: JobDeps, data: AccountJobData): Promise<void>
  export function dailyProfiles(deps: JobDeps): Promise<void>
  export function enqueueSyncProfile(deps: EnqueueDeps, a: { companyId: string; accountId: string } & JobOrigin): Promise<{ jobId: string }>
  // createJobsPort(...) ganha enqueueSyncProfile
  ```
  `collectAccount(deps, data, opts: { newerThan?: Date; profile: boolean })`:
  - `ingestAccount` passa `profile: true` (chama `refreshProfile`; `not_found`/`account_deleted` → `failJob` com esse código e retorna);
  - `syncAccount` passa `profile: false`: só confere que a conta existe e busca os posts, sem snapshot, sem mexer em `status`/`lastSyncedAt`.

- [ ] **Step 1: Write failing tests**:
  - `syncProfile`: `'ok'` → job `succeeded` com `total = 0` (via `startJob(…, 0)`); `'not_found'` → job `failed`, `error = 'not_found'`; nenhum `fetchPosts`.
  - `ingest.test.ts`: `calls.fetchProfile` antes de `calls.fetchPosts`; 1 snapshot com `bio`.
  - `sync.test.ts`: `syncAccount` não chama `fetchProfile` e não cria snapshot (troca a asserção atual que espera snapshot).
  - `dailyProfiles` (Review Focus 4): com contas own/rival/reference `active` e uma `paused` → 3 `sync_profile` enfileirados, com `origin = 'automation'`, `originDetail = 'daily_profiles'`.
  - `boss.test.ts`: `sync_profile` e `daily_profiles` existem depois de `createQueues`; o schedule `daily_profiles` com cron `0 3 * * *` e tz `America/Sao_Paulo`.
  - `enqueue.test.ts`: `enqueueSyncProfile` grava o job `sync_profile` com `account_id` e envia para a fila `sync_profile` na mesma transação.
- [ ] **Step 2: Run**: `pnpm --filter @repo/jobs test` → FAIL nos novos.
- [ ] **Step 3: Implement** os handlers e o registro. Atualize o comentário do `APIFY_QUEUE_EXPIRE_SECONDS` (sync agora faz um run).
- [ ] **Step 4: Run**: `pnpm --filter @repo/jobs test && pnpm typecheck` → PASS. O typecheck do `apps/api`/`apps/mcp` passa, porque o `JobsPort` do core ainda não exige o método novo.
- [ ] **Step 5: Commit**: `feat(jobs): job sync_profile, rotina daily_profiles e sync_account só de posts`

### Task 5: Core + api — `syncProfileNow` e a rota

**Files:**
- Modify:
  - `packages/core/src/actions/deps.ts` (`JobsPort.enqueueSyncProfile`)
  - `packages/core/src/actions/accounts.ts`, `packages/core/src/index.ts`
  - `apps/api/src/routes/accounts.ts`, `apps/api/src/env.ts` (`SUPABASE_SERVICE_ROLE_KEY` em `WORKER_KEYS`), `apps/api/src/server.ts` (`avatars: createAvatarStore(...)`)
  - `.env.example`
  - os fakes de `JobsPort` nos testes de core, api e mcp (grep `enqueueReanalyze:` nos `test/`)
- Test: `packages/core/test/actions.test.ts`, `apps/api/test/accounts.test.ts`, `apps/api/test/env.test.ts`

**Interfaces:**
- Consumes: `enqueueSyncProfile`/`createJobsPort` (Task 4), `createAvatarStore` (Task 3).
- Produces: `export function syncProfileNow(deps: ActionDeps, ctx: RequestContext, accountId: string): Promise<{ jobId: string }>`
  e a rota `POST /v1/accounts/:id/sync-profile` → `202 { jobId }`.

- [ ] **Step 1: Write failing tests**:
  - `syncProfileNow` enfileira com `companyId`, `accountId` e a origem do `ctx`.
  - `id` inválido, ou de outra company → `ActionError('not_found')`.
  - Com um `sync_profile` `queued`/`running` da mesma conta na tabela `job` (Review Focus 3), devolve o `jobId` dele e não enfileira de novo.
  - Conta `paused` enfileira normalmente (Review Focus 4).
  - api: a rota responde 202 com `{ jobId }`; o `env` sem `SUPABASE_SERVICE_ROLE_KEY` e com `ENABLE_WORKERS=true` falha na validação.
- [ ] **Step 2: Run**: `pnpm --filter @repo/core test test/actions.test.ts` e o teste da api → FAIL.
- [ ] **Step 3: Implement**. A consulta do job ativo roda pelo `withUser`: `job` é legível por `app_user` e é filtrada por `company_id`, `account_id`, `kind = 'sync_profile'` e `status in ('queued','running')`.
- [ ] **Step 4: Run**: `pnpm typecheck && pnpm --filter @repo/core test && pnpm --filter @repo/api test` → PASS.
- [ ] **Step 5: Commit**: `feat(core,api): ação syncProfileNow e POST /v1/accounts/:id/sync-profile`

### Task 6: MCP — tool `sync_profile` e perfil nas leituras

**Files:**
- Modify: `packages/core/src/mcp/tools/accounts.ts`, `packages/core/src/mcp/index.ts`
- Test: `packages/core/test/mcp/accounts.test.ts`, `packages/core/test/mcp/actions.test.ts`

**Interfaces:**
- Consumes: `syncProfileNow` (Task 5).
- Produces:
  - `syncProfileTool`:
    - `name: 'sync_profile'`, title `'Sincronizar perfil'`;
    - input `{ account: accountArg }`, output `{ account_id, handle, job_id }`, `collects: true`;
    - descrição: atualizar agora foto, nome, bio, link e seguidores de uma conta, sem coletar posts.
  - `list_accounts` e `get_account_overview.account` ganham `display_name`, `bio`, `external_url`, `is_verified`, `category` (nullable/boolean).

- [ ] **Step 1: Write failing tests**: a tool enfileira e devolve o `job_id`; o `summary` cita `@handle`; `list_accounts` devolve `bio` e `is_verified` da conta semeada; o `outputSchema` valida.
- [ ] **Step 2: Run**: `pnpm --filter @repo/core test test/mcp` → FAIL.
- [ ] **Step 3: Implement** e registre no `index.ts` ao lado da `syncAccountTool`.
- [ ] **Step 4: Run**: `pnpm --filter @repo/core test && pnpm --filter @repo/mcp test` → PASS (o teste de protocolo lista as tools: atualize a lista esperada se houver).
- [ ] **Step 5: Commit**: `feat(mcp): tool sync_profile e campos do perfil em list_accounts/get_account_overview`

### Task 7: Web — avatar pelo Storage e card de Minha conta

**Files:**
- Create:
  - `supabase/migrations/20261016000002_drop_avatar_url.sql`: drop de `account.avatar_url`; `drop function` + `create function public.rivals_summary` com `avatar_path` no lugar de `avatar_url`, mantendo os grants/`security` atuais;
  - `apps/web/src/lib/avatar.ts`;
  - `apps/web/src/components/connections/ProfileCard.tsx`;
  - `apps/web/src/components/connections/Bio.tsx`.
- Modify:
  - queries: `apps/web/src/lib/queries/{connections,dashboard,posts}.ts`;
  - `apps/web/src/lib/database.types.ts` (regerado por `pnpm --filter web gen:types`);
  - componentes: `AccountRow.tsx`, `ReferencesSection.tsx`, `RivalsSummary.tsx`, `PostHeader.tsx`, `StepRivals.tsx`, `app/(app)/page.tsx`, `OwnAccountSection.tsx`;
  - seeds: `apps/web/e2e/seed.ts` e `apps/mcp/test/helpers/seed.ts` (`avatar_url` → `avatar_path`, bio).
- Test: `apps/web/test/connections/connections.test.tsx`, `apps/web/test/connections/profile-card.test.tsx`, e os testes que citam `avatar_url`
  (`library`, `post-detail`, `dashboard`, `onboarding`).

**Interfaces:**
- Consumes: rota `/v1/accounts/:id/sync-profile` (Task 5), colunas da Task 1.
- Produces:
  ```ts
  /** URL pública do bucket `avatars`; null sem caminho. Sem rede. */
  export function avatarUrl(path: string | null): string | null
  // = `${NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/avatars/${path}`
  export function useSyncProfile(): UseMutationResult<{ jobId: string }, ApiError, { id: string }>
  ```
  - `AccountListItem` troca `avatar_url` por `avatar_path` e ganha:
    - `bio`, `external_url`, `is_verified`, `category`;
    - `following: number | null` e `igPostCount: number | null`, do último snapshot.
  - O select de `snapshots` passa a `(followers, following, post_count, captured_at)`.
  - O helper monta a URL à mão em vez do `storage.getPublicUrl`, que dá o mesmo resultado: assim funciona em server components e com o Supabase mockado nos testes.

- [ ] **Step 1: Write failing tests** (`profile-card.test.tsx`):
  - Mostra a foto com `src` = `${SUPABASE_URL}/storage/v1/object/public/avatars/c/a/x.jpg`, `@ogabarbosa`, o selo com `aria-label="Conta verificada"`, `Gabriel Barbosa`, e `9 posts`, `7.965 seguidores`, `302 seguindo` (formatação do `Metric` existente).
  - Bio `'SJC - SP\n@liderhub.ai'`:
    - o parágrafo tem a classe `whitespace-pre-line`;
    - `@liderhub.ai` é link para `https://www.instagram.com/liderhub.ai/`;
    - `contato@site.com` não vira link (Review Focus 2).
  - Link da bio:
    - `external_url = 'https://liderhub.ai/x'` aparece como `liderhub.ai/x`, com `target="_blank"` e `rel="noopener noreferrer"`;
    - `javascript:alert(1)` aparece como texto, sem link (Review Focus 5).
  - Sem snapshot: "Aguardando a primeira coleta".
  - `connections.test.tsx`: "Sincronizar perfil" faz `POST /v1/accounts/{id}/sync-profile`; as linhas de rivais usam `avatar_path`.
- [ ] **Step 2: Run**: `pnpm --filter web test` → FAIL.
- [ ] **Step 3: Implement**:
  - `ProfileCard`: layout do spec §7, com foto `Avatar` de 88 px, selo `BadgeCheck` do lucide e rodapé com `StatusCell`, Sincronizar perfil e Trocar @. Empilha abaixo de `md`.
  - O `OwnAccountSection` troca a `AccountRow` pelo `ProfileCard` e usa o `useSyncProfile`.
  - `Bio`: separa o texto por menções `(?<![\w.])@([A-Za-z0-9._]{1,30})`.
  - Rode a migration local (`pnpm exec supabase db reset`) antes do `gen:types`.
- [ ] **Step 4: Run**: `pnpm typecheck && pnpm --filter web test && pnpm --filter @repo/mcp test` → PASS. `pnpm build && pnpm --filter web e2e` → PASS (o fluxo de Conexões confere o card e o job `sync_profile` "na fila").
- [ ] **Step 5: Commit**: `feat(web): card do perfil em Conexões e avatar pelo Storage`

### Task 8: Docs, nuvem e conferência no app

**Files:**
- Modify: `CLAUDE.md` (tabela de env + checklist Railway da api: `SUPABASE_SERVICE_ROLE_KEY`; bucket `avatars`), `docs/superpowers/specs/2026-10-12-autor-ai-mvp-design.md` (§5 e §6 apontam para a spec do perfil)

- [ ] **Step 1:** Atualize os docs. Commit: `docs: perfil da conta no CLAUDE.md e no design do MVP`.
- [ ] **Step 2:** **Pergunte ao Gabriel** antes de mexer na nuvem. Depois do sim:
  - `pnpm exec supabase db push --db-url "$DATABASE_URL"` (do `.env.cloud`);
  - acrescentar `SUPABASE_SERVICE_ROLE_KEY` ao `.env.cloud`/`.env`; ele pega a chave no painel e cola, Claude não digita chave.
- [ ] **Step 3:** Com `pnpm dev` de pé, clicar "Sincronizar perfil" em `/conexoes` (`http://localhost:3100`). Confira:
  - o job `sync_profile` terminar;
  - a foto vir de `…/storage/v1/object/public/avatars/…`;
  - a bio `SJC - SP` / `@liderhub.ai` e o selo aparecerem.
  Tire um screenshot como evidência.
- [ ] **Step 4:** `pnpm typecheck && pnpm test` → tudo verde, antes do `superpowers:requesting-code-review`.

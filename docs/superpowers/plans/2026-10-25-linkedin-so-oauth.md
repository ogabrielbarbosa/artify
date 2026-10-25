# LinkedIn só com o botão — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Conectar o LinkedIn só com o botão (OAuth); o handle do perfil é achado em segundo plano pela foto.

**Architecture:** O `complete` grava a conexão do LinkedIn sem conta (`account_id` nulo, `profile_status = 'searching'`) e a api enfileira `match_linkedin_profile`. O job busca por nome no Apify, compara o id da foto e, se um só bate, chama o caso de uso `attachLinkedInProfile` do core (o mesmo do "É um destes?" no app). A publicação acha a conexão por company + rede.

**Tech Stack:** Postgres (Supabase CLI), Drizzle, postgres.js, pg-boss, Hono, Next.js 16, vitest.

**Spec:** `docs/superpowers/specs/2026-10-25-linkedin-so-oauth-design.md`

## Global Constraints

- Migration `supabase/migrations/20261027000200_linkedin_so_oauth.sql`, só soma; aplicar com `supabase db push`.
- Actor `harvestapi/linkedin-profile-search-by-name`, input `{ profileScraperMode: 'Short', firstName, lastName, strictSearch, maxPages: 1, maxItems: 10 }`.
- `profile_status` ∈ `searching` | `matched` | `needs_confirmation`; até 3 `profile_candidates` `{ handle, name, headline, location, photo }`.
- Só `packages/jobs` escreve em `platform_connection`; o core chega lá pelo `JobsPort`.
- Apify e LinkedIn nunca são chamados em teste (fakes/fixtures).
- `origin 'automation'`, `origin_detail 'linkedin_match'` quando o job liga a conta.

## Review Focus

- Foto do OAuth nula (perfil sem foto) → nunca liga sozinho; `needs_confirmation`. Teste no Task 3.
- Dois candidatos com a mesma foto (contas duplicadas) → `needs_confirmation`, não escolhe. Teste no Task 3.
- Nome de uma palavra só → `lastName: ''` e `strictSearch: false`. Teste no Task 2.
- Reconectar quando já há conta própria → caminho de hoje, `profile_status = 'matched'`, sem job. Teste no Task 4.
- Desconectar durante `searching` → o job sai sem escrever. Teste no Task 3.

---

### Task 1: Migration + schema Drizzle

**Files:**
- Create: `supabase/migrations/20261027000200_linkedin_so_oauth.sql`
- Modify: `packages/db/src/schema/domain.ts` (tabela `platformConnection`)
- Modify: `apps/web/src/lib/database.types.ts` (via `pnpm --filter web gen:types`)
- Test: `packages/db/test/linkedin-so-oauth.test.ts`

**Interfaces:**
- Produces: colunas `account_id` (nullable), `picture_url text`, `profile_status text`, `profile_candidates jsonb`; view `platform_connection_public` com as três novas; check `account_id is not null or platform = 'linkedin'`.

- [ ] **Step 1:** Teste: insere conexão `linkedin` com `account_id` nulo (ok), `instagram` com nulo (falha no check), `profile_status = 'x'` (falha); `authenticated` lê `picture_url`/`profile_status`/`profile_candidates` pela view.
- [ ] **Step 2:** `pnpm exec supabase db reset` + rodar o teste → FAIL.
- [ ] **Step 3:** Migration (alter column drop not null, add columns, constraints, grant select das colunas novas, `create or replace view` com as colunas novas no fim). Drizzle espelha.
- [ ] **Step 4:** `db reset`, teste PASS, `pnpm --filter web gen:types`.
- [ ] **Step 5:** Commit.

### Task 2: Busca por nome no Apify (integrations)

**Files:**
- Create: `packages/integrations/src/apify/linkedin-search.ts`
- Create: `packages/integrations/fixtures/linkedin-search-by-name.json` (sintética, campos do actor: `publicIdentifier`, `linkedinUrl`, `firstName`, `lastName`, `headline`, `location.linkedinText`, `photo`)
- Modify: `packages/integrations/src/index.ts` (exports)
- Test: `packages/integrations/test/linkedin-search.test.ts`

**Interfaces:**
- Produces:
  - `type LinkedInCandidate = { handle: string; name: string; headline: string | null; location: string | null; photo: string | null }`
  - `type LinkedInProfileSearch = { searchByName(a: { firstName: string; lastName: string }): Promise<LinkedInCandidate[]> }`
  - `createLinkedInProfileSearch(apifyToken: string, opts?: { runActor?: RunActor }): LinkedInProfileSearch`
  - `linkedinImageId(url: string | null): string | null` — segmento depois de `/dms/image/` (pulando `v2/`) em `*.licdn.com`; senão null.

- [ ] **Step 1:** Testes: com `runActor` fake devolvendo a fixture → candidatos normalizados (handle minúsculo, item inválido descartado); input do actor exato (Global Constraints) e, com `lastName: ''`, `strictSearch: false`; `linkedinImageId('https://media.licdn.com/dms/image/v2/D4D03AQH1/profile-displayphoto-shrink_100_100/0/1?e=1')` → `'D4D03AQH1'`, mesma imagem em `shrink_800_800` → mesmo id, host de fora → null.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Commit.

### Task 3: Job `match_linkedin_profile` + ligação privilegiada (jobs)

**Files:**
- Create: `packages/jobs/src/connections/match-linkedin.ts`
- Modify: `packages/jobs/src/deps.ts` (`linkedinSearch?: LinkedInProfileSearch`, `attachLinkedInProfile?: (a: { companyId: string; userId: string; handle: string }) => Promise<void>`)
- Modify: `packages/jobs/src/connections/store.ts` (`attachConnectionAccount`, `markProfileCandidates`, `getConnectionTokenByCompany`)
- Modify: `packages/jobs/src/boss.ts`/registro de filas e workers (fila `match_linkedin_profile`)
- Modify: `packages/jobs/src/enqueue.ts` (`enqueueMatchLinkedIn`), `packages/jobs/src/port.ts` (JobsPort)
- Test: `packages/jobs/test/match-linkedin.test.ts`

**Interfaces:**
- Consumes: Task 2 (`LinkedInProfileSearch`, `linkedinImageId`).
- Produces:
  - `matchLinkedInProfile(deps: JobDeps, data: { connectionId: string; companyId: string }): Promise<void>`
  - `attachConnectionAccount(sql, a: { companyId: string; platform: Platform; accountId: string }): Promise<void>` → `account_id`, `profile_status = 'matched'`, `profile_candidates = null`.
  - `markProfileCandidates(sql, a: { connectionId: string; candidates: LinkedInCandidate[] }): Promise<void>` → `needs_confirmation`, até 3.
  - `enqueueMatchLinkedIn(deps: EnqueueDeps, a: { companyId: string; connectionId: string }): Promise<void>` (`singletonKey` = connectionId).
  - JobsPort: `enqueueMatchLinkedIn(a)`, `attachConnectionAccount(a)`.

- [ ] **Step 1:** Testes (conexão LinkedIn de teste com `account_id` nulo, `picture_url` da fixture):
  - um candidato com a mesma foto → `attachLinkedInProfile` chamado com `{ companyId, userId: connected_by, handle }`;
  - nenhum bate → `needs_confirmation` com 3 candidatos;
  - dois batem → `needs_confirmation`;
  - `picture_url` nula → `needs_confirmation`;
  - `searchByName` lança → `needs_confirmation` com `[]`;
  - `attachLinkedInProfile` lança `ActionError`-like (`code: 'account_exists'`) → `needs_confirmation`;
  - conexão não `searching` (ou apagada) → nada chamado, nada escrito;
  - nome "Gabriel Barbosa Silva" → `{ firstName: 'Gabriel', lastName: 'Barbosa Silva' }`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Commit.

### Task 4: `complete` sem conta + `publish_card` pela company (jobs)

**Files:**
- Modify: `packages/jobs/src/connections/complete.ts`
- Modify: `packages/jobs/src/publishing/publish-card.ts:136-147`
- Test: `packages/jobs/test/connections.test.ts`, `packages/jobs/test/publish-linkedin.test.ts`

**Interfaces:**
- Produces: `resolveAccount: (identity) => Promise<{ accountId: string | null }>`; retorno de `completeConnection` com `accountId: string | null` e `connectionId`; `ConnectionIdentity.pictureUrl: string | null`.

- [ ] **Step 1:** Testes: LinkedIn com `resolveAccount → { accountId: null }` grava `account_id` nulo, `picture_url`, `profile_status = 'searching'`; com conta → `profile_status = 'matched'`; Instagram com `accountId: null` → erro (`not_configured` não; lança `Error('account_required')`). `publish_card` LinkedIn com conexão sem conta própria e card da company → publica pelo token da conexão.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar (`getConnectionTokenByCompany(sql, companyId, platform)`; publish usa ela; a conta própria deixa de ser exigida). **Step 4:** PASS. **Step 5:** Commit.

### Task 5: Core — `prepareConnection` sem link, `linkOwnAccountForConnection` sem handle, `attachLinkedInProfile`

**Files:**
- Modify: `packages/core/src/actions/connections.ts`, `packages/core/src/actions/deps.ts` (JobsPort)
- Test: `packages/core/test/connections.test.ts` (ou o arquivo de ações de conexão existente)

**Interfaces:**
- Produces: `attachLinkedInProfile(deps: ActionDeps, ctx: RequestContext, a: { handle?: string; profileUrl?: string }): Promise<{ accountId: string; jobId: string }>`; `linkOwnAccountForConnection` devolve `{ accountId: string | null }`.

- [ ] **Step 1:** Testes: `prepareConnection('linkedin')` sem conta e sem link → `{ handle: null }`; `linkOwnAccountForConnection` LinkedIn sem conta e sem handle → `{ accountId: null }`; `attachLinkedInProfile` cria conta `own` `in/<handle>` e chama `jobs.attachConnectionAccount`; sem conexão → `not_found`; já tem conta própria → `own_exists`; link inválido → `invalid_handle`; handle em Inspiração → `account_exists`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Commit.

### Task 6: API — enfileirar no `complete`, `POST /linkedin/profile`, `/v1/me.hasConnection`, ligar o job

**Files:**
- Modify: `apps/api/src/routes/connections.ts`, `apps/api/src/routes/me.ts`, `apps/api/src/server.ts`
- Test: `apps/api/test/connections.test.ts`, `apps/api/test/me.test.ts`

**Interfaces:**
- Consumes: Tasks 3–5.
- Produces: `POST /v1/connections/linkedin/profile { handle?: string; profileUrl?: string }` → `201 { accountId }`; `GET /v1/me` com `hasConnection: boolean`.

- [ ] **Step 1:** Testes: `complete` LinkedIn sem conta → 200 e `jobs.enqueueMatchLinkedIn` chamado com o `connectionId`; `/profile` delega e mapeia erros (404/409/400); `/me.hasConnection` true com conexão ativa.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar; no `server.ts`, `linkedinSearch: createLinkedInProfileSearch(APIFY_TOKEN)` e `attachLinkedInProfile` com `resolveRequestContext({ userId, requestedCompanyId: companyId, action: 'linkedin_match', origin: 'automation', originDetail: 'linkedin_match' })` + o caso de uso. **Step 4:** PASS. **Step 5:** Commit.

### Task 7: Web — cartão sem link, conexão sem conta, "É um destes?", trava do onboarding

**Files:**
- Modify: `apps/web/src/components/connections/NetworkAccountCard.tsx`, `OwnAccountSection.tsx`
- Create: `apps/web/src/components/connections/LinkedInMatch.tsx`
- Modify: `apps/web/src/lib/queries/networks.ts` (tipos novos, `refetchInterval` 5 s com `searching`, `confirmLinkedInProfile`), `apps/web/src/lib/workspace.tsx` (`hasConnection`), `apps/web/src/components/shell/AppShell.tsx`, `apps/web/src/app/onboarding/page.tsx:46`
- Test: `apps/web/test/connections/connections.test.tsx`, `apps/web/test/connections/connect-return.test.tsx`

- [ ] **Step 1:** Testes: LinkedIn sem conta mostra só o botão "Conectar LinkedIn" (sem campo); conexão ativa sem conta mostra nome e "Lendo seus posts em instantes"; `needs_confirmation` mostra "É um destes?" com os candidatos, "Sou eu" chama `POST /v1/connections/linkedin/profile { handle }`, "colar link" manda `{ profileUrl }` e mostra o erro no campo; `needsOnboarding` falso com `hasConnection`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS + `pnpm --filter web typecheck`. **Step 5:** Commit.

### Task 8: Verificação, docs e deploy

- [ ] `pnpm typecheck && pnpm test` (stack local de pé) — tudo verde.
- [ ] CLAUDE.md: linha do LinkedIn em "Conexões unificada (F)" atualizada.
- [ ] `pnpm exec supabase db push --db-url "$DATABASE_URL"` (nuvem), `fly deploy --remote-only`, merge em `main` + push.
- [ ] Conferir: `curl https://autor-ai-api.fly.dev/v1/health`; o cartão do LinkedIn em produção sem campo de link.

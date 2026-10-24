# F — Conexões unificada · Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Conexões vira a tela única (abas Minhas redes, Inspiração, Assistente, Coletas), a conta própria entra pela conexão oficial e, com o Instagram conectado, a coleta lê o oficial e o Apify só enriquece.

**Architecture:** `packages/integrations` ganha `listMedia` e uma fonte oficial de posts; `packages/jobs` escolhe a fonte por conta (`ownSourceFor`) em `collectAccount`/`refreshProfile`/`reanalyzePost`; core/api aceitam o link do LinkedIn no `start` (handle no `state`); o web troca `/conectar*` por abas-rota em `/conexoes` com um cartão por rede.

**Tech Stack:** TypeScript, Hono, pg-boss, Drizzle/postgres.js, Next.js 16 (App Router), TanStack Query, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-23-f-conexoes-unificadas-design.md`

## Global Constraints

- Meta, LinkedIn, Apify e Gemini **nunca** chamados em teste (fakes de `packages/jobs/test/fakes*.ts`, fixtures em `packages/integrations/fixtures/official/`).
- Sem migration; nunca `supabase db reset`.
- `external_id` do post do Instagram = `shortcode` nas duas fontes.
- Rotas: `/conexoes`, `/conexoes/inspiracao`, `/conexoes/assistente`, `/conexoes/coletas`, `/conexoes/retorno`; redirects `permanent: false`.
- `RETURN_TO = /^(\/conexoes|\/conectar\/redes|\/onboarding(\?passo=\d{1,2})?)$/`, `DEFAULT_RETURN_TO = '/conexoes'`, `RETURN_PAGE = '/conexoes/retorno'`.
- Texto para a pessoa e para o MCP: "Conexões → Minhas redes" no lugar de "Conectar → Redes" / "/conectar/redes".
- Sidebar: só sai o `ConnectAssistantLink`; `MAIN_NAV` não muda (H soma item).
- Onboarding fica para o fim (Task 10), depois de falar com o coordenador.
- Antes de rodar testes de um pacote que importa outro: `pnpm turbo run build --filter=<pacote>...` (os pacotes se importam pelo `dist`).

## Review Focus

1. Conexão ativa **sem** `instagram_business_basic` nos escopos → fonte Apify (não quebra). Teste na Task 3.
2. `fetchPost` do Apify (vídeo com áudio licenciado) devolve outro `externalId` ou nulo → mantém o post oficial sem vídeo. Teste na Task 3.
3. @ com caixa diferente entre `/me` e `account.handle` → não é troca de @. Teste na Task 4.
4. Lista oficial com mais itens que o `limit` e página que cruza o `since` → para certo. Teste na Task 1.
5. `/conectar/redes?returnTo=%2Fonboarding%3Fpasso%3D7` chega em `/conexoes` com o `returnTo` intacto. Teste E2E na Task 8.

---

### Task 1: `listMedia` e a fonte oficial de posts (integrations)

**Files:**
- Modify: `packages/integrations/src/official/instagram.ts` (bloco de F: `IgMedia.likeCount`, `IgMedia.children`, `listMedia`, `children{…}` e `like_count` em `MEDIA_FIELDS`)
- Create: `packages/integrations/src/official/instagram-source.ts`; export em `src/index.ts`
- Create fixtures: `fixtures/official/ig-media-page-1.json`, `ig-media-page-2.json`, `ig-media-licensed-audio.json`, `ig-media-carousel.json`
- Test: `packages/integrations/test/official-instagram.test.ts` (somar), `packages/integrations/test/official-instagram-source.test.ts` (novo)
- Modify: `packages/jobs/test/fakes-official.ts` (`igMedia` com `likeCount`/`children`, `listMedia` no fake)

**Interfaces:**
- Produces:
  - `IgMedia` + `likeCount: number | null`, `children: { id: string; mediaType: string; mediaUrl: string | null }[]`
  - `InstagramOfficial.listMedia(igUserId: string, opts: { limit: number; since?: Date }): Promise<IgMedia[]>`
  - `createInstagramOfficialSource(ig: InstagramOfficial, igUserId: string): InstagramOfficialSource` com `fetchPosts(opts: { limit: number; newerThan?: Date }): Promise<Post[]>` e `fetchPost(mediaId: string): Promise<Post | null>`
  - `igMediaToPost(m: IgMedia, ownerHandle: string): Post | null` (null para STORY/AD)

- [ ] **Step 1: testes que falham**
  - `listMedia pagina pelo after e para no since`: fetch falso devolve page-1 (3 itens, `paging.cursors.after='c1'`, `paging.next` presente) e page-2 (2 itens, o 2º mais antigo que `since`); espera 4 itens, 2 chamadas, a 2ª com `after=c1`.
  - `listMedia respeita o limit`: `limit: 2` com page-1 de 3 → 2 itens, 1 chamada.
  - `igMediaToPost`: REELS → `reel` com `externalId=shortcode`, `likes=like_count`, `comments=comments_count`, `views=null`, `media.videoUrl=media_url`, `platformData={ source:'official', ig_media_id }`; `CAROUSEL_ALBUM` → `carousel` com `slideUrls` das imagens dos `children`; `IMAGE` → `image`, `slideUrls=[media_url]`; `VIDEO` feed → `reel`; `STORY` → `null`; licensed-audio (sem `media_url`) → `videoUrl=null`.
  - `fetchPosts({ limit, newerThan })` chama `listMedia(igUserId, { limit, since: newerThan })` e tira story.
- [ ] **Step 2:** `pnpm --filter @repo/integrations test test/official-instagram-source.test.ts test/official-instagram.test.ts` → FAIL.
- [ ] **Step 3:** implementar. `listMedia` usa `request('GET', '/<id>/media', { fields: MEDIA_FIELDS, limit: min(limit, 50), after? })` em laço até `limit`, sem `paging.next`, ou item com `timestamp < since`. `ownerHandle` vem de `IgMedia.username` se houver; a fonte recebe o handle por parâmetro opcional (`createInstagramOfficialSource(ig, igUserId, handle?)`).
- [ ] **Step 4:** testes PASS; `pnpm --filter @repo/integrations typecheck`.
- [ ] **Step 5:** commit `feat(integrations): listMedia e fonte oficial de posts do Instagram (F)`.

### Task 2: `upsertPosts` com `source`

**Files:**
- Modify: `packages/jobs/src/store/posts.ts`
- Test: `packages/jobs/test/sync.test.ts` (somar `describe('upsertPosts source official')`)

**Interfaces:**
- Produces: `upsertPosts(sql, a: { …; source?: 'apify' | 'official' })` (padrão `'apify'`).

- [ ] **Step 1: testes que falham**
  - Com `source: 'official'`: snapshot gravado com `source='official'`; post com `official_metrics_at = capturedAt`; métricas novas vencem mesmo com `official_metrics_at` recente; `views: null` mantém o valor anterior; `platform_data` antigo `{a:1}` + novo `{source:'official', ig_media_id:'x'}` → os dois.
  - Sem `source`: comportamento atual (testes existentes verdes).
- [ ] **Step 2:** `pnpm --filter @repo/jobs test test/sync.test.ts` → FAIL.
- [ ] **Step 3:** no `onConflictDoUpdate`, com `official`: `views…shares` = `keepKnownSql`, `metricsUpdatedAt` = excluded, `officialMetricsAt` = excluded, `platformData` = `post.platform_data || excluded.platform_data`; nos `values`, `officialMetricsAt: capturedAt`; snapshot com `source`.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** commit `feat(jobs): upsertPosts grava a fonte oficial (F)`.

### Task 3: `ownSourceFor` e `collectAccount` pelo oficial

**Files:**
- Create: `packages/jobs/src/connections/own-source.ts`
- Modify: `packages/jobs/src/handlers/ingest-account.ts`
- Test: `packages/jobs/test/own-source.test.ts` (novo)

**Interfaces:**
- Consumes: Task 1 (`createInstagramOfficialSource`), Task 2 (`source`), `getConnectionToken`, `reportConnectionFailure`.
- Produces: `ownSourceFor(deps: JobDeps, account: { id: string; kind: string; platform: Platform; handle: string }): Promise<OwnSource>`; `OwnSource = { kind: 'official'; connectionId: string; source: InstagramOfficialSource; ig: InstagramOfficial; igUserId: string } | { kind: 'apify' }`; `BASIC_SCOPE = 'instagram_business_basic'`.

- [ ] **Step 1: testes que falham** (conta own IG + `insertConnection` com escopos `[basic, insights]`; `fakeConnections({ ig })`)
  - `ingest de conta conectada lê o oficial`: `deps.instagram.calls.fetchPosts` vazio; posts gravados com `external_id = shortcode` das mídias; snapshot `official`; `getMediaInsights` chamado só para os novos com `['views','shares']`; `views` do post = valor da fixture.
  - `segundo sync não pede insights de post já existente`.
  - `reel sem media_url chama fetchPost do Apify uma vez e usa o vídeo dele`; `fetchPost` devolvendo outro `externalId` ou `null` → post gravado, `analyze_post` com `videoUrl: null` (Review Focus 2).
  - `erro auth no listMedia marca a conexão e coleta pelo Apify no mesmo run` (conexão `expired`/`revoked`, `fetchPosts` do Apify chamado).
  - `erro transient lança`.
  - `sem o escopo básico usa o Apify` (Review Focus 1); `sem conexão usa o Apify`; `conta rival ou LinkedIn usa o Apify`.
- [ ] **Step 2:** `pnpm --filter @repo/jobs test test/own-source.test.ts` → FAIL.
- [ ] **Step 3:** implementar `ownSourceFor` (own + instagram + `deps.connections?.instagram` + token ativo com `BASIC_SCOPE`); em `collectAccount`, ramo oficial: `fetchPosts` → enriquecer vídeos faltando → insights dos novos (consulta prévia dos `external_id` existentes; `OfficialApiError` `invalid`/`not_found` numa mídia = views nulas) → `upsertPosts(source:'official')`. `OfficialApiError` `auth`/`permission`/`rate_limited` na lista → `reportConnectionFailure` (só auth/permission) e cai no caminho Apify.
- [ ] **Step 4:** PASS + `test/ingest.test.ts test/sync.test.ts` verdes.
- [ ] **Step 5:** commit `feat(jobs): conta própria conectada coleta pelo Instagram oficial (F)`.

### Task 4: `refreshProfile` e `reanalyzePost` com o oficial

**Files:**
- Modify: `packages/jobs/src/handlers/profile.ts`, `packages/jobs/src/handlers/reanalyze-post.ts`, `packages/jobs/src/store/posts.ts` (`insertAccountSnapshot(..., source?)`)
- Test: `packages/jobs/test/own-source.test.ts` (somar)

**Interfaces:**
- Consumes: `ownSourceFor` (Task 3).

- [ ] **Step 1: testes que falham**
  - `refreshProfile conectado junta oficial e Apify`: seguidores/nome/foto do `getProfileStats`/`me`, bio/categoria/link do `fetchProfile`; snapshot `source='official'`.
  - `Apify nulo com conexão ativa não marca not_found` (status segue `active`).
  - `username novo no /me troca o handle antes do Apify` (`fetchProfile` chamado com o novo); caixa diferente não troca (Review Focus 3).
  - `reanalyzePost de post com ig_media_id usa source.fetchPost` (Apify `fetchPost` não chamado).
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar; `Profile` oficial monta `avatarSourceId` com o nome do arquivo da `profile_picture_url` (mesma regra do normalizador do Apify, `avatarSourceIdFromUrl` se existir, senão extrair o último segmento sem extensão).
- [ ] **Step 4:** PASS + `test/profile.test.ts test/sync-profile.test.ts test/reanalyze.test.ts` verdes.
- [ ] **Step 5:** commit `feat(jobs): perfil e reanálise da conta conectada pelo oficial (F)`.

### Task 5: LinkedIn pelo link no `start`, rotas e textos (jobs/core/api/MCP)

**Files:**
- Modify: `packages/jobs/src/connections/oauth-state.ts` (`h?: string`, comentário de `t`)
- Modify: `packages/core/src/actions/connections.ts`, `packages/core/src/mcp/format.ts`, `mcp/tools/{publishing,workspace,audience}.ts`, `actions/{publishing,audience}.ts`, `mcp/tools/accounts*` (descrição de `add_account`)
- Modify: `packages/jobs/src/publishing/{publish-due,publish-card}.ts` (textos)
- Modify: `apps/api/src/routes/connections.ts`
- Test: `packages/core/test/connections.test.ts`, `apps/api/test/connections.test.ts`, `packages/jobs/test/connections.test.ts` (state com `h`), `packages/core/test/workspace.test.ts`

**Interfaces:**
- Produces:
  - `prepareConnection(deps, ctx, platform, opts?: { profileUrl?: string }): Promise<{ ownAccount: { id; handle } | null; handle: string | null }>`
  - `linkOwnAccountForConnection(deps, ctx, identity, opts?: { linkedinHandle?: string | null }): Promise<{ accountId }>`
  - `signConnectionState(a: Pick<OAuthPayload,'p'|'c'|'u'|'r'|'t'> & { h?: string }, now)`
  - `get_workspace.me.profiles[].source: 'official' | 'apify'`

- [ ] **Step 1: testes que falham**
  - core: LinkedIn sem conta + `profileUrl` válido → `{ ownAccount: null, handle }`; inválido (instagram.com/x) → `invalid_handle`; sem `profileUrl` → `own_account_required`; com conta own e outro handle → `own_exists`; `linkOwnAccountForConnection` LinkedIn com `linkedinHandle` cria conta own na creator own com `display_name` do OIDC.
  - api: `start` com `profileUrl` grava `h` no state (verificar com `verifyConnectionState`); `complete` passa o `h`; `RETURN_TO` aceita `/conexoes`; callback redireciona para `/conexoes/retorno`; `invalid_handle` → 400, `own_exists` → 409.
  - jobs: state com `h` ida e volta; sem `h` continua válido.
  - core MCP: `me.profiles[].source` `official` com conexão ativa+escopo básico, senão `apify`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar; textos ("Conexões → Minhas redes") com grep `Conectar → Redes|/conectar/redes|em Conexões antes` em `packages/` e `apps/api` zerado (testes que conferem texto ajustados).
- [ ] **Step 4:** builds + `pnpm --filter @repo/core test test/connections.test.ts test/workspace.test.ts`, `pnpm --filter @repo/api test test/connections.test.ts`, `pnpm --filter @repo/jobs test test/connections.test.ts` PASS.
- [ ] **Step 5:** commit `feat(api,core): LinkedIn conecta pelo link no start; volta em /conexoes (F)`.

### Task 6: Abas-rota de Conexões, redirects e sidebar (web)

**Files:**
- Create: `apps/web/src/app/(app)/conexoes/layout.tsx`, `inspiracao/page.tsx`, `assistente/page.tsx`, `coletas/page.tsx`, `retorno/page.tsx`; `apps/web/src/components/connections/ConnectionsTabs.tsx`
- Modify: `conexoes/page.tsx` (só Minhas redes), `conectar/redes/retorno/page.tsx` (reexporta o de `/conexoes/retorno`), `next.config.ts` (redirects), `proxy.ts` (`OAUTH_RETURN_PATHS`, `?next=/conexoes`), `ConnectReturn.tsx` (destinos), `lib/queries/networks.ts` (`ReturnTo`, `isReturnTo`, default `/conexoes`), `AppSidebar.tsx` (tira `ConnectAssistantLink`), `JobIndicator.tsx`, links da seção 1.4 do spec
- Delete: `conectar/page.tsx`, `conectar/redes/page.tsx`, `components/networks/ConnectTabs.tsx`
- Test: `apps/web/test/connections/tabs.test.tsx` (novo), `test/shell/sidebar.test.tsx`, `test/shell/job-indicator.test.tsx`, `test/auth/proxy.test.ts`, `test/connections/connect-return.test.tsx`, `test/connect/connect.test.tsx`

**Interfaces:**
- Produces: `CONNECTIONS_TABS = [{ href: '/conexoes', label: 'Minhas redes' }, { href: '/conexoes/inspiracao', label: 'Inspiração' }, { href: '/conexoes/assistente', label: 'Assistente' }, { href: '/conexoes/coletas', label: 'Coletas' }]`.

- [ ] **Step 1: testes que falham:** aba ativa por `usePathname` (`/conexoes` só na raiz; `/conexoes/assistente` ativa Assistente); sidebar sem "Conectar assistente"; JobIndicator → `/conexoes/coletas`; proxy trata `/conexoes/retorno` e `/conectar/redes/retorno` com `no-referrer`; ConnectReturn sem `code` → `/conexoes?rede=…&resultado=erro`.
- [ ] **Step 2:** `pnpm --filter web test` → FAIL nos novos.
- [ ] **Step 3:** implementar (layout client com `PageHeader` "Conexões", `useActiveJobs` + `useRefreshOnJobChanges`, abas; seletor de rede só nas abas Inspiração/Coletas é o comportamento atual dos componentes).
- [ ] **Step 4:** `pnpm --filter web test` e `pnpm --filter web typecheck` PASS.
- [ ] **Step 5:** commit `feat(web): Conexões em abas; /conectar vira redirect (F)`.

### Task 7: Cartão por rede em "Minhas redes" (web)

**Files:**
- Create: `apps/web/src/components/connections/NetworkAccountCard.tsx`, `apps/web/src/lib/name-check.ts`, `apps/web/src/lib/queries/connection-result.ts` (`useConnectionResult`), `apps/web/src/components/connections/useSwapOwnAccount.ts`
- Modify: `OwnAccountSection.tsx` (cabeçalho da pessoa + dois cartões), `lib/queries/networks.ts` (`startConnection(platform, returnTo, opts?: { profileUrl?: string })`, `CONNECTION_ERRORS` com `invalid_handle`/`own_exists` e textos novos)
- Delete: `components/networks/NetworksPanel.tsx`, `NetworkCard.tsx` (+ os testes deles, substituídos)
- Test: `apps/web/test/connections/network-account-card.test.tsx`, `test/connections/name-check.test.ts`, `test/connections/connections.test.tsx` (ajuste)

**Interfaces:**
- Produces: `sameName(a: string | null, b: string | null): boolean` (null em qualquer lado → `true`); `NetworkAccountCard({ platform, available, connection, ownAccount, scheduledCount, activeJob, compact?, onChanged? })`; `useConnectionResult(): void` (toast + limpa a query).

- [ ] **Step 1: testes que falham**
  - `sameName`: "Gabriel Barbosa" × "gabriel barbosa" → true; "Gabriel Barbosa" × "Gabriél B." → true; "Ana Souza" × "Gabriel Barbosa" → false; "Jo" × "Jo" → true (iguais); `null` → true.
  - cartão Instagram: nada+disponível → botão "Conectar com Instagram" e link "Acompanhar pelo @"; indisponível → campo do @; pelo @ → selo "Limitado" + "Conectar com Instagram"; ativo → selo "Oficial", permissões, menu com Reconectar/Desconectar; vencido → "Reconectar" e "seguimos pelo @".
  - cartão LinkedIn: nada → campo do link + "Conectar LinkedIn" chama `startConnection('linkedin', '/conexoes', { profileUrl })`; link vazio → erro no campo sem chamar; nome OIDC × perfil diferentes → faixa "Confira o link".
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar reaproveitando `AccountRow`, `ConfirmDialog`, `connectionErrorMessage`, `useNetworks`, `useAvailability`, `useDisconnect`; "Ignorar" em `localStorage` com try/catch.
- [ ] **Step 4:** `pnpm --filter web test`, `typecheck` PASS.
- [ ] **Step 5:** commit `feat(web): um cartão por rede em Minhas redes (F)`.

### Task 8: E2E

**Files:**
- Modify: `apps/web/e2e/connections.spec.ts`, `publishing.spec.ts`, `mobile.spec.ts`; Create: `apps/web/e2e/conexoes-tabs.spec.ts`

- [ ] **Step 1:** testes: `/conectar` → `/conexoes/assistente` (URL do MCP visível); `/conectar/redes?returnTo=%2Fonboarding%3Fpasso%3D7` → `/conexoes?returnTo=…` (Review Focus 5); abas navegam; Inspiração e Coletas com o conteúdo de antes; Minhas redes mostra a conta do seed com "Limitado" e "Conectar com Instagram" (a disponibilidade depende das chaves da api local; sem chaves, o campo do @).
- [ ] **Step 2:** rodar só se as portas 3000/8787 (ou `E2E_API_PORT`) estiverem livres: `pnpm build && pnpm --filter web e2e e2e/conexoes-tabs.spec.ts e2e/connections.spec.ts e2e/publishing.spec.ts e2e/mobile.spec.ts` → PASS.
- [ ] **Step 3:** commit `test(web): e2e das abas de Conexões (F)`.

### Task 9: `CLAUDE.md`

- [ ] Somar a seção 13 do spec ao `CLAUDE.md` (bloco próprio) e trocar `/conectar` por `/conexoes/assistente` nas linhas que citam a tela; commit `docs: Conexões unificada no CLAUDE.md (F)`.

### Task 10: Onboarding (por último; antes, SendMessage ao coordenador)

**Files:** `apps/web/src/app/onboarding/page.tsx`, `components/onboarding/StepNetworks.tsx` (novo), `StepOwnAccount.tsx`, `StepConnections.tsx` (sai), `test/onboarding/*`, `e2e/onboarding.spec.ts`

- [ ] **Step 0:** avisar o coordenador; se G terminou, `git rebase ogabrielbarbosa/g-negocio` (resolver conflitos mantendo o de G nos passos de negócio).
- [ ] **Step 1: testes que falham:** passo 1 mostra os cartões compactos (botão "Conectar com Instagram"); a volta com `?resultado=ok` dá toast e mantém o passo; não existe mais passo de redes; `ONBOARDING_STEP` final: redes 1, inspiração 2, negócio 3, conteúdo 4, assistente 5.
- [ ] **Step 2:** FAIL. **Step 3:** implementar (`returnTo=/onboarding?passo=1`). **Step 4:** `pnpm --filter web test`, `typecheck`, e2e de onboarding se porta livre. **Step 5:** commit `feat(web): onboarding conecta as redes no passo 1 (F)`.

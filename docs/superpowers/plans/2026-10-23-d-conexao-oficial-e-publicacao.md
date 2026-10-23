# D — Conexão oficial e publicação: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A pessoa conecta Instagram e LinkedIn por OAuth oficial, sobe a mídia no card e o autor.ai publica agora ou no horário, sem nunca publicar duas vezes.

**Architecture:** O token vive cifrado (AES-256-GCM) em `platform_connection` e só `packages/jobs` o decifra. A mídia vai do navegador direto ao bucket privado `card-media` por URL assinada pela api. A publicação é uma máquina de estados no `pipeline_card`, que só o `JobsPort` (conexão privilegiada) muda; o job `publish_card` (exclusivo por card, lease e checkpoints em `publish_state`) fala com a rede por clientes HTTP em `packages/integrations/src/official/`.

**Tech Stack:** Postgres/Supabase (migrations, RLS, Storage REST), Drizzle (só descreve), pg-boss 12, Hono, `node:crypto`, Next.js 16, mediabunny 1.61.3 (compressão de vídeo no navegador via WebCodecs), vitest e Playwright.

**Spec:** `docs/superpowers/specs/2026-10-23-d-conexao-oficial-e-publicacao-design.md`, com os ajustes de `docs/superpowers/specs/2026-10-23-releitura-noe-roadmap-design.md` (seções "Alinhamento final dos contratos" e "Decisões do Gabriel sobre os specs"), que **valem sobre o spec D**.

## Global Constraints

- Worktree `/Users/gabrielbarbosa/projects/gabriel/autoria-worktrees/d-conexoes`, branch `ogabrielbarbosa/d-conexoes`. Commit por task com pathspec: `git commit -m "<msg>" -- <paths>`, mensagem terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nunca push, merge na `main` nem deploy.
- Node 22: `source ~/.nvm/nvm.sh && nvm use` antes de qualquer comando. Pacotes alterados: `pnpm turbo run build --filter=<pkg>...` antes de testar quem depende deles.
- **Banco de teste compartilhado** (creatorhub, 553xx): nunca `supabase db reset`. Aplicar cada migration nova com `docker exec -i supabase_db_creatorhub psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/<arquivo>`. Corrigir migration já aplicada = migration nova em cima. Testes não dependem de tabela vazia nem apagam dados globais (filtram pelas próprias companies; limpam só os usuários que criaram).
- Migrations na faixa `202610240004xx`, todas **só somam**.
- `job_kind_check` (e `jobKinds` do Drizzle) com a lista única: `'ingest_account', 'sync_account', 'analyze_url', 'sync_reddit', 'reanalyze_post', 'sync_profile', 'research_day', 'voice_guide', 'publish_card', 'collect_comments', 'render_carousel'`.
- **Mídia até 50 MB** (Supabase Free): bucket `file_size_limit = 52428800`; `MEDIA_LIMITS` vídeo ≤ 50 MB e PDF ≤ 50 MB (vale sobre os 300/100 MB do spec); imagem ≤ 8 MB. Vídeo maior é comprimido **no navegador** (mediabunny); sem ffmpeg no servidor.
- Meta, LinkedIn, Apify, Gemini e o Storage da nuvem **nunca** são chamados em teste: `fetch` injetado e fakes com fixtures em `packages/integrations/fixtures/official/`.
- Token nunca em log, payload de fila, `job.error`, `last_error`, `publish_error` nem resposta HTTP. Todo texto de erro externo passa por `redactSecrets`.
- Env novas só na api: `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI`, `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `LINKEDIN_REDIRECT_URI`, `CONNECTION_ENCRYPTION_KEY` (32 bytes base64), `CONNECTION_ENCRYPTION_KEY_PREVIOUS` (opcional). Sem elas a api sobe e as conexões respondem `503 not_configured`.
- Arquivos compartilhados (`packages/core/src/mcp/index.ts`, `prompts.ts`, `packages/jobs/src/{queues,boss,config}.ts`, `packages/db/src/schema/domain.ts`, `CLAUDE.md`): acrescentar **no bloco de D** (comentário `// D — conexão oficial e publicação`), nunca reordenar.
- Nomes do contrato (B, C2, E consomem): exatamente os da seção 12 do spec D e do alinhamento do roadmap — `getConnectionToken`, `reportConnectionFailure`, `configureConnectionKeys`, `ConnectionToken`, `ConnectionKeyError`, `CARD_MEDIA_BUCKET`, `CardMediaStore`, `createCardMediaStore`, `cardMediaPath`, `storeCardMedia`, `JobDeps.connections`, `JobDeps.cardMedia`, `createInstagramOfficial` (`listRecentMedia`, `request`), `createLinkedInOfficial`, `createInstagramOAuth`, `createLinkedInOAuth`, `OfficialApiError`, `INSTAGRAM_SCOPES`, `LINKEDIN_SCOPES`, `IG_GRAPH_VERSION`, `LINKEDIN_API_VERSION`, `@repo/db/publishing` (`CARD_MEDIA_RULES`, `MEDIA_LIMITS`, `composePublishText`, `checkPublishable`, `PUBLISH_TEXT_MAX`), view `platform_connection_public`, rota `/conectar/redes`, `returnTo`.
- Next.js 16: antes de escrever código do web, ler `apps/web/node_modules/next/dist/docs/` (App Router; `src/proxy.ts`, não `middleware.ts`).
- Textos para a pessoa em português do Brasil.

## Review Focus

1. **Callback do OAuth chamado duas vezes** (voltar/recarregar a página): o segundo hit acha o cookie já apagado e cai em `state_invalid` **sem** chamar `exchangeCode` nem tocar a conexão boa gravada no primeiro. Teste na Task 8.
2. **Duas companies conectadas à mesma conta do Instagram** (mentoria): o limite de 50 em 24 h conta as publicações do autor.ai **por `external_user_id`**, somando as companies. Teste na Task 17.
3. **Legenda com emoji:** o limite de 2 200 (Instagram) e 3 000 (LinkedIn) conta code points (`[...text].length`), não unidades UTF-16; 2 200 emojis passam, 2 201 não. Teste na Task 11.
4. **Imagem que o navegador não decodifica** (HEIC do iPhone num card do Instagram) ou **vídeo que continua acima de 50 MB depois de comprimir / navegador sem WebCodecs:** o editor mostra o motivo no arquivo e não chama a api. Teste na Task 14.
5. **Upload que falha no meio** (PUT no Storage com erro de rede): a linha `pending` é apagada pelo editor (DELETE), para não ocupar a vaga da regra de quantidade; e o core conta `pending` com menos de 24 h na quantidade. Testes nas Tasks 13 e 14.

---

## Mapa de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `supabase/migrations/20261024000400_conexoes.sql` | `platform_connection`, view, grants, policies |
| `supabase/migrations/20261024000401_card_media.sql` | `card_media`, `card_media_trash`, trigger, bucket, policy do Storage |
| `supabase/migrations/20261024000402_publicacao.sql` | enum, colunas de publicação, `job_kind_check` |
| `supabase/migrations/20261024000403_week_quota_publicado.sql` | `week_quota` conta `published_at` primeiro (se a função de B existir) |
| `packages/db/src/schema/domain.ts` (bloco D) | Drizzle das tabelas/colunas novas; `jobKinds` completo |
| `packages/db/src/publishing.ts` (subpath `@repo/db/publishing`) | regras puras de mídia e texto |
| `packages/integrations/src/official/{errors,instagram,linkedin}.ts` | clientes HTTP oficiais |
| `packages/jobs/src/connections/{crypto,oauth-state,store,complete,refresh}.ts` | cifra, ticket/state, conexões, renovação |
| `packages/jobs/src/card-media.ts`, `handlers/card-media-cleanup.ts` | Storage da mídia, limpeza |
| `packages/jobs/src/publishing/{transitions,instagram,linkedin,publish-card,publish-due,link}.ts` | máquina de estados e publicadores |
| `packages/core/src/actions/{connections,card-media,publishing}.ts` | casos de uso |
| `packages/core/src/mcp/tools/publishing.ts` | 4 tools |
| `apps/api/src/routes/{connections,card-media,publishing}.ts`, `src/signed-request.ts` | transporte |
| `apps/web/src/app/(app)/conectar/redes/page.tsx`, `src/components/networks/*`, `src/components/pipeline/{MediaSection,PublishBlock}.tsx`, `src/lib/media/{prepare,compress}.ts` | telas |

---

# Marco 1 — Cifra, conexões e OAuth

### Task 1: Tabela `platform_connection` e view pública

**Files:**
- Create: `supabase/migrations/20261024000400_conexoes.sql`
- Modify: `packages/db/src/schema/domain.ts` (bloco D: `platformConnection`)
- Test: `packages/db/test/conexoes.test.ts`

**Interfaces:**
- Produces: tabela e view exatamente como §2.1/§2.2 do spec; Drizzle `schema.platformConnection`.

- [ ] **Step 1: Escrever os testes** (usuários via `createTestUser`, linhas inseridas com `adminSql`, leitura com `asAuthenticated` e `withUser`):
  - `authenticated não lê token_ciphertext`: `select token_ciphertext from platform_connection` → rejeita com `/permission denied/`; `select *` idem.
  - `app_user não lê segredo nem escreve`: via `withUser`, `select token_key_id` rejeita; `insert`/`update set status='revoked'`/`delete` rejeitam com `/permission denied/`.
  - `colunas sem segredo e RLS`: usuário A lê `id, status` da própria conexão (1 linha) e 0 da company B.
  - `view calcula status e flags`: linha `active` com `expires_at = now() - 1 min` → view `status = 'expired'`, `can_publish = false`; `active`, `expires_at = now() + 3 days`, `scopes` com `instagram_business_content_publish` e `instagram_business_manage_insights` → `expiring_soon = true`, `can_publish = true`, `can_read_insights = true`, `can_manage_comments = false`; LinkedIn com `w_member_social` → `can_publish = true`; `connected_by_name` = `profile.name`.
  - `cascade da conta própria`: apagar a `account` apaga a conexão.
  - `fora do realtime`: `select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='platform_connection'` → 0 linhas.
- [ ] **Step 2:** `pnpm --filter @repo/db test test/conexoes.test.ts` → FAIL (relação não existe).
- [ ] **Step 3: Migration** com as colunas, constraints (`unique (company_id, platform)`, `unique (company_id, id)`, FK `(company_id, account_id)` cascade, check de `status` e `revoked_reason`), índices `(status, expires_at)` e `(platform, app_scoped_user_id)`, trigger `updated_at` no padrão das outras tabelas, os grants literais do spec §2.1, a view `security_invoker = true` com as colunas do §2.2 (`expiring_soon` usa `interval '7 days'`; `can_*` exigem `status='active' and (expires_at is null or expires_at > now())` e o escopo com `= any(scopes)`), `grant select` da view para `authenticated, app_user`. Aplicar com `docker exec -i supabase_db_creatorhub psql ... < supabase/migrations/20261024000400_conexoes.sql`.
- [ ] **Step 4: Drizzle** `platformConnection` no bloco D de `domain.ts` (todas as colunas; a view não entra no Drizzle).
- [ ] **Step 5:** `pnpm --filter @repo/db test test/conexoes.test.ts test/drift.test.ts` → PASS (ver nota do drift na pergunta ao coordenador).
- [ ] **Step 6: Commit** `feat(db): platform_connection e view pública (D)` com pathspec dos três arquivos.

### Task 2: Erro comum e redação de segredos (`official/errors.ts`)

**Files:**
- Create: `packages/integrations/src/official/errors.ts`
- Modify: `packages/integrations/src/index.ts`
- Test: `packages/integrations/test/official-errors.test.ts`

**Interfaces:**
- Produces: `OfficialErrorKind`, `class OfficialApiError` (campos do §4.1), `redactSecrets(text: string): string`, `instagramError(status: number, body: unknown): OfficialApiError`, `linkedinError(status: number, body: unknown): OfficialApiError`, `networkError(platform, err): OfficialApiError` (`transient`).

- [ ] **Step 1: Testes:** `redactSecrets('…access_token=abc&client_secret=xyz&code=123 Bearer tok.en')` não contém `abc`, `xyz`, `123`, `tok.en` (vira `access_token=[redacted]` etc.); mapa Instagram: `{error:{code:190,error_subcode:463}}` → `kind 'auth'`, `subcode '463'`; `190/460` → `auth`; `10` e `200` → `permission`; `4`, `17`, `32`, `613`, `9` e `{code:9007,error_subcode:2207042}` → `rate_limited`; `100` e `{code:36003,error_subcode:2207026}` → `invalid`; `1`, `2`, HTTP 500 → `transient`. LinkedIn 401/403/404/429/400/422/409/503 → `auth/permission/not_found/rate_limited/invalid/invalid/transient/transient`, `code` = `serviceErrorCode` ou `code`. `userMessage` passa por `redactSecrets`. `JSON.stringify(err)` e `err.message` não contêm o token de nenhuma fixture.
- [ ] **Step 2:** `pnpm --filter @repo/integrations test test/official-errors.test.ts` → FAIL.
- [ ] **Step 3:** Implementar; `OfficialApiError` nunca guarda URL nem corpo da requisição; `message` = `${platform} ${status} ${kind}${code ? ' ' + code : ''}`.
- [ ] **Step 4:** Rodar → PASS. **Step 5: Commit** `feat(integrations): OfficialApiError e redactSecrets`.

### Task 3: Cliente oficial do Instagram (OAuth + Graph)

**Files:**
- Create: `packages/integrations/src/official/instagram.ts`, fixtures `packages/integrations/fixtures/official/ig-*.json` (lista do §10 do spec)
- Modify: `packages/integrations/src/index.ts`
- Test: `packages/integrations/test/official-instagram.test.ts`

**Interfaces:**
- Consumes: `instagramError`, `networkError` (Task 2).
- Produces: exatamente o bloco de tipos do §4.2 (`IG_GRAPH_VERSION = 'v24.0'`, `INSTAGRAM_SCOPES`, `INSTAGRAM_PUBLISH_SCOPE`, `InstagramOAuth`, `createInstagramOAuth`, `IgIdentity`, `IgContainerStatus`, `IgContainerInput`, `IgMedia`, `InstagramOfficial`, `createInstagramOfficial(token, opts?)`). O arquivo termina com os comentários `// C2 — insights (acrescentar aqui)` e `// E — comentários (acrescentar aqui)`.

- [ ] **Step 1: Testes** com fetch falso que grava `{method, url, body}` e responde fixture:
  - `authorizeUrl` → host `www.instagram.com/oauth/authorize`, `scope` = os 4 escopos separados por vírgula, `response_type=code`, `enable_fb_login=false`, `state` igual ao passado.
  - `exchangeCode('abc#_')` faz `POST https://api.instagram.com/oauth/access_token` com form `code=abc` (sem `#_`), `grant_type=authorization_code`, `client_id`, `client_secret`, `redirect_uri`; devolve `appScopedUserId` e `permissions` da fixture.
  - `exchangeLongLived` → `GET graph.instagram.com/access_token?grant_type=ig_exchange_token`; `refresh` → `GET .../refresh_access_token?grant_type=ig_refresh_token`.
  - `me()` → `GET https://graph.instagram.com/v24.0/me?fields=user_id,username,name,account_type,profile_picture_url&access_token=…`.
  - `createContainer(reel)` → `POST /<IG_ID>/media` com `media_type=REELS`, `video_url`, `caption`, `share_to_feed=true`, `cover_url` só quando passado; `carousel_image` → `is_carousel_item=true`, `image_url`; `carousel` → `media_type=CAROUSEL`, `children=a,b`.
  - `getContainer` lê `status_code` e `status` das 5 fixtures `ig-container-status-*`; `publishContainer` → `POST /<IG_ID>/media_publish creation_id=…`; `getMedia`/`listRecentMedia(25)` mapeiam `shortcode`, `permalink`, `timestamp` (Date), `media_product_type`; `getPublishingLimit` → `{used, total}` de `quota_usage` e `config.quota_total`.
  - `request('GET','/x',{a:1})` acrescenta `access_token`; erro `ig-error-190-463.json` vira `OfficialApiError kind 'auth'`; falha de rede → `transient`; nenhuma mensagem de erro contém o token `IGQ-fixture-token`.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar (form-urlencoded nos POST; token por `access_token`, como a doc). **Step 4:** Rodar → PASS.
- [ ] **Step 5: Commit** `feat(integrations): cliente oficial do Instagram`.

### Task 4: Cliente oficial do LinkedIn (OAuth + Posts API, com rota `ugc`)

**Files:**
- Create: `packages/integrations/src/official/linkedin.ts`, fixtures `li-*.json` (lista do §10)
- Modify: `packages/integrations/src/index.ts`
- Test: `packages/integrations/test/official-linkedin.test.ts`

**Interfaces:**
- Produces: bloco do §4.3 (`LINKEDIN_API_VERSION = '202610'`, `LINKEDIN_SCOPES`, `LinkedInOAuth`, `createLinkedInOAuth`, `LiIdentity`, `UploadSource`, `LiAssetStatus`, `LiPostInput`, `LinkedInOfficial`, `createLinkedInOfficial(token, opts?: { fetch?; baseUrl?; api?: 'rest' | 'ugc' })`) e `escapeLittleText(text: string): string`.

- [ ] **Step 1: Testes:**
  - `authorizeUrl` com `scope=openid profile email w_member_social` (espaço codificado) e `state`; `exchangeCode` → `POST https://www.linkedin.com/oauth/v2/accessToken` form; devolve `scopes` (split por vírgula/espaço), `refreshToken: null` sem refresh na fixture.
  - `me()` → `GET https://api.linkedin.com/v2/userinfo` com `Authorization: Bearer`; `personUrn = 'urn:li:person:<sub>'`.
  - Toda chamada `/rest/*` leva `LinkedIn-Version: 202610` e `X-Restli-Protocol-Version: 2.0.0`.
  - `uploadImage` → `POST /rest/images?action=initializeUpload` e `PUT` no `uploadUrl` com os bytes; devolve `urn:li:image:…`.
  - `uploadVideo` com `UploadSource` de 9 MB e `uploadInstructions` de 3 partes: 3 `PUT`, `open` chamado com os ranges `firstByte..lastByte`, `finalizeUpload` com `uploadedPartIds` = os 3 `ETag` na ordem.
  - `uploadDocument` → `/rest/documents?action=initializeUpload` + `PUT`.
  - `getAssetStatus('urn:li:video:1')` → `GET /rest/videos/urn%3Ali%3Avideo%3A1`, lê `status`.
  - `createPost` text → corpo com `author`, `commentary` escapado, `visibility:'PUBLIC'`, `distribution` do spec, `lifecycleState:'PUBLISHED'`, `isReshareDisabledByAuthor:false`; devolve `postUrn` do header `x-restli-id`. multiImage com 2 imagens; media com `title`.
  - `escapeLittleText('a (b) @c #d *e*')` → `'a \\(b\\) \\@c #d \\*e\\*'`.
  - `api: 'ugc'`: `createPost` text → `POST /v2/ugcPosts`; `uploadImage` → `/v2/assets?action=registerUpload`; `uploadDocument` lança `OfficialApiError` `invalid` com `code 'document_unavailable'`.
  - 401 (`li-error-401.json`) → `auth`; nenhum erro contém o token da fixture.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(integrations): cliente oficial do LinkedIn`.

### Task 5: Cifra e ticket/state assinados

**Files:**
- Create: `packages/jobs/src/connections/crypto.ts`, `packages/jobs/src/connections/oauth-state.ts`
- Modify: `packages/jobs/src/index.ts`
- Test: `packages/jobs/test/connection-crypto.test.ts`

**Interfaces:**
- Produces:
  - `configureConnectionKeys(k: { current: string; previous?: string }): void` (base64 que não decodifica para 32 bytes → `throw new Error('CONNECTION_ENCRYPTION_KEY precisa de 32 bytes em base64')`); `resetConnectionKeys()` só para teste (não exportado no index).
  - `class ConnectionKeyError extends Error { readonly code: 'not_configured' | 'decrypt_failed' }`.
  - `encryptToken(plain: string, aad: TokenAad): { ciphertext: string; keyId: string }`, `decryptToken(ciphertext: string, aad: TokenAad): string`, `currentKeyId(): string`, `type TokenAad = { companyId: string; platform: Platform; slot: 'access' | 'refresh' }`. Formato `v1.<keyId>.<iv>.<ct>.<tag>` base64url; `keyId` = 8 primeiros hex do SHA-256 da chave; AAD `platform_connection:<companyId>:<platform>:<slot>`.
  - `type OAuthPayload = { v: 1; kind: 'ticket' | 'state'; p: Platform; c: string; u: string; n: string; r: string; t: '/conectar/redes' | '/onboarding'; exp: number }`; `signConnectionTicket(a: Omit<OAuthPayload,'v'|'kind'|'n'|'exp'>, now: Date): string` (gera `n` de 16 bytes, `exp` +120 s); `verifyConnectionTicket(token, platform, now): OAuthPayload` ; `signConnectionState(ticket: OAuthPayload, now): string` (`kind:'state'`, `exp` +600 s); `verifyConnectionState(token, platform, cookieNonce: string | undefined, now): OAuthPayload`. HMAC-SHA256 com chave `hkdfSync('sha256', currentKey, '', 'autor.ai oauth v1', 32)`; falha → `class OAuthStateError extends Error { code: 'state_invalid' }`.
- [ ] **Step 1: Testes** (os do §10 "Cifra"): ida e volta; duas cifras do mesmo texto diferem; AAD de outra company ou `slot:'refresh'` falha com `decrypt_failed`; tag, IV ou ciphertext adulterados (troca 1 char) falham; com `previous` configurada, ciphertext da chave anterior decifra e `encryptToken` usa o `keyId` atual; `keyId` desconhecido → `decrypt_failed`; chave de 16 bytes recusada; sem configurar → `not_configured`. Ticket: válido; vencido (now +121 s); assinatura trocada; plataforma trocada; ticket usado como state (`kind`); state com cookie diferente de `n` ou ausente → `state_invalid`; comparação por `timingSafeEqual`.
- [ ] **Step 2:** `pnpm --filter @repo/jobs test test/connection-crypto.test.ts` → FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(jobs): cifra AES-256-GCM e state assinado do OAuth`.

### Task 6: Store de conexões (`completeConnection`, `getConnectionToken`, `reportConnectionFailure`, `disconnect*`)

**Files:**
- Create: `packages/jobs/src/connections/store.ts`, `packages/jobs/src/connections/complete.ts`
- Modify: `packages/jobs/src/deps.ts` (`JobDeps.connections?: ConnectionDeps`), `packages/jobs/src/index.ts`
- Create: `packages/jobs/test/fakes-official.ts` (`fakeInstagramOAuth`, `fakeInstagramOfficial`, `fakeLinkedInOAuth`, `fakeLinkedInOfficial`: gravam `calls: {method: string; args: unknown[]}[]`, respostas configuráveis por método, padrão a partir das fixtures oficiais)
- Test: `packages/jobs/test/connections.test.ts`

**Interfaces:**
- Consumes: Task 5 (`encryptToken`/`decryptToken`), Tasks 3–4 (tipos).
- Produces: as assinaturas do §5.1 do spec (`ConnectionToken`, `getConnectionToken`, `reportConnectionFailure`, `ConnectionIdentity`, `ConnectionDeps`, `ConnectionFlowError`, `completeConnection`, `disconnectConnection`), mais `disconnectByAppScopedUser(sql, a: { appScopedUserId: string; reason: 'provider' | 'data_deletion' }): Promise<{ disconnected: number }>` (para o deauthorize; com `data_deletion` também zera `username`/`display_name`).
- [ ] **Step 1: Testes** (companies próprias; `configureConnectionKeys` com chave de teste fixa):
  - `completeConnection Instagram cria a conexão`: OAuth falso (`permissions` com os 4), `me()` `BUSINESS`; `resolveAccount` recebe `{platform:'instagram', username:'ogabarbosa', externalUserId, appScopedUserId, …}` e devolve a conta; linha `active`, `scopes` = permissões, `token_ciphertext` começa com `v1.` e **não contém** o token, `expires_at = now + expiresIn`, `connected_by = userId`, `origin='web'`, `origin_detail='instagram_oauth'`.
  - Reconectar a mesma company/rede faz upsert (1 linha), zera `last_error`, `revoked_*`, volta a `active`.
  - `accountType 'PERSONAL'` → `ConnectionFlowError('not_professional')` e nenhuma linha; `exchangeCode` lançando → `exchange_failed`; `deps.instagram` ausente → `not_configured`.
  - Sem `instagram_business_content_publish` → grava mesmo assim (view `can_publish = false`).
  - LinkedIn: `exchangeCode` → `me()`; `externalUserId = sub`, `username = null`, `display_name` do userinfo; refresh token cifrado com `slot:'refresh'` quando vier.
  - `getConnectionToken` devolve o token decifrado; `null` sem conexão, com `status='revoked'`, e com `expires_at` passado (e aí grava `status='expired'`).
  - `reportConnectionFailure` com `OfficialApiError auth subcode 460` → `revoked`, `revoked_reason='provider'`; `463` → `expired`; `transient` → só `last_error` (redigido), status continua `active`; erro qualquer não lança.
  - `disconnectConnection` → `status='revoked'`, `revoked_reason='user'`, `token_ciphertext`/`refresh_token_ciphertext`/`token_key_id` nulos; segunda chamada → `{disconnected:false}`.
  - `disconnectByAppScopedUser` revoga as linhas daquele id em duas companies.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar com SQL cru na conexão privilegiada (`deps.sql`); upsert `on conflict (company_id, platform)`. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(jobs): conexões oficiais com token cifrado`.

### Task 7: Core — códigos novos e ações de conexão

**Files:**
- Modify: `packages/core/src/actions/deps.ts` (códigos `not_connected`, `not_publishable`, `account_mismatch`, `own_account_required`; `JobsPort.disconnectPlatform`), `packages/core/src/mcp/format.ts` (`ToolErrorCode` e `GUIDANCE` dos 4 códigos), `apps/api/src/http.ts` (`STATUS`: 409, 400, 409, 409), `packages/core/src/index.ts`
- Create: `packages/core/src/actions/connections.ts`
- Modify: `packages/jobs/src/enqueue.ts` (`createJobsPort` ganha `disconnectPlatform`)
- Test: `packages/core/test/connections.test.ts`

**Interfaces:**
- Produces:
  - `type ConnectionIdentityInput = { platform: Platform; username: string | null; displayName: string | null }` (forma estrutural compatível com `ConnectionIdentity` do jobs).
  - `prepareConnection(deps, ctx, platform): Promise<{ ownAccount: { id: string; handle: string } | null }>`
  - `linkOwnAccountForConnection(deps, ctx, identity: ConnectionIdentityInput): Promise<{ accountId: string }>`
  - `disconnectPlatform(deps, ctx, platform): Promise<{ disconnected: boolean; scheduledCards: number }>` (nesta task `scheduledCards` é sempre `0`, porque a coluna ainda não existe; a Task 20 troca pela contagem de `publish_status='scheduled'` da rede).
  - `JobsPort.disconnectPlatform(a: { companyId: string; platform: Platform } & JobOrigin): Promise<{ disconnected: boolean }>`.
- [ ] **Step 1: Testes:** LinkedIn sem conta própria → `prepareConnection` lança `own_account_required`; com conta → `ownAccount.handle`. `linkOwnAccountForConnection` Instagram: conta própria `@OgaBarbosa` e identidade `ogabarbosa` → mesma conta; `@outra` → `account_mismatch` com detail contendo `@ogabarbosa` e `@outra`; sem conta própria → cria `own` (creator `own` criado se faltar) e chama `jobs.enqueueIngest` 1 vez (JobsPort falso). LinkedIn → id da conta própria. Superadmin agindo em company alheia funciona (ctx `actingAsAdmin`). `disconnectPlatform` chama o port com `companyId` do ctx.
- [ ] **Step 2:** `pnpm --filter @repo/core test test/connections.test.ts` → FAIL. **Step 3:** Implementar (leituras via `withUser`; criação via `addAccount(deps, ctx, { input: username, kind: 'own' })`). **Step 4:** PASS; `pnpm typecheck` (o `createJobsPort` tem de bater com o novo `JobsPort` em `apps/api` e `apps/mcp`).
- [ ] **Step 5: Commit** `feat(core): ações de conexão e códigos de erro de publicação`.

### Task 8: API — env e rotas de conexão (OAuth, deauthorize, data deletion)

**Files:**
- Modify: `apps/api/src/env.ts`, `apps/api/src/app.ts` (`AppDeps.connections?: ConnectionDeps & { redirectUris: Partial<Record<Platform, string>> }`; `except` libera `/v1/connections/*/authorize`, `/v1/connections/*/callback`, `/v1/connections/instagram/deauthorize`, `/v1/connections/instagram/data-deletion`), `apps/api/src/server.ts`, `.env.example`
- Create: `apps/api/src/routes/connections.ts`, `apps/api/src/signed-request.ts`
- Test: `apps/api/test/connections.test.ts`, `apps/api/test/env.test.ts` (casos novos)

**Interfaces:**
- Consumes: Tasks 5–7.
- Produces: `connectionsConfigured(env): { instagram: boolean; linkedin: boolean }` (as três da rede **e** a chave); `parseSignedRequest(signed: string, appSecret: string): { user_id: string } | null`; rotas do §8 de conexão; constantes `OAUTH_COOKIE = 'autorai_oauth'`, `RETURN_TO = ['/conectar/redes', '/onboarding'] as const`. O `authorizeUrl` absoluto usa a origem do redirect da própria rede (`new URL(META_REDIRECT_URI).origin` / `LINKEDIN_REDIRECT_URI`), que por definição aponta para esta api: nenhuma env nova além das do roadmap.
- [ ] **Step 1: Testes** (padrão de `apps/api/test/pipeline.test.ts`: signUp na stack local; `ConnectionDeps` com um fake mínimo de OAuth/cliente em `apps/api/test/helpers/official-fakes.ts`, porque a api não importa os testes do `@repo/jobs`):
  - env: `CONNECTION_ENCRYPTION_KEY` com 16 bytes → `envSchema.parse` falha com a mensagem dos 32 bytes; sem as `META_*` → `connectionsConfigured().instagram === false`.
  - `GET /v1/connections/availability` → `{instagram, linkedin, media}`.
  - `POST /start` sem JWT → 401; rede não configurada → 503 `not_configured`; LinkedIn sem conta própria → 409 `own_account_required`; feliz → 201 `{ authorizeUrl }` começando com `<origem do META_REDIRECT_URI>/v1/connections/instagram/authorize?ticket=`; `returnTo:'/qualquer'` → 400 `invalid_body`; `Origin` fora de `WEB_ORIGIN` → ticket com a primeira origem.
  - `GET /authorize?ticket=` → 302 para `https://www.instagram.com/oauth/authorize…&state=…` e `Set-Cookie: autorai_oauth=<n>; HttpOnly; SameSite=Lax; Path=/v1/connections; Max-Age=600` (sem `Secure` em localhost); ticket vencido → 302 para `<web>/conectar/redes?rede=instagram&resultado=erro&motivo=state_invalid`.
  - `GET /callback` sem cookie, state vencido, ou state de `linkedin` na rota `instagram` → 302 `motivo=state_invalid` e `exchangeCode` **não** chamado; `?error=access_denied` → `motivo=access_denied`; feliz → 302 `<web>/conectar/redes?rede=instagram&resultado=ok`, cookie apagado (`Max-Age=0`), linha `active`; com `t:'/onboarding'` → volta para `/onboarding?rede=…`; identidade com outro @ → `motivo=account_mismatch`; usuário removido da company → `motivo=forbidden`.
  - **Review Focus 1:** repetir a mesma URL de callback depois do sucesso (sem o cookie, que foi apagado) → `state_invalid`, `exchangeCode` chamado 1 vez no total, conexão continua `active` com o mesmo `connected_at`.
  - `DELETE /v1/connections/instagram` → 200 `{disconnected:true, scheduledCards:0}`.
  - `POST /instagram/deauthorize` com `signed_request` de assinatura errada → 400; válido → 200 e conexões com aquele `app_scoped_user_id` `revoked`/`provider`; `data-deletion` → 200 `{ url: '<web>/conectar/redes', confirmation_code }` e `username` nulo.
  - Spy em `console.log/error`: nenhuma chamada contém o `code` nem o token das fixtures.
- [ ] **Step 2:** `pnpm --filter @repo/api test test/connections.test.ts test/env.test.ts` → FAIL.
- [ ] **Step 3:** Implementar. No callback: `verifyConnectionState` → `resolveRequestContext(sql, { userId: s.u, requestedCompanyId: s.c, action: 'connect_<p>', origin: 'web', originDetail: '<p>_oauth' })` (`ContextError` → `forbidden`) → `completeConnection(deps.connections, { …, resolveAccount: (id) => linkOwnAccountForConnection(actions, ctx, id) })`; `ActionError`/`ConnectionFlowError` → `motivo=<code>`; outro erro → `console.error(redactSecrets(String(err)))` e `motivo=internal`. `server.ts`: com a chave configurada, `configureConnectionKeys` e `ConnectionDeps` com `createInstagramOAuth`/`createLinkedInOAuth` e clientes reais.
- [ ] **Step 4:** PASS; `pnpm typecheck`.
- [ ] **Step 5: Commit** `feat(api): OAuth do Instagram e do LinkedIn em /v1/connections`.

### Task 9: Rotina `refresh_connections`

**Files:**
- Create: `packages/jobs/src/connections/refresh.ts`
- Modify: `packages/jobs/src/queues.ts`, `config.ts`, `boss.ts` (bloco D), `packages/jobs/src/index.ts`
- Test: `packages/jobs/test/refresh-connections.test.ts`

**Interfaces:**
- Produces: `refreshConnections(deps: Pick<JobDeps, 'sql' | 'now' | 'connections'>, scope?: { companyIds?: string[] }): Promise<{ refreshed: Record<Platform, number>; expired: number; failed: number; reencrypted: number; oldKeyLeft: number }>` (`scope` só para os testes não mexerem em linhas de outros agentes); constantes `REFRESH_CONNECTIONS_CRON = '0 3 * * *'`, `IG_REFRESH_BEFORE_DAYS = 15`, `EXPIRING_SOON_DAYS = 7`; fila `refresh_connections`.
- [ ] **Step 1: Testes:** Instagram vencendo em 10 dias, `last_refreshed_at` há 2 dias → `oauth.refresh` chamado, novo ciphertext, `expires_at` novo, `last_refreshed_at = now`; vencendo em 30 dias → não chama; refresh há 1 h → não chama; `refresh` com `auth 190/460` → `revoked`; `transient` → `last_error` e continua `active`; `active` com `expires_at` passado → `expired`; LinkedIn com refresh token válido vencendo em 10 dias → `refresh`; LinkedIn sem refresh token → intocado; linha cifrada com a chave anterior → recifrada com `token_key_id` atual (`reencrypted: 1`, `oldKeyLeft: 0`). `console.log` chamado só com contagens (nenhum token).
- [ ] **Step 2:** FAIL. **Step 3:** Implementar; registrar o worker e o cron só quando `deps.connections` existe (`scheduleCrons(boss, deps?)` ganha o parâmetro opcional; sem ele, nada de D é agendado). **Step 4:** PASS + `pnpm --filter @repo/jobs test test/boss.test.ts`.
- [ ] **Step 5: Commit** `feat(jobs): rotina refresh_connections`.

---

# Marco 2 — Mídia do card

### Task 10: Tabela `card_media`, lixeira e bucket privado

**Files:**
- Create: `supabase/migrations/20261024000401_card_media.sql`
- Modify: `packages/db/src/schema/domain.ts` (bloco D: `cardMediaKind`, `cardMedia`, `cardMediaTrash`)
- Test: `packages/db/test/card-media.test.ts`

**Interfaces:**
- Produces: §2.3/§2.4 do spec com **`file_size_limit = 52428800`** (50 MB).
- [ ] **Step 1: Testes:** `app_user` insere `card_media` na própria company com `created_by` = ele e não na company B (RLS); `authenticated` não insere; `app_user` atualiza `status` e `position`, não `path` (permission denied); `mime 'image/webp'` viola o check; `bytes = 0` viola; apagar o card (cascade) põe o `path` em `card_media_trash`; `authenticated`/`app_user` não leem `card_media_trash`; bucket existe com `public = false`, `file_size_limit = 52428800` e os 5 mimes; policy do Storage: objeto `storage.objects` com `name = '<companyB>/x/y.jpg'` inserido por `adminSql` não aparece para o usuário A (`asAuthenticated` em `storage.objects`), e o de `<companyA>/…` aparece.
- [ ] **Step 2:** FAIL. **Step 3:** Migration (trigger `security definer`, `set search_path = ''`, `revoke execute` da função de `public`); aplicar com `docker exec …`. Drizzle no bloco D.
- [ ] **Step 4:** `pnpm --filter @repo/db test test/card-media.test.ts test/drift.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(db): card_media, lixeira e bucket card-media`.

### Task 11: Regras puras `@repo/db/publishing`

**Files:**
- Create: `packages/db/src/publishing.ts`
- Modify: `packages/db/package.json` (export `./publishing`), `apps/web/package.json` (`@repo/db` para `dependencies`)
- Test: `packages/db/test/publishing.test.ts`

**Interfaces:**
- Produces (sem importar `postgres` nem `drizzle`):
  - `type MediaKind = 'video' | 'image' | 'document'`; `type MediaRule = Record<MediaKind, [number, number]>`; `CARD_MEDIA_RULES` com os limites do §2.6 (formatos ausentes = `[0,0]` em tudo; `text` não aceita mídia).
  - `MEDIA_LIMITS = { video: { maxBytes: 52_428_800, mimes: { instagram: ['video/mp4','video/quicktime'], linkedin: ['video/mp4'] }, igReelSeconds: [3, 900] }, image: { maxBytes: 8_388_608, mimes: { instagram: ['image/jpeg'], linkedin: ['image/jpeg','image/png'] } }, document: { maxBytes: 52_428_800, mimes: { instagram: [], linkedin: ['application/pdf'] } } }`.
  - `PUBLISH_TEXT_MAX = { instagram: { chars: 2200, hashtags: 30 }, linkedin: { chars: 3000 } }`.
  - `composePublishText(platform: 'instagram' | 'linkedin', format: string, content: Record<string, unknown>): string`.
  - `type PublishMedia = { kind: MediaKind; mime: string; bytes: number; durationSeconds: number | null; status: 'pending' | 'ready' }`; `checkPublishable(card: { platform; format; content; title }, media: PublishMedia[], platform?): { ok: boolean; problems: string[]; warnings: string[] }` (conta só `ready`).
  - `textLength(text: string): number` = `[...text].length`.
  - `mediaRuleProblem(platform, format, existing: {kind}[], next: {kind; mime; bytes; durationSeconds?}): string | null` (usado pelo core no upload).
- [ ] **Step 1: Testes:** reel com 1 vídeo `ready` → ok; reel sem vídeo → problema `'o reel precisa de 1 vídeo'`; reel com vídeo `pending` → problema; reel com 1 vídeo + 1 imagem (capa) → ok; carrossel com 1 imagem → `'o carrossel precisa de 2 a 20 imagens'`; LinkedIn `text` sem mídia → ok e com imagem → problema; `document` sem PDF → problema; legenda vazia → aviso `'legenda vazia'`; `composePublishText('linkedin','text',{hook:'H',body:'B',cta:'C',hashtags:['ia','#dev']})` → `'H\n\nB\n\nC\n\n#ia #dev'`; reel → `caption`. **Review Focus 3:** legenda com 2 200 `'😀'` → sem problema de tamanho; 2 201 → `'legenda acima de 2 200 caracteres'`; 31 hashtags no Instagram → `'mais de 30 hashtags'`. `mediaRuleProblem`: imagem PNG em card do Instagram → `'no Instagram a imagem tem de ser JPEG'`; vídeo de 50 MB + 1 byte → `'vídeo acima de 50 MB'`; reel de 2 s → problema de duração; 21ª imagem do carrossel → problema.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS; `pnpm turbo run build --filter=@repo/db...`.
- [ ] **Step 5: Commit** `feat(db): regras de publicação em @repo/db/publishing`.

### Task 12: Store da mídia no Storage, `storeCardMedia` e limpeza

**Files:**
- Create: `packages/jobs/src/card-media.ts`, `packages/jobs/src/handlers/card-media-cleanup.ts`
- Modify: `packages/jobs/src/deps.ts` (`JobDeps.cardMedia?: CardMediaStore`), `queues.ts`/`config.ts`/`boss.ts` (bloco D: `card_media_cleanup`, `CARD_MEDIA_CLEANUP_CRON = '30 3 * * *'`), `index.ts`
- Modify: `packages/jobs/test/fakes.ts` (`fakeCardMediaStore()`: mapa em memória; grava chamadas)
- Test: `packages/jobs/test/card-media.test.ts`

**Interfaces:**
- Produces: §5.2 do spec (`CARD_MEDIA_BUCKET`, `CARD_MEDIA_UPLOAD_TTL_SECONDS = 7200`, `CARD_MEDIA_FETCH_TTL_SECONDS = 3600`, `CardMediaStore`, `createCardMediaStore`, `cardMediaPath`, `storeCardMedia`) e `cleanupCardMedia(deps: Pick<JobDeps,'sql'|'cardMedia'|'now'>, scope?: { companyIds?: string[] }): Promise<{ removed: number; stalePending: number }>`.
- [ ] **Step 1: Testes:** `cardMediaPath(c, k, m, 'video/quicktime')` → `${c}/${k}/${m}.mov` (mp4/jpg/png/pdf idem); `createCardMediaStore` com fetch falso: `createUploadUrl` faz `POST <url>/storage/v1/object/upload/sign/card-media/<path>` com `Authorization: Bearer <service>` e devolve `url` absoluta + `token`; `createDownloadUrl(path, 3600)` → `POST /storage/v1/object/sign/card-media/<path>` com `{expiresIn:3600}`; `stat` lê `GET /storage/v1/object/info/card-media/<path>` (404 → `null`); `remove` → `DELETE /storage/v1/object/card-media` com `{prefixes}`; erro HTTP lança sem a service key na mensagem. `storeCardMedia` grava linha `ready`, `origin='automation'`, chama `put` com o path. `cleanupCardMedia` remove os paths da lixeira (das companies do escopo) em lotes de 100 e apaga as linhas; `pending` com 25 h é apagado (vai para a lixeira), com 1 h fica.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(jobs): mídia do card no Storage e limpeza diária`.

### Task 13: Core e API — ações e rotas de mídia

**Files:**
- Create: `packages/core/src/actions/card-media.ts`, `apps/api/src/routes/card-media.ts`
- Modify: `packages/core/src/actions/deps.ts` (`CardMediaPort`, `ActionDeps.media?`), `packages/core/src/index.ts`, `apps/api/src/app.ts` (`AppDeps.media?`), `apps/api/src/server.ts`
- Test: `packages/core/test/card-media.test.ts`, `apps/api/test/card-media.test.ts`

**Interfaces:**
- Consumes: `mediaRuleProblem`, `MEDIA_LIMITS` (Task 11); `cardMediaPath` não (o core monta o path com a mesma regra: `<company>/<card>/<id>.<ext>`; exportar `cardMediaExt(mime)` de `@repo/db/publishing` e usá-lo nos dois lados).
- Produces: `type CardMediaPort = { createUploadUrl(path: string): Promise<{ url: string; token: string; expiresAt: Date }>; stat(path: string): Promise<{ bytes: number; mime: string } | null>; remove(paths: string[]): Promise<void> }`; `type CardMediaRow = typeof schema.cardMedia.$inferSelect`; `createCardMediaUpload`, `completeCardMediaUpload`, `deleteCardMedia`, `reorderCardMedia` com as assinaturas do §7.2.
- [ ] **Step 1: Testes core:** sem `deps.media` → `not_configured`; reel: pedir vídeo mp4 de 10 MB → linha `pending`, `position 0`, `upload.path` = `<company>/<card>/<id>.mp4`; segundo vídeo → `invalid_body` (quantidade); **Review Focus 5:** com 1 `pending` de 1 h já existente, outro vídeo → `invalid_body`; com o `pending` de 25 h → aceita; PNG em reel → `invalid_body`; `complete` com `stat` null → `not_found`; `stat` com `bytes` diferente → linha apagada, `remove` chamado, `invalid_body`; `stat` ok → `ready`; `reorder` com lista que não é exatamente a mídia → `invalid_body`, certa → `position` 0..n; `delete` apaga e chama `remove`; card de outra company → `not_found`. (Bloqueio por `publishing` entra na Task 20.)
- [ ] **Step 2: Testes api:** `POST /v1/pipeline/:id/media` 201 com `{ media, upload }`; corpo inválido 400; `…/complete` 200; `PATCH …/media/order` 200; `DELETE …/media/:mediaId` 204; sem `media` configurado → 503.
- [ ] **Step 3:** FAIL nos dois. **Step 4:** Implementar (trava do card com `select … for update` dentro do `withUser`). **Step 5:** PASS; `pnpm typecheck`.
- [ ] **Step 6: Commit** `feat(core,api): mídia do card por URL assinada`.

### Task 14: Web — seção "Mídia" do editor, com JPEG e compressão de vídeo no navegador

**Files:**
- Create: `apps/web/src/lib/media/prepare.ts`, `apps/web/src/lib/media/compress.ts`, `apps/web/src/components/pipeline/MediaSection.tsx`, `apps/web/src/lib/queries/card-media.ts`
- Modify: `apps/web/src/components/pipeline/CardEditor.tsx` (monta `MediaSection` abaixo da legenda), `apps/web/package.json` (`mediabunny: 1.61.3`)
- Test: `apps/web/test/pipeline/media-prepare.test.ts`, `apps/web/test/pipeline/media-section.test.tsx`

**Escolha da biblioteca (registrar no comentário de `compress.ts`):** **mediabunny 1.61.3** (MPL-2.0, sucessor do mp4-muxer/webm-muxer, sem dependências, roda sobre WebCodecs com aceleração de hardware, API `Conversion` que transcodifica para MP4 H.264/AAC com bitrate e resolução alvo; releases semanais em 2026). Descartadas: `ffmpeg.wasm` (~30 MB de wasm, lento em single-thread e exige COOP/COEP para threads, o que quebraria o embed do Supabase Auth) e `MediaRecorder` (sai WebM no Chrome, que a Meta não aceita).

**Interfaces:**
- Produces:
  - `prepareMediaFile(file: File, target: { platform: Platform; format: CardFormat }, deps?: { compress?: typeof compressVideo; toJpeg?: (f: File) => Promise<File> }): Promise<{ file: File; kind: MediaKind; width: number | null; height: number | null; durationSeconds: number | null } | { error: string }>` — imagem não-JPEG em card do Instagram → `toJpeg` (canvas, qualidade 0.92); vídeo > 50 MB, ou `.mov` em card do LinkedIn → `compressVideo`; depois valida com `mediaRuleProblem`.
  - `compressVideo(file: File, opts: { maxBytes: number; onProgress?: (p: number) => void }): Promise<File>` — `Conversion` do mediabunny para MP4 (H.264 + AAC 128 kbps), lado maior ≤ 1920, bitrate de vídeo = `floor((maxBytes * 0.9 * 8) / duração − 128_000)`; sem `VideoEncoder` no `globalThis` → `throw new MediaPrepError('Seu navegador não comprime vídeo; use o Chrome ou envie um arquivo de até 50 MB')`; saída ainda > `maxBytes` → `MediaPrepError('Mesmo comprimido o vídeo passou de 50 MB; corte o vídeo e tente de novo')`.
- [ ] **Step 1: Testes de `prepare`** (deps injetadas; nada de WebCodecs real no jsdom): JPEG de 1 MB em carrossel → passa direto; PNG em carrossel → `toJpeg` chamado; PNG em card LinkedIn `image` → passa sem conversão; vídeo de 60 MB → `compress` chamado com `maxBytes 52428800`; vídeo de 10 MB mp4 → sem compressão; `.mov` 10 MB em card LinkedIn `video` → `compress` chamado. **Review Focus 4:** `toJpeg` rejeitando (HEIC que o canvas não decodifica) → `{ error: 'Não deu para converter esta imagem para JPEG; exporte como JPEG e tente de novo' }`; `compress` lançando `MediaPrepError` → `{ error: <mensagem> }`; `compressVideo` sem `VideoEncoder` → a mensagem do navegador.
- [ ] **Step 2: Testes do componente** (api e Supabase mockados como em `apps/web/test/pipeline/*`): lista miniaturas da mídia `ready` (URL assinada mockada), texto da regra do formato ("Reel: 1 vídeo mp4 ou mov até 50 MB, 3 s a 15 min; capa JPEG opcional"), fluxo de upload chama `POST …/media`, `uploadToSignedUrl` e `POST …/complete` nessa ordem; erro do `complete` aparece no arquivo; **Review Focus 5:** falha no PUT do Storage → `DELETE …/media/:id` chamado e mensagem "O envio falhou; tente de novo"; quando `prepare` devolve `error`, nenhuma chamada à api; botões de setas reordenam e chamam `PATCH …/order`; seção desabilitada com `publish_status` `publishing`/`published` (prop `locked`).
- [ ] **Step 3:** `pnpm --filter web test test/pipeline/media-prepare.test.ts test/pipeline/media-section.test.tsx` → FAIL. **Step 4:** Ler `apps/web/node_modules/next/dist/docs/01-app` (client components) e implementar; upload com `supabase.storage.from('card-media').uploadToSignedUrl(path, token, file)` (progresso por `XMLHttpRequest` no próprio `url` assinado quando o SDK não expõe progresso). **Step 5:** PASS; `pnpm --filter web typecheck`.
- [ ] **Step 6: Commit** `feat(web): mídia no editor do card, com JPEG e compressão de vídeo no navegador`.

---

# Marco 3 — Publicação

### Task 15: Colunas de publicação, `job_kind_check` e `week_quota`

**Files:**
- Create: `supabase/migrations/20261024000402_publicacao.sql`, `supabase/migrations/20261024000403_week_quota_publicado.sql`
- Modify: `packages/db/src/schema/domain.ts` (`cardPublishStatus`, colunas do §2.5 no `pipelineCard`, `jobKinds` com a lista única de 11)
- Test: `packages/db/test/publicacao.test.ts`

**Interfaces:**
- Produces: §2.5 do spec. `week_quota(p_company uuid)` com `published` = cards `status='published'` cuja `coalesce(c.published_at, post.posted_at, c.planned_for)` cai na semana.
- [ ] **Step 1: Testes:** `publish_status` default `none`; `app_user` não atualiza `publish_status` nem `published_at` (permission denied); `publish_status='scheduled'` com `planned_for` nulo viola o check; `insert into job (kind) values ('publish_card')` e `'render_carousel'` passam; `'xyz'` viola; `week_quota`: `it.skipIf(!temWeekQuota)` (consulta `to_regprocedure('public.week_quota(uuid)')`) — card `published` com `published_at` nesta semana e `planned_for` na semana passada conta 1 em `published`.
- [ ] **Step 2:** FAIL. **Step 3: Migrations.** `402`: enum, colunas, check, índice parcial `(planned_for) where publish_status = 'scheduled'`, FK `(company_id, publish_job_id)` → `job` set null (o `unique (company_id, id)` de `job` já existe), `grant` nenhum de update dessas colunas ao `app_user`, `drop constraint job_kind_check` + `add` com a lista única. `403`: bloco `do $$ begin if to_regprocedure('public.week_quota(uuid)') is not null then execute $f$ create or replace function public.week_quota(...) ... $f$; end if; end $$;` com o corpo do spec B (§"Função public.week_quota") trocando só o `coalesce` do `published`. **No rebase sobre B:** diferenciar o corpo com o da migration `20261024000200_*` de B e copiar o dele, mexendo só no `coalesce`. Aplicar as duas com `docker exec …`.
- [ ] **Step 4:** PASS (`test/publicacao.test.ts test/drift.test.ts`).
- [ ] **Step 5: Commit** `feat(db): colunas de publicação no pipeline_card e week_quota conta published_at`.

### Task 16: Transições de publicação no `JobsPort` e fila `publish_card`

**Files:**
- Create: `packages/jobs/src/publishing/transitions.ts`
- Modify: `packages/jobs/src/deps.ts` (`Enqueue` com `opts.startAfterSeconds`), `boss.ts` (`bossEnqueue`: `publish_card` → `singletonKey = cardId`; `startAfterSeconds` → `startAfter`; config da fila `publish_card` do §6.1: `policy: 'exclusive'`, `retryLimit: 3` (próprio, não o `JOB_RETRY_LIMIT`), `retryDelay: 60`, `retryBackoff: true`, `retryDelayMax: 900`, `expireInSeconds: 1800`, `heartbeatSeconds: 60`, `deadLetter: 'job_failed'`), `queues.ts`, `config.ts` (constantes do §6.1), `enqueue.ts` (`createJobsPort` ganha `requestPublish`, `schedulePublish`, `cancelPublish`), `packages/core/src/actions/deps.ts` (`JobsPort` ganha as três, assinaturas do §5.3), `index.ts`
- Test: `packages/jobs/test/publish-transitions.test.ts`

**Interfaces:**
- Produces: `class PublishStateError extends Error { name = 'PublishStateError'; readonly reason: 'wrong_state' | 'unconfirmed' }`; `requestPublish(deps: EnqueueDeps, a)`, `schedulePublish(sql, a)`, `cancelPublish(sql, a)`, `markPublishFailed(sql, a: { cardId: string; jobId: string | null; code: PublishErrorCode; message: string }): Promise<boolean>` (só grava se `publish_status='publishing'` e, com `jobId`, `publish_job_id = jobId`), `type PublishErrorCode` (os 12 do §2.5 + `superseded` só no job), `type PublishCardData = { jobId: string; companyId: string; cardId: string }`.
- [ ] **Step 1: Testes:** `requestPublish` em card `none` → `publishing`, `publish_job_id` = job novo `kind='publish_card'` `account_id` = conta própria, `publish_requested_by`, envio para `publish_card` com `{jobId, companyId, cardId}` e nada mais no payload; em `publishing`/`published` → `PublishStateError('wrong_state')` e nenhum job; em `failed` com `publish_error_code='publish_unconfirmed'` e `force:false` → `unconfirmed`; com `force:true` → zera `publish_state`, `external_container_id`; sem `published_external_id` o `publish_state` é zerado, com ele é mantido. `schedulePublish` → `scheduled`, `auto_publish`, `planned_for`; `cancelPublish` `scheduled` → `none`, `auto_publish=false`; de `publishing` → `wrong_state`. `markPublishFailed` com `jobId` diferente → `false` e card intocado. `bossEnqueue` com boss falso: `publish_card` manda `singletonKey: cardId`; `startAfterSeconds: 1200` → `startAfter: 1200`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar (`update … where id = $1 and company_id = $2 and publish_status in (...) returning`; zero linhas → `PublishStateError`). **Step 4:** PASS; `pnpm typecheck`.
- [ ] **Step 5: Commit** `feat(jobs): transições de publicação e fila publish_card`.

### Task 17: Publicador do Instagram

**Files:**
- Create: `packages/jobs/src/publishing/publish-card.ts`, `packages/jobs/src/publishing/instagram.ts`
- Modify: `packages/jobs/test/fakes-official.ts` (container com sequência de status programável), `index.ts`
- Test: `packages/jobs/test/publish-instagram.test.ts`

**Interfaces:**
- Consumes: Tasks 6, 11, 12, 16; `upsertPosts`, `startJob`, `finishJob`, `failJob`.
- Produces: `publishCard(deps: JobDeps, data: PublishCardData): Promise<void>` (passos 1–6 do §6.3, despacha para a rede); `publishInstagram(ctx: PublisherCtx): Promise<PublishResult>`; `type PublisherCtx = { deps: JobDeps; card; media; account; token: ConnectionToken; text: string; saveState(patch): Promise<void>; renewLease(): Promise<void>; sleep(ms): Promise<void> }`; `type PublishResult = { externalId: string; url: string | null; postId: string | null }`; `class PublishFailure extends Error { code: PublishErrorCode }` (definitiva; qualquer outro erro = transitório). `sleep` injetado (`deps.sleep?` em `JobDeps`, padrão `setTimeout`) para os testes não esperarem 30 s.
- [ ] **Step 1: Testes** (§10, bloco Instagram): reel feliz → `createContainer` com `videoUrl` assinada (do `fakeCardMediaStore`), `publishContainer` 1 vez, card `published` com `published_external_id` = media id, `published_url` = permalink, `status='published'`, `post` com `external_id = shortcode` e `platform_data.ig_media_id`, `published_post_id` ligado, `analyze_post` enfileirado com as URLs assinadas e `jobId: null`, job `succeeded`; carrossel com 3 imagens → 3 filhos + pai, cada `containerId` filho em `publish_state.children` antes do pai; `IN_PROGRESS` → `FINISHED` (2 consultas, `sleep` chamado); `EXPIRED` → recria container; `ERROR` → `failed`/`container_error` com o `status` da Meta; crash simulado (fake lança depois do `publishContainer`) → no retry o container está `PUBLISHED` → recupera pela lista (`listRecentMedia(25)`, legenda igual com espaços normalizados) e **`publishContainer` foi chamado 1 vez no total**; não achou → `publish_unconfirmed`; `getPublishingLimit` `{used:50,total:100}` → `rate_limited` sem `createContainer`; **Review Focus 2:** 50 cards `published` nas últimas 24 h em **outra** company conectada ao mesmo `external_user_id` → `rate_limited`; erro 190/463 no `createContainer` → conexão `expired` e card `connection_expired`; card `cancelado` (status `none`) quando o job roda → job `failed` `superseded`, card intocado; lease ocupado → `publishCard` lança (retry); conexão revogada entre o `FINISHED` e o publish → `not_connected` sem `publishContainer`; `checkPublishable` falhando (vídeo apagado) → `not_publishable` com a lista; status preso em `IN_PROGRESS` por 600 s → lança `still_processing`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. Checkpoints com `update pipeline_card set publish_state = publish_state || $patch` numa transação própria depois de cada chamada externa; contagem do limite: `select count(*) from pipeline_card c join platform_connection pc on pc.company_id = c.company_id and pc.platform = 'instagram' where pc.external_user_id = $1 and c.published_at > now() - interval '24 hours'`. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(jobs): publicador do Instagram com checkpoints e recuperação`.

### Task 18: Publicador do LinkedIn e `linkPublishedCards`

**Files:**
- Create: `packages/jobs/src/publishing/linkedin.ts`, `packages/jobs/src/publishing/link.ts`
- Modify: `packages/jobs/src/publishing/publish-card.ts` (despacho), `packages/jobs/src/store/posts.ts` (`upsertPosts` chama `linkPublishedCards` na mesma transação quando a conta é `own`)
- Test: `packages/jobs/test/publish-linkedin.test.ts`

**Interfaces:**
- Produces: `publishLinkedIn(ctx: PublisherCtx): Promise<PublishResult>`; `linkPublishedCards(tx, a: { companyId: string; accountId: string; platform: Platform }): Promise<number>`. `publish_state` do LinkedIn = `{ v:1, assets?, postCalledAt?, postUrn?, textPrefix }` — `textPrefix` (texto composto **antes** do `escapeLittleText`, espaços normalizados, 200 primeiros caracteres) é gravado para o `linkPublishedCards` comparar (acréscimo ao spec, necessário porque o card não guarda o texto composto).
- [ ] **Step 1: Testes:** text → `createPost` só `commentary`; image 1 → `media`; image 3 → `multiImage` com 3 ids; video → `uploadVideo` com `UploadSource.open(range)` lendo do `fakeCardMediaStore`, `getAssetStatus` `PROCESSING` → `AVAILABLE`, `createPost` com `media.title` = título do card (≤ 200); document idem; `PROCESSING_FAILED` → `media_rejected`; `postCalledAt` gravado e sem `postUrn` (fake lança depois do POST) → retry dá `publish_unconfirmed`, `createPost` 1 vez; feliz → `published_url = https://www.linkedin.com/feed/update/<urn>/`, `sync_account` enfileirado com `startAfterSeconds: 1200`; `linkPublishedCards`: post `posted_at` = `published_at + 5 min` e legenda com o mesmo começo (espaços diferentes) → liga; `+ 2 h` → não liga; texto diferente → não liga; card de outra rede → não liga.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS + `pnpm --filter @repo/jobs test test/sync.test.ts test/ingest.test.ts` (o `upsertPosts` mudou).
- [ ] **Step 5: Commit** `feat(jobs): publicador do LinkedIn e ligação do post publicado`.

### Task 19: `publishDue`, `job_failed` com `cardId` e registro dos workers

**Files:**
- Create: `packages/jobs/src/publishing/publish-due.ts`
- Modify: `packages/jobs/src/boss.ts` (bloco D: worker `publish_card`, `publish_due`, `card_media_cleanup`, `refresh_connections`; `job_failed` reconhece `cardId`; `scheduleCrons` agenda `PUBLISH_DUE_CRON = '*/5 * * * *'`, `REFRESH_CONNECTIONS_CRON`, `CARD_MEDIA_CLEANUP_CRON` só com `deps.connections && deps.cardMedia` e loga `crons de publicação agendados`), `apps/api/src/server.ts` (`JobDeps.connections`/`cardMedia`; `scheduleCrons(boss, deps)`)
- Test: `packages/jobs/test/publish-due.test.ts`, `packages/jobs/test/boss.test.ts` (casos novos)

**Interfaces:**
- Produces: `publishDue(deps: JobDeps, scope?: { companyIds?: string[] }): Promise<{ queued: number; missed: number; notConnected: number }>`; `PUBLISH_MISSED_AFTER_HOURS = 6`.
- [ ] **Step 1: Testes:** card agendado para 1 min atrás → `publishing`, job com `origin='automation'`, `origin_detail='publish_due'`, `created_by = publish_requested_by`; agendado para daqui a 1 h → intocado; 7 h atrás → `failed`/`missed_schedule` com o texto do spec; sem conta própria da rede → `not_connected`; duas rodadas seguidas → 1 job só; erro num card não impede os outros. `job_failed` com `{jobId, companyId, cardId}` → card `failed`/`retries_exhausted` se ainda `publishing` com o mesmo `publish_job_id`. `boss.test`: `scheduleCrons(boss)` sem deps de D não agenda `publish_due`; com deps agenda os 3.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS; `pnpm --filter @repo/jobs test`.
- [ ] **Step 5: Commit** `feat(jobs): publish_due a cada 5 min e workers de publicação`.

### Task 20: Core e API — agendar, publicar agora, cancelar e travas do card

**Files:**
- Create: `packages/core/src/actions/publishing.ts`, `apps/api/src/routes/publishing.ts`
- Modify: `packages/core/src/actions/pipeline.ts` (`updatePipelineCard`, `deletePipelineCard`, `adaptPipelineCard`), `packages/core/src/actions/card-media.ts` (bloqueio em `publishing`/`published`), `packages/core/src/actions/connections.ts` (`scheduledCards` real), `packages/core/src/index.ts`, `apps/api/src/app.ts`
- Test: `packages/core/test/publishing.test.ts`, `packages/core/test/pipeline.test.ts` (casos novos), `apps/api/test/publishing.test.ts`

**Interfaces:**
- Produces: `schedulePublication(deps, ctx, cardId, { plannedFor?: string }): Promise<{ card: PipelineCardRow; warnings: string[] }>`, `publishNow(deps, ctx, cardId, { force?: boolean }): Promise<{ card: PipelineCardRow; jobId: string }>`, `cancelPublication(deps, ctx, cardId): Promise<{ card: PipelineCardRow }>`; `isPublishStateError(err): boolean` (por `name`). Rotas `POST /v1/pipeline/:id/publish` (202), `POST|DELETE /v1/pipeline/:id/schedule`.
- [ ] **Step 1: Testes core** (JobsPort real de `createJobsPort` com `enqueue` falso, conexões inseridas com `adminSql`): sem conexão → `not_connected`; conexão vencida → `not_connected`; reel sem vídeo → `not_publishable` com `detail` listando o problema; `plannedFor` daqui a 1 min → `invalid_body`; daqui a 91 dias → `invalid_body`; sem `plannedFor` e sem `planned_for` → `invalid_body`; feliz → `scheduled`; LinkedIn com `expires_at` antes do horário → `warnings` com "vence em"; `publishNow` → `jobId`; segundo `publishNow` → `conflict`; `publish_unconfirmed` sem `force` → `conflict` com detail "confira no seu perfil"; com `force` → ok; `cancelPublication` de `publishing` → `conflict`. Pipeline: `updatePipelineCard` em `publishing` → `conflict`; `plannedFor: null` em `scheduled` → `invalid_body` "cancele o agendamento antes"; trocar `platform` com mídia → `conflict`; `deletePipelineCard` em `publishing` → `conflict`; `adaptPipelineCard` não copia mídia; upload de mídia em `publishing` → `conflict`. Superadmin consegue agendar no workspace alheio.
- [ ] **Step 2: Testes api:** `POST …/publish` 202 `{card, jobId}`; `not_connected` → 409; `not_publishable` → 400 com `detail`; `POST …/schedule` 200; `DELETE …/schedule` 200.
- [ ] **Step 3:** FAIL. **Step 4:** Implementar. **Step 5:** PASS; `pnpm typecheck`.
- [ ] **Step 6: Commit** `feat(core,api): agendar, publicar e cancelar publicação`.

---

# Marco 4 — MCP e web

### Task 21: Tools do MCP e campos de publicação

**Files:**
- Create: `packages/core/src/mcp/tools/publishing.ts`, `packages/core/test/mcp/publishing.test.ts`
- Modify: `packages/core/src/mcp/define.ts` (`ToolAnnotations.openWorldHint?`), `format.ts` (`CONFIRM_PUBLISH` literal do §7.4), `tools/pipeline.ts` (`publish` e `media_count` no `get_pipeline_card` e `list_pipeline`; filtro `publish_status`), `tools/workspace.ts` (`connections`), `prompts.ts` (bloco D no fim do `planejar_semana`), `mcp/index.ts` (bloco D no fim de `TOOLS`), `apps/mcp/src/app.ts` (hoje registra `openWorldHint: false, ...def.annotations`: com o campo no `ToolAnnotations`, o `true` das tools de D já vence; só conferir no teste), `apps/mcp/test/protocol.test.ts` (33 → 37, 34 → 38), `packages/core/test/mcp/{workspace,prompts}.test.ts`
- Test: os acima

**Interfaces:**
- Consumes: Task 20 (ações), Task 11 (`checkPublishable`).
- Produces: tools `list_card_media`, `schedule_publication`, `publish_now`, `cancel_publication` com entrada/saída/anotações da tabela do §7.4.
- [ ] **Step 1: Testes:** `list_card_media` sem mídia → texto contém "Peça à pessoa para subir os arquivos no app"; com mídia → `items` por `position` e `publishable`; `schedule_publication` com `planned_for` sem fuso → `invalid_args`; feliz → `publish_status:'scheduled'`; `publish_now` sem conexão → `isError`, `_meta.code = 'not_connected'`, **sem** `structuredContent`; `publish_now` anotações `destructiveHint` e `openWorldHint` true, descrição contém `CONFIRM_PUBLISH`; `schedule_publication` `idempotentHint`; `cancel_publication` feliz; `get_pipeline_card` traz `publish.status` e `media_count`; `list_pipeline({publish_status:'scheduled'})` filtra; `get_workspace.connections` traz `{platform, status, username, can_publish, expires_at, expiring_soon}` e nunca `token`; `getPlaybook('planejar_semana')` contém `schedule_publication`. Protocolo: `tools` 37, `adminTools` 38.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** `pnpm --filter @repo/core test` e `pnpm turbo run build --filter=@repo/core... && pnpm --filter @repo/mcp test` → PASS.
- [ ] **Step 5: Commit** `feat(mcp): tools de publicação e mídia do card`.

### Task 22: Web — `/conectar/redes`

**Files:**
- Create: `apps/web/src/app/(app)/conectar/redes/page.tsx`, `apps/web/src/components/networks/{NetworkCard,ConnectTabs,DisconnectDialog}.tsx`, `apps/web/src/lib/queries/connections.ts`
- Modify: `apps/web/src/app/(app)/conectar/page.tsx` (abas "Assistente" | "Redes"), `apps/web/src/lib/database.types.ts` (regerar com `pnpm --filter web gen:types` contra a stack local — atenção: a stack compartilhada tem tabelas de outros agentes; manter só os tipos de D no diff, ver pergunta)
- Test: `apps/web/test/connections/network-card.test.tsx`

**Interfaces:**
- Consumes: `GET /v1/connections/availability`, `POST /v1/connections/:p/start` (`{ returnTo }`), `DELETE /v1/connections/:p`, view `platform_connection_public`.
- Produces: `NetworkCard({ platform, availability, connection, ownAccount, scheduledCount, actingAs })`.
- [ ] **Step 1: Testes** (um por linha da tabela do §9.1): indisponível → "Conexão com o Instagram indisponível neste ambiente"; LinkedIn sem conta própria → link para `/conexoes`; não conectado → botão "Conectar Instagram" que chama `start` e `window.location.assign(authorizeUrl)`; conectado → "@ogabarbosa", "Conectado por Fulano em 23/10", "Vale até 22/12", permissões ✓/✗; `expiring_soon` → faixa "Reconecte até 22/12…"; `expired` → faixa vermelha com o erro e "N agendados vão falhar"; desconectar abre o diálogo com o texto do spec e chama `DELETE`; `?resultado=erro&motivo=account_mismatch` → toast traduzido e a query some; superadmin atuando → faixa "Você está no workspace de X…".
- [ ] **Step 2:** FAIL. **Step 3:** Ler `apps/web/node_modules/next/dist/docs/01-app` (rotas aninhadas, `useSearchParams`) e implementar. **Step 4:** PASS; `pnpm --filter web typecheck`.
- [ ] **Step 5: Commit** `feat(web): tela /conectar/redes`.

### Task 23: Web — bloco "Publicação" no editor e selos no quadro

**Files:**
- Create: `apps/web/src/components/pipeline/PublishBlock.tsx`, `apps/web/src/components/pipeline/PublishDialog.tsx`
- Modify: `apps/web/src/components/pipeline/CardEditor.tsx` (bloco junto de "Publicar em"; trava campos em `publishing`; recarrega o card depois de agendar/publicar), `PipelineCard.tsx` (relógio/spinner/"Falhou"/ícone), `PipelineFilters.tsx` ("Agendados", "Com falha"), `apps/web/src/lib/labels.ts` (rótulos dos `publish_error_code`)
- Test: `apps/web/test/pipeline/publish-block.test.tsx`, `apps/web/test/pipeline/pipeline-card.test.tsx` (casos novos)

**Interfaces:**
- Consumes: rotas da Task 20; `checkPublishable` de `@repo/db/publishing`; Realtime do `job` por `publish_job_id`.
- [ ] **Step 1: Testes:** pendências do `checkPublishable` listadas; rede não conectada → link `/conectar/redes`; "Publicar agora" abre diálogo com rede, @, formato, primeiras linhas da legenda, nº de mídias e chama `POST …/publish`; "Agendar para" sem data pede a data; `scheduled` → "Cancelar agendamento"; `failed` com `publish_unconfirmed` → caixa "Conferi e o post não saiu" obrigatória para "Tentar de novo" (manda `force: true`); `publishing` → "Publicando…" e campos desabilitados; `published` → "Publicado em 23/10 18:00" e link "Ver na rede"; card do quadro em `failed` mostra "Falhou" com tooltip do erro; filtro "Agendados" mostra só `scheduled`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS; `pnpm --filter web typecheck`.
- [ ] **Step 5: Commit** `feat(web): publicação no editor e no quadro`.

### Task 24: E2E, documentação e verificação final

**Files:**
- Create: `apps/web/e2e/publishing.spec.ts`
- Modify: `apps/web/e2e/seed.ts` (conta própria de LinkedIn no usuário E2E, se faltar), `CLAUDE.md` (seção do §15 do spec com 50 MB e compressão no navegador; frase "não publica" → "publica pela API oficial nas contas conectadas; não gera vídeo nem imagem com IA"; tabela de env com as oito variáveis novas), `.env.example`, `apps/web/.env.example` (nada novo no web), `fly.toml` (nada: segredos por `fly secrets`)
- Test: o próprio E2E

- [ ] **Step 1: E2E** (stack local, sem workers): `/conectar/redes` mostra "Conectar Instagram" quando a api do E2E sobe com chaves falsas de teste (`META_*` fictícias e `CONNECTION_ENCRYPTION_KEY` gerada no global-setup) — não segue o OAuth; upload de um JPEG pequeno num card de carrossel aparece como miniatura (Storage local); com uma conexão inserida no seed, "Agendar" deixa o card "Agendado" no quadro.
- [ ] **Step 2:** `pnpm build && pnpm --filter web e2e e2e/publishing.spec.ts` → PASS.
- [ ] **Step 3:** Documentação (CLAUDE.md, `.env.example`).
- [ ] **Step 4: Verificação completa:** `pnpm typecheck` e `pnpm test` na raiz do worktree; colar as contagens. Falha que não é de D (tabelas de outros agentes no banco compartilhado) → registrar e avisar o coordenador, não "consertar" o teste deles.
- [ ] **Step 5: Commit** `docs: conexão oficial e publicação no CLAUDE.md; e2e de publicação`.

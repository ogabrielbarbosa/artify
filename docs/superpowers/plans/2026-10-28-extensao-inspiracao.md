# Extensão de inspiração — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** extensão do Chrome que adiciona perfis de inspiração (Instagram e LinkedIn), um a um ou pelo modal Seguindo do Instagram, com login pelo site.

**Architecture:** `apps/extension` (WXT, MV3) é mais um cliente do `POST /v1/accounts`. O login é uma sessão própria criada a partir de um magic link de uso único que a api gera (`POST /v1/extension/link`) e a página `/extensao/conectar` do web entrega à extensão por `externally_connectable`. A api libera as origens `chrome-extension://` e marca `origin_detail = 'extension'` pelo header `x-client`.

**Tech Stack:** WXT + TypeScript + supabase-js (extensão), Hono (api), Next.js 16 (web), vitest + jsdom.

**Spec:** `docs/superpowers/specs/2026-10-28-extensao-inspiracao-design.md`

## Global Constraints

- Sem migration; `addAccount` do `core` não muda.
- Conta criada pela extensão: `kind = 'rival'`, `origin = 'web'`, `origin_detail = 'extension'`.
- `EXTENSION_ORIGINS`: env da api, lista separada por vírgula, padrão vazio.
- `POST /v1/extension/link` → `{ tokenHash, email, companyId }`; sem service role `503 not_configured`; falha do Auth `502 link_failed`.
- Header `x-client: extension` (qualquer outro valor é ignorado) entra no `allowHeaders` do CORS.
- Id de extensão: 32 letras `a-p`. Web: `NEXT_PUBLIC_EXTENSION_ID`, `NEXT_PUBLIC_EXTENSION_STORE_URL`.
- Extensão: `permissions: ['storage']`, sem React, UI em shadow DOM; env `WXT_API_URL`, `WXT_WEB_URL`, `WXT_SUPABASE_URL`, `WXT_SUPABASE_ANON_KEY`.
- Content scripts nunca guardam token nem chamam a api: falam só com o service worker.
- Textos de interface em pt-BR, exatamente os da spec ("Adicionar à inspiração", "Já é inspiração", "Entrar no autor.ai", "N selecionados · Adicionar", "3 de 7", "Extensão conectada. Pode fechar esta aba.").

## Review Focus

- Perfil do Instagram em rota reservada (`/explore/`, `/reels/`, `/p/…`, `/direct/`) não pode mostrar o botão → teste em `detect`.
- Modal Seguindo com linhas repetidas ao rolar e links que não são perfil (`/explore/tags/…`, o próprio dono) → parser deduplica e ignora (teste em `following`).
- Mensagem externa vinda de origem fora da lista → recusada sem tocar no storage (teste do handler).
- `401` com sessão vencida → um refresh e repete uma vez; falhou de novo → "sem sessão" (teste do cliente da api).
- `account_exists` no lote → conta como "já era inspiração", não como falha (teste do cliente da api).

---

### Task 1: Api — CORS da extensão e `origin_detail`

**Files:**
- Modify: `apps/api/src/env.ts` (`EXTENSION_ORIGINS`), `apps/api/src/app.ts` (CORS, `AppDeps.extensionOrigins`), `apps/api/src/middleware/company.ts` (`x-client`), `apps/api/src/server.ts` (liga o env)
- Test: `apps/api/test/app.test.ts`, `apps/api/test/accounts.test.ts`, `apps/api/test/env.test.ts`

**Interfaces:**
- Produces: `AppDeps.extensionOrigins?: string[]`; header `x-client`.

- [ ] Teste `env`: `EXTENSION_ORIGINS='chrome-extension://abc, chrome-extension://def'` → `['chrome-extension://abc','chrome-extension://def']`; ausente → `[]`.
- [ ] Teste `app`: preflight `OPTIONS /v1/me` com `origin: chrome-extension://<id da lista>` devolve `access-control-allow-origin` igual; com outro id, sem header; `access-control-allow-headers` inclui `x-client`.
- [ ] Teste `accounts`: `POST /v1/accounts` com `x-client: extension` grava `account.origin_detail = 'extension'` e `origin = 'web'`; com `x-client: outro`, `origin_detail` nulo.
- [ ] Rodar (stack local de pé): `pnpm --filter @repo/api test test/app.test.ts test/accounts.test.ts test/env.test.ts` → falham.
- [ ] Implementar: `allowed` = web ∪ extensão; `company()` passa `originDetail: c.req.header('x-client') === 'extension' ? 'extension' : null`.
- [ ] Rodar de novo → passam. `pnpm --filter @repo/api typecheck`.
- [ ] Commit `feat(api): CORS da extensão e origin_detail extension`.

### Task 2: Api — `POST /v1/extension/link`

**Files:**
- Create: `apps/api/src/routes/extension.ts`, `apps/api/test/extension.test.ts`
- Modify: `apps/api/src/app.ts` (`AppDeps.magicLink`, rota), `apps/api/src/server.ts`

**Interfaces:**
- Produces: `type MagicLinkPort = (email: string) => Promise<{ tokenHash: string }>`; `AppDeps.magicLink?: MagicLinkPort`; rota `POST /v1/extension/link` → `200 { tokenHash, email, companyId }`.
- `server.ts`: com `SUPABASE_SERVICE_ROLE_KEY`, `magicLink = email => admin.auth.admin.generateLink({ type: 'magiclink', email })` → `data.properties.hashed_token` (erro → lança).

- [ ] Testes: sem `magicLink` → `503 { error: 'not_configured' }`; com fake → `200` e `tokenHash` do fake, `email` do perfil do JWT, `companyId` = company do contexto (inclusive com `x-company-id` de outra company em que é membro); fake que lança → `502 { error: 'link_failed' }`; sem JWT → `401`.
- [ ] Rodar → falham. Implementar (email lido de `profile` por `withUser`). Rodar → passam. Typecheck.
- [ ] Commit `feat(api): link de uso único para conectar a extensão`.

### Task 3: Web — `/extensao/conectar`

**Files:**
- Create: `apps/web/src/app/(app)/extensao/conectar/page.tsx`, `apps/web/src/components/extension/ConnectExtension.tsx`, `apps/web/src/lib/extension.ts`, `apps/web/test/extension/connect-extension.test.tsx`
- Modify: `apps/web/.env.example`

**Interfaces:**
- Consumes: `POST /v1/extension/link` (Task 2), `apiFetch`, `useWorkspace`.
- Produces: `extensionIdFrom(param: string | null): string | null` (param válido `^[a-p]{32}$`, senão `NEXT_PUBLIC_EXTENSION_ID`, senão null); `sendToExtension(id, msg): Promise<{ ok: boolean; error?: string }>` (usa `chrome.runtime.sendMessage`; sem `chrome.runtime` ou `lastError` → `{ ok:false, error:'not_installed' }`). Mensagem: `{ type: 'autor:connect', tokenHash, companyId }`.

- [ ] Testes (Next: ler `apps/web/node_modules/next/dist/docs/` antes de mexer em página): `extensionIdFrom` com id válido, inválido e vazio; componente: clicar "Conectar a extensão" chama a api e envia a mensagem → "Extensão conectada. Pode fechar esta aba."; `chrome.runtime` ausente → erro com link da loja; api `503` → mensagem "A conexão da extensão não está configurada no servidor".
- [ ] Rodar `pnpm --filter web test test/extension` → falham. Implementar com os componentes de UI existentes (`components/ui`). Rodar → passam. `pnpm --filter web typecheck`.
- [ ] Commit `feat(web): página para conectar a extensão`.

### Task 4: Extensão — pacote, detecção e parsers

**Files:**
- Create: `apps/extension/{package.json,wxt.config.ts,tsconfig.json,vitest.config.ts,.env.example}`, `apps/extension/src/lib/{detect.ts,following.ts,profile-name.ts}`, `apps/extension/test/{detect,following,profile-name}.test.ts`, `apps/extension/test/fixtures/ig-following.html`
- Modify: `packages/core/package.json` (export `./normalize` → `dist/normalize.js`)

**Interfaces:**
- Produces:
  - `pageProfile(url: string): { platform: 'instagram' | 'linkedin'; handle: string } | null` — Instagram só `/<handle>/` (com ou sem `/following/`, `/reels/`, `/tagged/` atrás); LinkedIn `/in/<id>/…`.
  - `isFollowingUrl(url: string): boolean` — `instagram.com/<handle>/following/`.
  - `type FollowingRow = { handle: string; name: string | null; avatar: string | null; el: HTMLElement }`; `readFollowing(dialog: Element, owner: string): FollowingRow[]` (dedupe por handle, ignora o dono e hrefs que não são `/<handle>/`); `findFollowingDialog(doc: Document): Element | null`; `scrollContainer(dialog: Element): HTMLElement | null`.
  - `profileDisplayName(doc: Document, platform): string | null`.

- [ ] Scaffold WXT (`wxt@latest` fixado na versão instalada), `"name": "extension"`, scripts `dev`, `build`, `zip`, `test`, `typecheck`; dependência `@repo/core` (workspace) e `@supabase/supabase-js`.
- [ ] Testes: `pageProfile` para `https://www.instagram.com/fulano/`, `…/fulano/following/`, `…/explore/`, `…/p/abc/`, `…/reels/`, `…/direct/inbox/`, `https://www.linkedin.com/in/fulano-123/`, `…/in/fulano/recent-activity/`, `…/company/x/`; `readFollowing` na fixture (3 perfis, um repetido, um link de hashtag, o dono) → 3 linhas na ordem; nome do perfil por `header h2` e `og:title`.
- [ ] Rodar `pnpm --filter extension test` → falham. Implementar. Passam. `pnpm --filter extension typecheck`.
- [ ] Commit `feat(extensao): pacote, detecção de perfil e leitura do modal Seguindo`.

### Task 5: Extensão — sessão, cliente da api e service worker

**Files:**
- Create: `apps/extension/src/config.ts`, `apps/extension/src/lib/{session.ts,api.ts,messages.ts}`, `apps/extension/entrypoints/background.ts`, `apps/extension/src/background/handlers.ts`, `apps/extension/test/{api,handlers}.test.ts`

**Interfaces:**
- Consumes: `pageProfile` (Task 4); mensagem `autor:connect` (Task 3).
- Produces:
  - `messages.ts`: `type Msg = { type: 'status' } | { type: 'existing'; platform } | { type: 'add'; input: string; displayName: string | null } | { type: 'login' }`; respostas `Status = { signedIn: boolean; email?: string; companyName?: string }`, `Existing = { handles: string[] }`, `AddResult = { ok: true; already: boolean } | { ok: false; error: string }`.
  - `api.ts`: `createApi({ fetch, apiUrl, getToken(): Promise<string|null>, refresh(): Promise<string|null>, getCompanyId(), resetCompany() })` com `addInspiration(input, displayName): Promise<AddResult>` (headers `authorization`, `x-company-id`, `x-client: extension`; `401` → `refresh` e repete uma vez; `403` com company → `resetCompany` e repete uma vez; `409 account_exists` → `{ ok:true, already:true }`; fetch que lança → `{ ok:false, error:'offline' }`) e `me()`.
  - `handlers.ts`: `handleExternal(msg, senderOrigin, deps): Promise<{ ok: boolean; error?: string }>` (origem fora de `allowedWebOrigins` → `{ ok:false, error:'forbidden' }` sem chamar `deps.connect`); `handleInternal(msg, deps)`.
  - `session.ts`: `createSession(storage)`: `connect(tokenHash, companyId)`, `signOut()`, `accessToken()`, `refresh()`, `companyId()`, `setCompanyId()`. Cache de `existing` 60 s, invalidado em `add`.

- [ ] Testes `api`: headers enviados; `401`→refresh→sucesso; `401` duas vezes → `{ ok:false, error:'signed_out' }`; `409 account_exists` → `already:true`; `fetch` lança → `offline`; corpo `{ kind:'rival', input, displayName }`.
- [ ] Testes `handlers`: origem fora da lista → `forbidden` e `connect` não chamado; origem certa → `connect(tokenHash, companyId)`; `existing` usa cache dentro de 60 s e recarrega depois de `add`.
- [ ] Rodar → falham. Implementar (`existing` lê `account` pelo supabase-js: `company_id`, `platform`, `kind='rival'`, select `handle`). Passam. Typecheck.
- [ ] Commit `feat(extensao): sessão própria, cliente da api e service worker`.

### Task 6: Extensão — botão, modal Seguindo e popup

**Files:**
- Create: `apps/extension/entrypoints/{instagram.content.ts,linkedin.content.ts}`, `apps/extension/entrypoints/popup/{index.html,main.ts,style.css}`, `apps/extension/src/ui/{profile-button.ts,following-picker.ts,styles.ts}`, `apps/extension/test/{profile-button,following-picker}.test.ts`, `apps/extension/public/icon/*.png`

**Interfaces:**
- Consumes: `pageProfile`, `isFollowingUrl`, `readFollowing`, `findFollowingDialog`, `profileDisplayName` (Task 4); `Msg`/respostas (Task 5).
- Produces: `mountProfileButton(host: ShadowRoot, send: (m: Msg) => Promise<unknown>, profile)`, `mountFollowingPicker(dialog, owner, send)`.

- [ ] Testes (jsdom, `send` falso): botão mostra "Já é inspiração" quando `existing` traz o handle; clique → "Adicionando…" → "Adicionado"; `signedIn:false` → "Entrar no autor.ai" e clique manda `login`. Picker: injeta caixa em cada linha, linha já existente vem marcada e desabilitada, barra "2 selecionados · Adicionar", adicionar manda `add` em sequência e mostra "1 de 2" e "2 adicionados"; uma falha → "1 adicionado, 1 falhou".
- [ ] Rodar → falham. Implementar; content scripts reagem a `wxt:locationchange` e `MutationObserver` (debounce 300 ms). Popup: status, seletor de company quando `/v1/me.companies` > 1, "Sair", link para `/conexoes/inspiracao`.
- [ ] Passam. `pnpm --filter extension build` gera `.output/chrome-mv3/manifest.json` com `externally_connectable`, `key` e os dois content scripts.
- [ ] Commit `feat(extensao): botão do perfil, seleção no Seguindo e popup`.

### Task 7: Documentação e fechamento

**Files:**
- Modify: `CLAUDE.md` (tabela de pastas, env `EXTENSION_ORIGINS`, seção da extensão, pendente antes de produção), `.env.example`, `apps/extension/.env.example`

- [ ] `pnpm typecheck` e os testes de api/web/extensão tocados passam; anexar saída.
- [ ] Commit `docs(extensao): CLAUDE.md e envs`.

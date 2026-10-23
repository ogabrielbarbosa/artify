# C2 — Métricas oficiais do Instagram — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Com o Instagram próprio conectado (D), um job diário lê os insights oficiais (alcance, saves, shares, reposts, follows, visitas ao perfil, tempo assistido, skip rate e seguidores) e grava nas séries que já existem; o oficial vence o Apify nas métricas do post por 72 h; `get_post`, `get_account_overview`, o detalhe do post e o dashboard mostram os números.

**Architecture:** Migrations só somam colunas `source` + métricas em `post_snapshot`/`account_snapshot`, `post.official_metrics_at`, a view `post_latest_official` e `official_summary`; uma segunda migration ensina `post_growth`/`followers_*` a preferir a fonte certa. O cliente de D (`createInstagramOfficial`) ganha, no bloco `// C2 — insights`, `getProfileStats`, `getMediaInsights` e `usage`. `packages/jobs` ganha o cron `daily_official_insights` → `official_insights` por conta, usando `JobDeps.connections.instagram.client(token)`, `getConnectionToken` e `reportConnectionFailure` de D. Core e web só leem.

**Tech Stack:** TypeScript, Postgres/Supabase (migrations SQL, RLS, `security_invoker`), Drizzle (só descreve), pg-boss 12, Vitest, Next.js 16 + TanStack Query + recharts.

**Spec:** `docs/superpowers/specs/2026-10-23-c-metricas-de-evolucao-design.md` (seção C2), com `docs/superpowers/specs/2026-10-23-releitura-noe-roadmap-design.md` §"Alinhamento final dos contratos" e §"Decisões do Gabriel", que valem sobre o spec C.

## Global Constraints

- Worktree `/Users/gabrielbarbosa/projects/gabriel/autoria-worktrees/c2-insights`, branch `ogabrielbarbosa/c2-insights`. Node 22 (`source ~/.nvm/nvm.sh && nvm use`), pnpm 10.
- Migrations com prefixo `202610240006xx`, **só somam** (código de `main` segue funcionando depois do push). Nunca `supabase db reset`; aplicar no banco de teste compartilhado com `docker exec -i supabase_db_creatorhub psql -U postgres -d postgres -v ON_ERROR_STOP=1 < <arquivo>`; corrigir migration já aplicada = outra migration em cima.
- **Janela 30 dias:** `OFFICIAL_WINDOW_DAYS = SYNC_WINDOW_DAYS` (30). Nada de 90 nem `SYNC_POST_LIMIT`.
- Contratos de D (não recriar): `createInstagramOfficial` (métodos novos só no bloco `// C2 — insights`), `listRecentMedia(igUserId, limit)` (não criar `listMedia`), `JobDeps.connections.instagram.client(token)` (não criar `JobDeps.instagramOfficial`), `getConnectionToken(sql, accountId, 'instagram')`, `reportConnectionFailure(sql, connectionId, err)` (não `setConnectionStatus`). Kinds de erro de D: `auth | permission | rate_limited | invalid | not_found | transient`.
- Escopo de insights: `instagram_business_manage_insights`.
- Métricas pedidas, verbatim:
  `FEED: ['views','reach','likes','comments','shares','saved','reposts','follows','profile_visits']`;
  `REELS: ['views','reach','likes','comments','shares','saved','reposts','ig_reels_avg_watch_time','ig_reels_video_view_total_time','reels_skip_rate']`. `STORY`/`AD` ignorados; `impressions` nunca.
- Mapa de colunas: `saved → saves`, `ig_reels_avg_watch_time → avg_watch_ms`, `ig_reels_video_view_total_time → total_watch_ms`, `reels_skip_rate → skip_rate`; `views/likes/comments/shares/reach/reposts/follows/profile_visits` com o mesmo nome.
- Constantes (`packages/jobs/src/config.ts`, bloco `// C2`): `OFFICIAL_INSIGHTS_CRON = '0 4 * * *'`, `OFFICIAL_WINDOW_DAYS = SYNC_WINDOW_DAYS`, `OFFICIAL_MEDIA_LIMIT = 50`, `OFFICIAL_USAGE_STOP_PCT = 90`, `OFFICIAL_PREFERRED_HOURS = 72`, `OFFICIAL_INSIGHTS_EXPIRE_SECONDS = 15 * 60`, `OFFICIAL_INSIGHTS_CONCURRENCY = 2`.
- Nenhuma tool MCP nova (testes que contam tools não mudam). Meta nunca chamada em teste: fetch injetado com fixtures em `packages/integrations/fixtures/official/ig-*.json` (pasta e prefixo de D).
- Escrita só por `packages/jobs` (conexão privilegiada); nenhum grant de escrita novo. View nova com `security_invoker = true`, `grant select ... to authenticated, app_user`.
- Arquivos compartilhados: acrescentar só no próprio bloco `// C2 — métricas oficiais` (`queues.ts`, `boss.ts`, `config.ts`, `domain.ts`, `instagram.ts`, `CLAUDE.md`); nunca reordenar.
- Copy (pt-BR, verbatim): "até 48h de atraso"; painel sem conexão: "Conecte o Instagram para ver alcance, salvamentos e tempo assistido" com link para `/conectar/redes`.
- Commits por task com pathspec: `git commit -m "..." -- <paths>`, mensagem terminando em `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Testes no banco compartilhado nunca dependem de tabela vazia nem apagam dados globais; funções que varrem todas as companies ganham `scope: { companyIds?: string[] }` como `refreshConnections`.

## Review Focus

1. **Mesmo shortcode em outra company** (alguém acompanha a pessoa como rival): o job só grava no `post` da própria company **e** da própria conta. → teste em Task 5.
2. **Retry depois de falha parcial** (`transient` na 3ª mídia): a nova tentativa não duplica snapshot de post nem de conta e completa só o que faltou. → teste em Task 5.
3. **Virada do dia em São Paulo:** snapshot oficial gravado às 23h30 SP não conta como "já gravado hoje" no job das 4h do dia seguinte (e 01h UTC ainda é o dia anterior em SP). → teste em Task 5.
4. **Header de uso ausente ou malformado:** `usage()` devolve `null`s e o job segue (nunca para por cota sem header). → teste em Task 3.
5. **Uma métrica não suportada derruba só a mídia** (Graph devolve `code 100` para reel antigo/post de antes da conta profissional): a mídia é pulada, as outras são gravadas e o job não lança. → teste em Task 5.

---

### Task 1: Migration de colunas, view e resumo oficial

**Files:**
- Create: `supabase/migrations/20261024000600_insights_oficiais.sql`
- Modify: `packages/db/src/schema/domain.ts` (tabelas `accountSnapshot`, `post`, `postSnapshot`: colunas com comentário `// C2 — métricas oficiais`)
- Test: `packages/db/test/insights-oficiais.test.ts`

**Interfaces:**
- Produces (SQL):
  - `post_snapshot`: `source text not null default 'apify'` + `constraint post_snapshot_source_check check (source in ('apify','official'))`, `reach int`, `saves int`, `reposts int`, `follows int`, `profile_visits int`, `avg_watch_ms int`, `total_watch_ms bigint`, `skip_rate numeric`.
  - `account_snapshot`: `source text not null default 'apify'` + `account_snapshot_source_check` igual.
  - `post`: `official_metrics_at timestamptz`.
  - Índice `post_snapshot_official_idx on public.post_snapshot (post_id, captured_at desc) where source = 'official'`.
  - View `public.post_latest_official` (`security_invoker = true`): `distinct on (s.post_id)` o snapshot `official` mais recente; colunas `company_id, post_id, captured_at, views, likes, comments, shares, reach, saves, reposts, follows, profile_visits, avg_watch_ms, total_watch_ms, skip_rate`. `revoke all ... from public, anon`; `grant select ... to authenticated, app_user`.
  - `public.official_summary(p_account_id uuid, p_from timestamptz, p_to timestamptz)` → `table (posts_with_data int, reach bigint, saves bigint, shares bigint, follows bigint, profile_visits bigint, median_reach numeric, median_avg_watch_ms numeric, last_captured_at timestamptz)`; posts da conta com `posted_at` em `[p_from, p_to)` e linha na view; sempre 1 linha (`posts_with_data = 0` sem dado). `language sql stable security invoker set search_path = ''`, `revoke all from public, anon`, `grant execute to authenticated, app_user`.
  - Drizzle: `source`, `reach`, `saves`, `reposts`, `follows`, `profileVisits`, `avgWatchMs`, `totalWatchMs` (`bigint` mode number), `skipRate` (`numeric`) em `postSnapshot`; `source` em `accountSnapshot`; `officialMetricsAt` em `post`. Índice parcial descrito em `postSnapshot`.

- [ ] **Step 1: Write the failing test** `packages/db/test/insights-oficiais.test.ts` (padrão de `curva-post.test.ts`: company própria por teste, `adminSql` para semear, `withUser`/claims para ler como usuário):
  - `post_snapshot.source` default `'apify'`; insert com `source = 'x'` rejeita (`post_snapshot_source_check`).
  - `post_latest_official` devolve só o oficial mais recente por post (2 oficiais + 1 apify mais novo → o oficial mais novo), com `reach`, `saves`, `avg_watch_ms` certos.
  - `official_summary(conta, from, to)`: 3 posts no período, 2 com oficial (`reach` 1000 e 3000, `avg_watch_ms` 4000 e null) → `posts_with_data = 2`, `reach = 4000`, `median_reach = 2000`, `median_avg_watch_ms = 4000`; post fora do período não entra; conta sem oficial → `posts_with_data = 0` e somas nulas.
  - RLS: usuário de outra company lê 0 linhas da view e `official_summary` dá `posts_with_data = 0`.
  - `pg_class.reloptions` da view contém `security_invoker=true`; `official_summary` com `prosecdef = false` e `proconfig` com `search_path=""`.
- [ ] **Step 2: Run** `pnpm --filter @repo/db test test/insights-oficiais.test.ts` — Expected: FAIL (coluna/view inexistente).
- [ ] **Step 3: Write the migration and the Drizzle columns.** Aplicar: `docker exec -i supabase_db_creatorhub psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261024000600_insights_oficiais.sql`.
- [ ] **Step 4: Run** `pnpm --filter @repo/db test test/insights-oficiais.test.ts test/drift.test.ts` — Expected: PASS (drift pode falhar só por objetos de E: reportar, não corrigir).
- [ ] **Step 5: Commit** `git commit -m "feat(db): métricas oficiais no post_snapshot/account_snapshot, post_latest_official e official_summary (C2)" -- supabase/migrations/20261024000600_insights_oficiais.sql packages/db/src/schema/domain.ts packages/db/test/insights-oficiais.test.ts`

### Task 2: Preferência de fonte na curva e nos seguidores

**Files:**
- Create: `supabase/migrations/20261024000601_fonte_preferida.sql`
- Test: `packages/db/test/insights-oficiais.test.ts` (novo `describe('preferência de fonte')`)

**Interfaces:**
- Consumes: colunas `source` da Task 1; funções de C1 (`20261024000300`, `20261024000301`) e `followers_series` (`20261017000003`).
- Produces:
  - `drop function public.post_growth(uuid[])` + `create` com a mesma lista de colunas **mais `source text`** no fim; grants iguais aos de C1.
  - Regra do lateral (em `post_growth` e `post_value_at_day`): dentro da faixa do marco, `order by (ps.source = case when d.day = 1 then 'apify' else 'official' end) desc, ps.captured_at desc limit 1`.
  - `create or replace` de `post_value_at_day(uuid,int)`, `followers_series(...)` e `followers_daily(...)` com a mesma assinatura; dentro do dia de SP, `order by ..., (s.source = 'official') desc, s.captured_at desc` (no `prior` do `followers_daily` também).
  - `post_growth_baseline` não muda (chama `post_value_at_day`).

- [ ] **Step 1: Write the failing tests:**
  - Post com `posted_at = now() − 10 dias`; no marco 1 um `apify` (views 100) e um `official` mais recente (views 90) → `post_growth` dia 1 `value = 100`, `source = 'apify'`; no marco 7 um `official` (views 700) e um `apify` mais recente (views 650) → dia 7 `value = 700`, `source = 'official'`; `post_value_at_day(id, 7) = 700`.
  - Marco só com `apify` → usa o `apify` (`source = 'apify'`).
  - `followers_daily`: no mesmo dia SP, `official` 1000 às 04h e `apify` 990 às 05h → `followers = 1000`; o líquido do dia seguinte usa 1000 como anterior. `followers_series` idem.
- [ ] **Step 2: Run** `pnpm --filter @repo/db test test/insights-oficiais.test.ts` — Expected: FAIL (`source` não existe no retorno; valores do mais recente).
- [ ] **Step 3: Write the migration and apply it** (mesmo `docker exec`).
- [ ] **Step 4: Run** `pnpm --filter @repo/db test test/insights-oficiais.test.ts test/curva-post.test.ts test/seguidores-por-dia.test.ts test/frontend.test.ts` — Expected: PASS (as de C1 continuam verdes).
- [ ] **Step 5: Commit** `git commit -m "feat(db): curva e seguidores preferem a fonte certa (oficial, exceto no marco 1) (C2)" -- supabase/migrations/20261024000601_fonte_preferida.sql packages/db/test/insights-oficiais.test.ts`

### Task 3: Cliente — insights, contadores do perfil e uso da cota

**Files:**
- Create: `packages/integrations/src/official/instagram-insights.ts`
- Modify: `packages/integrations/src/official/instagram.ts` (bloco `// C2 — insights`; `call` ganha 4º parâmetro opcional `onHeaders?: (h: Headers) => void`, chamado antes da checagem de erro)
- Modify: `packages/integrations/src/official/errors.ts` (`80002` em `IG_RATE`)
- Modify: `packages/integrations/src/index.ts` (exports)
- Create fixtures: `packages/integrations/fixtures/official/ig-profile-stats.json`, `ig-insights-reel.json`, `ig-insights-feed.json`, `ig-insights-total-value.json`, `ig-error-80002.json`, `ig-error-100-unsupported.json` (sintéticas, nomes de campo reais da Graph)
- Test: `packages/integrations/test/official-instagram-insights.test.ts`

**Interfaces:**
- Produces (`instagram-insights.ts`):
  - `export const MEDIA_METRICS = { FEED: [...], REELS: [...] } as const` (listas das Global Constraints).
  - `export function mediaMetricsFor(m: Pick<IgMedia, 'mediaType' | 'mediaProductType'>): readonly string[] | null` — `REELS` se `mediaProductType === 'REELS'`; `null` se `STORY`/`AD`; `FEED` para `FEED` ou produto nulo.
  - `export function parseInsights(body: unknown, metrics: readonly string[]): Record<string, number | null>` — por `name`, `values[0].value` ou `total_value.value`; ausente ou não numérico → `null`; toda métrica pedida vira chave.
  - `export type OfficialPostMetrics = { views; likes; comments; shares; reach; saves; reposts; follows; profileVisits; avgWatchMs; totalWatchMs; skipRate }` (todos `number | null`) e `export function toPostMetrics(i: Record<string, number | null>): OfficialPostMetrics` (mapa das Global Constraints).
  - `export type IgUsage = { appPct: number | null; bucPct: number | null }` e `export function parseUsage(h: Headers): IgUsage | null` — `X-App-Usage` `{call_count,total_cputime,total_time}` → máximo; `X-Business-Use-Case-Usage` `{ "<id>": [{call_count,total_cputime,total_time,...}] }` → máximo de todas as entradas; sem os dois headers → `null`; JSON inválido → o campo `null`.
- Produces (`InstagramOfficial`, bloco C2):
  - `getProfileStats(): Promise<{ userId: string; username: string; name: string | null; followers: number | null; follows: number | null; mediaCount: number | null }>` — `GET /me?fields=user_id,username,name,followers_count,follows_count,media_count`.
  - `getMediaInsights(mediaId: string, metrics: readonly string[]): Promise<Record<string, number | null>>` — `GET /{mediaId}/insights?metric=<csv>` + `parseInsights`.
  - `usage(): IgUsage` — último uso visto em qualquer resposta (sucesso ou erro) do cliente; `{ appPct: null, bucPct: null }` antes da 1ª chamada ou quando a resposta não trouxe header (não herda o anterior).

- [ ] **Step 1: Write the failing tests** (usar `fakeFetch`/`officialFixture` de `test/official-fetch.ts`):
  - `mediaMetricsFor`: REELS → lista REELS; `{ mediaType: 'CAROUSEL_ALBUM', mediaProductType: 'FEED' }` → FEED; `VIDEO` com produto `null` → FEED; `STORY` e `AD` → `null`.
  - `getMediaInsights('1790', MEDIA_METRICS.REELS)` com `ig-insights-reel.json`: URL `/v24.0/1790/insights`, `metric` = CSV na ordem da lista, `access_token` presente; resultado com `ig_reels_avg_watch_time` numérico e métrica ausente no corpo → `null`.
  - `ig-insights-total-value.json` (forma `total_value`) → valores lidos.
  - `toPostMetrics`: `saved → saves`, `reels_skip_rate → skipRate`, `ig_reels_video_view_total_time → totalWatchMs`.
  - Erros: `ig-error-80002.json` → `OfficialApiError` `kind 'rate_limited'`; `ig-error-100-unsupported.json` → `kind 'invalid'`, `code '100'`; `ig-error-190-463.json` → `'auth'`.
  - `usage()`: header BUC 50% → `bucPct 50`; header BUC 95% numa resposta 400 (`80002`) → `bucPct 95` depois do throw; `X-App-Usage` `{"call_count":12,"total_time":40,"total_cputime":3}` → `appPct 40`; **sem header → `{ appPct: null, bucPct: null }`; header `"lixo"` → `null` no campo, sem lançar.**
  - `getProfileStats` com `ig-profile-stats.json` → `followers` numérico; `followers_count` ausente → `null`.
- [ ] **Step 2: Run** `pnpm --filter @repo/integrations test test/official-instagram-insights.test.ts` — Expected: FAIL (export inexistente).
- [ ] **Step 3: Implement** os helpers, os três métodos e o `onHeaders`.
- [ ] **Step 4: Run** `pnpm --filter @repo/integrations test` — Expected: PASS (as de D, `official-instagram`/`official-errors`, continuam verdes).
- [ ] **Step 5: Commit** `git commit -m "feat(integrations): insights de mídia, contadores do perfil e uso da cota no cliente oficial do Instagram (C2)" -- packages/integrations/src packages/integrations/fixtures/official packages/integrations/test/official-instagram-insights.test.ts`

### Task 4: Oficial vence o Apify nas métricas do post

**Files:**
- Modify: `packages/jobs/src/config.ts` (bloco `// C2 — métricas oficiais` com todas as constantes das Global Constraints)
- Modify: `packages/jobs/src/store/posts.ts` (`upsertPosts`)
- Test: `packages/jobs/test/sync.test.ts`

**Interfaces:**
- Produces: em `upsertPosts`, no `onConflictDoUpdate`, `views/likes/comments/shares/metrics_updated_at` viram `case when post.official_metrics_at > excluded.metrics_updated_at - interval '${OFFICIAL_PREFERRED_HOURS} hours' then post.<col> else <regra atual> end` (regra atual: `keepKnown` nas métricas, `excluded` no `metrics_updated_at`). O `post_snapshot` do Apify continua sendo gravado (sai com `source` default `'apify'`).

- [ ] **Step 1: Write the failing tests** em `sync.test.ts`:
  - Post com `views 5000`, `official_metrics_at = FIXED_NOW − 10h`; sync do Apify com `views 4200` → `post.views = 5000`, `metrics_updated_at` inalterado, e um `post_snapshot` novo com `views 4200` e `source = 'apify'`.
  - Com `official_metrics_at = FIXED_NOW − 73h` → `post.views = 4200` e `metrics_updated_at = FIXED_NOW`.
  - Sem `official_metrics_at` → comportamento de hoje (teste existente continua).
- [ ] **Step 2: Run** `pnpm --filter @repo/jobs test test/sync.test.ts` — Expected: FAIL no primeiro caso.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter @repo/jobs test test/sync.test.ts test/ingest.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(jobs): oficial com menos de 72h segura as métricas do post contra o Apify (C2)" -- packages/jobs/src/config.ts packages/jobs/src/store/posts.ts packages/jobs/test/sync.test.ts`

### Task 5: Job `official_insights`

**Files:**
- Create: `packages/jobs/src/handlers/official-insights.ts`
- Modify: `packages/jobs/test/fakes-official.ts` (`fakeInstagramOfficial` ganha `getProfileStats`, `getMediaInsights`, `usage` com padrões de fixture)
- Test: `packages/jobs/test/official-insights.test.ts`

**Interfaces:**
- Consumes: `getConnectionToken`, `reportConnectionFailure`, `safeErrorText` (`connections/store.ts`); `deps.connections?.instagram?.client(token)`; `mediaMetricsFor`, `toPostMetrics`, `OfficialApiError` (Task 3); constantes (Task 4); `insertConnection` de `test/publish-helpers.ts` (com `scopes: ['instagram_business_manage_insights']`).
- Produces:
  - `export type OfficialInsightsData = { companyId: string; accountId: string }`
  - `export type OfficialInsightsResult = { outcome: 'done' | 'skipped' | 'stopped' | 'connection_failed'; written: number; skipped: number; remaining: number }`
  - `export async function officialInsights(deps: JobDeps, data: OfficialInsightsData): Promise<OfficialInsightsResult>`

Fluxo (spec C2 "Job `official_insights`", adaptado a D):
1. Conta da company com `kind = 'own'`, `platform = 'instagram'`, `status = 'active'`, senão `skipped`. Sem `deps.connections?.instagram` → `skipped`.
2. `getConnectionToken(sql, accountId, 'instagram')`; `null` ou sem `instagram_business_manage_insights` em `scopes` → `skipped` (log, sem chamar a rede).
3. `getProfileStats()` → `account_snapshot` com `source 'official'`, `followers`, `following = follows`, `post_count = mediaCount`, `display_name = name`, `platform_data = { source: 'official', ig_user_id }`, `captured_at = deps.now()` — **só se não houver `account_snapshot` `official` da conta no mesmo dia de SP**.
4. `listRecentMedia(token.externalUserId, OFFICIAL_MEDIA_LIMIT)`, filtra `timestamp >= now − OFFICIAL_WINDOW_DAYS`; veio cheio e a mais antiga ainda está na janela → `console.warn('official_insights: limite de 50 atingido em @x')`.
5. Para cada mídia com `mediaMetricsFor ≠ null`: `post` por `company_id = data.companyId and account_id = data.accountId and platform = 'instagram' and external_id = shortcode`; sem post ou já com `post_snapshot` `official` no mesmo dia de SP (`(captured_at at time zone 'America/Sao_Paulo')::date`) → `skipped++`. Senão `getMediaInsights` e, numa transação: insert `post_snapshot` (`source 'official'` + `toPostMetrics`) e `update post set views = coalesce(new, views)` (idem likes/comments/shares), `official_metrics_at = metrics_updated_at = now`.
6. Depois de cada chamada, `usage()`: `max(appPct, bucPct) >= OFFICIAL_USAGE_STOP_PCT` → `outcome 'stopped'`, `remaining` = mídias não tentadas, log.

Erros (`OfficialApiError.kind`): `auth` ou `permission` em qualquer chamada → `reportConnectionFailure(sql, token.connectionId, err)`, `outcome 'connection_failed'`, sem lançar; `rate_limited` → `'stopped'`, sem lançar; `invalid`/`not_found` numa mídia → pula a mídia; `transient` numa mídia → segue as outras e, no fim, lança (o retry só refaz o que faltou); `transient` em `getProfileStats`/`listRecentMedia` → lança. Erro logado sempre por `safeErrorText`.

- [ ] **Step 1: Write the failing tests** (`official-insights.test.ts`; company nova por teste; `deps.connections = fakeConnections({ instagram: fake })`; `useTestKeys()`):
  - reel + carrossel conhecidos → 2 `post_snapshot` `official` com `reach`, `saves`, `avg_watch_ms` (só o reel), `follows` (só o feed); `post.views` = oficial, `official_metrics_at = now`; 1 `account_snapshot` `official` com `followers` e `platform_data.ig_user_id`. `getMediaInsights` do reel recebe `MEDIA_METRICS.REELS`.
  - shortcode desconhecido e `STORY` → pulados, sem `getMediaInsights` para eles; mídia de 31 dias → não consultada.
  - **Mesmo shortcode em outra company (conta rival) → só o post da company do job ganha snapshot.**
  - Rodar duas vezes no mesmo `now` → continua 1 snapshot por post e 1 de conta.
  - **Retry parcial:** 1ª rodada com `transient` na 2ª de 3 mídias → lança, 2 gravadas; 2ª rodada sem erro → 3 no total, `getMediaInsights` chamado só para a que faltou.
  - **Virada do dia SP:** snapshot oficial semeado em `2026-10-14T02:30:00Z` (23h30 SP do dia 13) e `now = 2026-10-14T07:00:00Z` → grava de novo; semeado em `2026-10-14T03:30:00Z` (00h30 SP do 14) → pula.
  - **`invalid` (code 100) numa mídia → pulada, as outras gravadas, sem lançar.**
  - `auth` (`ig-error-190-463`) em `getProfileStats` → conexão `expired` com `last_error` sem o token, `outcome 'connection_failed'`, não lança. `permission` → `last_error` gravado, status segue `active`, não lança.
  - Sem o escopo de insights → `skipped` e o fake sem nenhuma chamada.
  - `usage()` com `bucPct 95` depois da 1ª mídia → `outcome 'stopped'`, `remaining = 1` (de 2), só 1 snapshot.
  - `rate_limited` numa mídia → `'stopped'`, não lança.
- [ ] **Step 2: Run** `pnpm --filter @repo/jobs test test/official-insights.test.ts` — Expected: FAIL (módulo inexistente).
- [ ] **Step 3: Implement** o handler e os métodos novos do fake.
- [ ] **Step 4: Run** `pnpm --filter @repo/jobs test test/official-insights.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(jobs): official_insights grava os insights oficiais do Instagram nas séries (C2)" -- packages/jobs/src/handlers/official-insights.ts packages/jobs/test/fakes-official.ts packages/jobs/test/official-insights.test.ts`

### Task 6: Cron diário, filas e registro dos workers

**Files:**
- Modify: `packages/jobs/src/handlers/daily.ts` (`dailyOfficialInsights`)
- Modify: `packages/jobs/src/queues.ts`, `packages/jobs/src/boss.ts`, `packages/jobs/src/index.ts` (blocos `// C2 — métricas oficiais`)
- Test: `packages/jobs/test/official-insights.test.ts` (`describe('dailyOfficialInsights')`), `packages/jobs/test/boss.test.ts`

**Interfaces:**
- Produces:
  - `QUEUES.daily_official_insights`, `QUEUES.official_insights` (fora de `JOB_QUEUES`: sem linha em `job`).
  - `export async function dailyOfficialInsights(deps: JobDeps, scope: { companyIds?: string[] } = {}): Promise<number>` — conta enfileirada por conta `own`/`instagram`/`active` com `platform_connection` `status = 'active'` e `'instagram_business_manage_insights' = any(scopes)`; `deps.enqueue('official_insights', { companyId, accountId })`; falha numa não para as outras; sem `deps.connections?.instagram` → 0.
  - `QUEUE_CONFIG`: `['daily_official_insights', retries]`, `['official_insights', { ...retries, policy: 'exclusive', expireInSeconds: OFFICIAL_INSIGHTS_EXPIRE_SECONDS }]`.
  - `bossEnqueue`: `official_insights` → `singletonKey = accountId` (um por conta na fila ou rodando; o "mesmo dia" é checado no handler).
  - `registerWorkers`: `boss.work('official_insights', { localConcurrency: OFFICIAL_INSIGHTS_CONCURRENCY }, ...)` e `daily_official_insights`.
  - `scheduleCrons`: com `deps?.connections?.instagram`, `schedule('daily_official_insights', OFFICIAL_INSIGHTS_CRON, null, { tz: CRON_TZ })`; sem, `unschedule` tolerando "not found" (padrão de `D_CRONS`).
  - `index.ts` exporta `officialInsights`, `dailyOfficialInsights` e os tipos.

- [ ] **Step 1: Write the failing tests:**
  - `dailyOfficialInsights(deps, { companyIds: [mine…] })` enfileira só a conta own/instagram/active com conexão ativa e escopo; não enfileira: conexão `expired`, conexão sem escopo de insights, conta `rival`, conta LinkedIn, conta `paused`. Uma falha de `enqueue` não impede a próxima.
  - `boss.test.ts`: fila `official_insights` criada com `policy 'exclusive'` e `expire_seconds = 900`; `bossEnqueue` manda `singletonKey = accountId`; `scheduleCrons` com `connections.instagram` agenda `daily_official_insights` às `0 4 * * *` em `America/Sao_Paulo`, e sem ele não agenda.
- [ ] **Step 2: Run** `pnpm --filter @repo/jobs test test/official-insights.test.ts test/boss.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter @repo/jobs test && pnpm --filter @repo/jobs typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(jobs): cron daily_official_insights às 4h e fila official_insights por conta (C2)" -- packages/jobs/src packages/jobs/test/official-insights.test.ts packages/jobs/test/boss.test.ts`

### Task 7: `get_post` com o oficial e a fonte

**Files:**
- Modify: `packages/core/src/growth.ts` (`GrowthPoint.source: 'apify' | 'official' | null`)
- Modify: `packages/core/src/mcp/tools/posts.ts` (`get_post`)
- Test: `packages/core/test/mcp/posts.test.ts`, `packages/core/test/mcp/posts-growth.test.ts`

**Interfaces:**
- Consumes: `post_latest_official`, colunas da Task 1, `post_growth.source` da Task 2.
- Produces (`get_post` output):
  - `official: { captured_at: string, views, reach, saves, shares, reposts, follows, profile_visits, avg_watch_seconds, total_watch_seconds, skip_rate } | null` — cada métrica por `metricWithReason` (com `_null_reason`); ms → segundos com 1 casa; em `format = 'reel'`, `follows`/`profile_visits` nulos com `not_exposed_by_platform`; nos outros formatos, `avg_watch_seconds`/`total_watch_seconds`/`skip_rate` nulos com `not_exposed_by_platform`. Exportar `OfficialPost` (Zod) para reuso.
  - `snapshots[]`: `source: 'apify' | 'official'` + `reach, saves, reposts, follows, profile_visits, avg_watch_seconds, total_watch_seconds, skip_rate` (nullable, sem `_null_reason`).
  - `growth.points[].source` nullable.
  - Linha do `summary` (só com `official`), omitindo métrica nula: `Oficial (até 48h de atraso): alcance 8,1 mil, 312 salvamentos, 95 compartilhamentos, 41 seguidores, 7,4 s assistidos em média.`
  - Descrição da tool cita `official` (alcance, salvamentos, tempo assistido; só Instagram próprio conectado).

- [ ] **Step 1: Write the failing tests:**
  - Reel com snapshot oficial (`avg_watch_ms 7400`, `reach 8100`, `saves 312`) → `official.avg_watch_seconds = 7.4`, `follows = null` com `follows_null_reason = 'not_exposed_by_platform'`; `summary` contém `Oficial (até 48h de atraso): alcance 8,1 mil, 312 salvamentos`.
  - Carrossel oficial → `skip_rate_null_reason = 'not_exposed_by_platform'`, `follows` numérico.
  - Post sem oficial → `official = null` e nenhuma linha "Oficial".
  - `snapshots` traz `source` e `reach`; `growth.points` do marco 7 com oficial → `source 'official'`; marco sem ponto → `source null`.
  - O `outputSchema` valida (o teste de protocolo do core passa).
- [ ] **Step 2: Run** `pnpm --filter @repo/core test test/mcp/posts.test.ts test/mcp/posts-growth.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter @repo/core test && pnpm --filter @repo/core typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(core): get_post traz as métricas oficiais e a fonte de cada snapshot e ponto da curva (C2)" -- packages/core/src/growth.ts packages/core/src/mcp/tools/posts.ts packages/core/test/mcp/posts.test.ts packages/core/test/mcp/posts-growth.test.ts`

### Task 8: `get_account_overview` com o resumo oficial

**Files:**
- Modify: `packages/core/src/mcp/tools/accounts.ts`
- Test: `packages/core/test/mcp/accounts.test.ts`

**Interfaces:**
- Consumes: `official_summary` (Task 1).
- Produces:
  - `official: { posts_with_data: number, reach, saves, shares, follows, profile_visits, median_reach, median_avg_watch_seconds, last_captured_at: string | null } | null` — nulo quando a conta não é `own`+`instagram` ou `posts_with_data = 0`; segundos com 1 casa; `last_captured_at` ISO de SP.
  - `followers_source: 'official' | 'apify' | null` — `source` do último `account_snapshot` da conta com `followers` não nulo e `captured_at < to`.
  - Linha do `summary` (só com `official`): `Instagram oficial (até 48h de atraso), {n} posts: alcance {x}, {y} salvamentos, {z} compartilhamentos, {w} seguidores pelos posts; tempo médio assistido {s} s.` (trecho de tempo omitido quando nulo).

- [ ] **Step 1: Write the failing tests:** conta own/instagram com 2 posts oficiais no período → `official.posts_with_data = 2`, `reach` somado, `median_avg_watch_seconds` em segundos, `followers_source = 'official'` com snapshot oficial mais novo; conta rival com snapshot oficial semeado → `official = null`; conta LinkedIn → `official = null`, `followers_source = 'apify'`; conta sem snapshot → `followers_source = null`.
- [ ] **Step 2: Run** `pnpm --filter @repo/core test test/mcp/accounts.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter @repo/core test test/mcp/accounts.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(core): get_account_overview traz o resumo oficial e a fonte dos seguidores (C2)" -- packages/core/src/mcp/tools/accounts.ts packages/core/test/mcp/accounts.test.ts`

### Task 9: Web — detalhe do post

**Files:**
- Modify: `apps/web/src/lib/queries/posts.ts` (`PostSnapshotPoint` ganha `source` e as colunas novas; o select de `snapshots` também; `PostGrowthPoint.source`; `toGrowthPoints` copia `source`)
- Create: `apps/web/src/components/library/OfficialPostMetrics.tsx`
- Modify: `apps/web/src/components/library/SnapshotChart.tsx`, `GrowthCurve.tsx`, `PostDetail.tsx`
- Test: `apps/web/test/library/post-detail.test.tsx`, `apps/web/test/library/growth-curve.test.tsx`, `apps/web/test/library/snapshot-chart.test.tsx` (novo)

**Interfaces:**
- Produces:
  - `export function dailySnapshots(s: PostSnapshotPoint[]): PostSnapshotPoint[]` (em `SnapshotChart.tsx`) — um ponto por dia de SP (`TIME_ZONE`): o oficial mais recente do dia, senão o Apify mais recente; ordem crescente. O `SnapshotChart` desenha só esses pontos.
  - `export function latestOfficial(s: PostSnapshotPoint[]): PostSnapshotPoint | null`.
  - `<OfficialPostMetrics snapshots format />` — título "Métricas oficiais", `MetricCard`s Alcance, Salvamentos, Compartilhamentos, Reposts e, no feed, Seguidores e Visitas ao perfil; no reel, Tempo médio assistido (`7,4 s`) e Taxa de pulo (`%`); legenda "Instagram oficial · até 48h de atraso · atualizado {formatRelative}". Sem oficial → não renderiza nada.
  - `GrowthCurve`: ponto com `source === 'official'` mostra o selo "oficial".

Antes de escrever, ler o guia em `apps/web/node_modules/next/dist/docs/` (Next 16).

- [ ] **Step 1: Write the failing tests:**
  - `dailySnapshots`: dois do mesmo dia SP (Apify 10h, oficial 07h) → 1 ponto, o oficial; Apify às 23h30 SP e oficial às 00h30 SP do dia seguinte → 2 pontos.
  - Detalhe de reel com snapshot oficial → "Métricas oficiais", "até 48h de atraso" e "7,4 s"; sem "Seguidores". Post sem oficial → sem "Métricas oficiais".
  - `GrowthCurve` com um ponto `source: 'official'` → selo "oficial" só nele.
- [ ] **Step 2: Run** `pnpm --filter web test test/library` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test && pnpm --filter web typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(web): métricas oficiais no detalhe do post, gráfico por dia preferindo o oficial e selo na curva (C2)" -- apps/web/src/lib/queries/posts.ts apps/web/src/components/library apps/web/test/library`

### Task 10: Web — painel do dashboard

**Files:**
- Modify: `apps/web/src/lib/queries/dashboard.ts` (`useOfficialSummary`)
- Create: `apps/web/src/components/dashboard/OfficialMetrics.tsx`
- Modify: `apps/web/src/app/(app)/page.tsx` (painel abaixo do `MetricsRow`)
- Test: `apps/web/test/dashboard/official-metrics.test.tsx`

**Interfaces:**
- Consumes: `official_summary` (Task 1), `useNetworks(companyId)` de D (`connections[].platform/status/can_read_insights`), `useAccounts`.
- Produces:
  - `export type OfficialSummary = { posts_with_data: number; reach: number | null; saves: number | null; shares: number | null; follows: number | null; profile_visits: number | null; median_reach: number | null; median_avg_watch_ms: number | null; last_captured_at: string | null }`
  - `export function useOfficialSummary(companyId: string, accountId: string | null, range: DashboardRange): UseQueryResult<OfficialSummary | null>` — chave debaixo de `dashboardKey(companyId, 'official', ...)`; `enabled` só com `accountId`.
  - `<OfficialMetrics companyId accountId range />` — `accountId` = conta `own` de Instagram. Estados: `posts_with_data > 0` → `MetricCard`s Alcance, Salvamentos, Compartilhamentos, Seguidores pelos posts, Tempo médio assistido (reels, `s`) + "Instagram oficial · até 48h de atraso · atualizado {formatRelative(last_captured_at)}"; sem conexão IG ativa com `can_read_insights` → "Conecte o Instagram para ver alcance, salvamentos e tempo assistido" com `Link` para `/conectar/redes`; conectado sem dado → "Conectado. As métricas oficiais chegam na próxima coleta, às 4h."
  - Na página: renderiza só com filtro de rede `null` ou `'instagram'` e com conta `own` de Instagram.

- [ ] **Step 1: Write the failing tests** (Supabase mockado como em `dashboard.test.tsx`): com dados → "Alcance" e "até 48h de atraso"; sem conexão → link `/conectar/redes` com o texto exato; conectado sem dados → "próxima coleta"; `?rede=linkedin` → painel ausente.
- [ ] **Step 2: Run** `pnpm --filter web test test/dashboard` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test test/dashboard` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(web): painel de métricas oficiais do Instagram no dashboard (C2)" -- apps/web/src/lib/queries/dashboard.ts apps/web/src/components/dashboard/OfficialMetrics.tsx "apps/web/src/app/(app)/page.tsx" apps/web/test/dashboard/official-metrics.test.tsx`

### Task 11: Gravador de fixtures, tipos, CLAUDE.md e verificação final

**Files:**
- Modify: `packages/integrations/scripts/record-fixtures.ts` (modo `IG_OFFICIAL_TOKEN=...`: grava `ig-profile-stats.json`, a página de `listRecentMedia` e os insights de um reel e de um post de feed; roda e termina, nunca em teste)
- Modify: `apps/web/src/lib/database.types.ts` (`pnpm --filter web gen:types`; se o banco compartilhado trouxer objetos de E, tirar esses trechos à mão e manter só os de C2)
- Modify: `CLAUDE.md` (seção C2 do spec, adaptada: 30 dias, `reportConnectionFailure`, `listRecentMedia` com 50, `JobDeps.connections`, fixtures em `fixtures/official/ig-*`; e um item em "Pendente antes de produção (C2)": `db push` de `20261024000600`/`601` antes do merge, conferir linhas `official` na manhã seguinte, avisar A da `post_latest_official`)
- Modify: `packages/integrations/fixtures/README.md` (linha das fixtures oficiais de C2)

- [ ] **Step 1: Implement** o modo do script e as docs; regerar os tipos.
- [ ] **Step 2: Rebase** se `origin/main` andou: `git fetch origin && git rebase origin/main` (resolver só nos blocos C2; reaplicar migrations novas de outros com o `docker exec`, sem reset).
- [ ] **Step 3: Run** `pnpm build && pnpm typecheck && pnpm test` — Expected: tudo verde (falha só de drift com objetos de E é aceitável e reportada; teste que estoura tempo sob carga é rodado sozinho antes de contar como regressão).
- [ ] **Step 4: Commit** `git commit -m "docs: métricas oficiais do Instagram (C2) no CLAUDE.md, gravador de fixtures e tipos regerados" -- CLAUDE.md packages/integrations/scripts/record-fixtures.ts packages/integrations/fixtures/README.md apps/web/src/lib/database.types.ts`

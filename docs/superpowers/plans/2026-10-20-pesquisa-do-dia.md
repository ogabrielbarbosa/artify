# Pesquisa do dia Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Todo dia às 4h (e sob demanda), cada company recebe um Top 10 de temas que valem vídeo, coletados de X, Reddit, notícias e GitHub Trending e avaliados pelo Gemini como a skill `daily-content-researcher`, visível na Biblioteca e no MCP, virando card com um clique; o fluxo de subreddits cadastrados sai.

**Architecture:** Novo job `research_day` em `packages/jobs` (contexto → plano Gemini → coleta paralela das 4 fontes → avaliação Gemini → gravação numa transação). Três tabelas novas (`research_run`, `research_item`, `research_idea`) só escritas por workers. `core` ganha a ação `runDailyResearch` e a consulta `getDailyResearch`; api, MCP e web só ligam. O web lê pelo PostgREST.

**Tech Stack:** TypeScript, Supabase/Postgres + RLS, Drizzle, pg-boss, Hono, MCP SDK, Next.js 16, TanStack Query, Apify, `@google/genai`, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-20-pesquisa-do-dia-design.md` (leia antes de cada task) e `CLAUDE.md` (regras de sempre).

## Global Constraints

- Node 22 (`nvm use`), pnpm 10. Testes só no Supabase local (`pnpm exec supabase start`; `pnpm exec supabase db reset` depois da migration). Nunca rodar teste nem `db reset` contra a nuvem.
- Apify e Gemini nunca são chamados em teste: fakes com fixtures em `packages/integrations/fixtures/`.
- Só `packages/jobs` escreve nas tabelas `research_*` (conexão de serviço). `core` acessa como usuário (`withUser`). Nenhuma tool usa service role.
- Views novas `security_invoker = true`; policies de select `to authenticated, app_user` usando `current_company_ids()`; nada de `auth.uid()`.
- Fuso: `America/Sao_Paulo` para `run_date`, cron e "hoje".
- Cron: `DAILY_RESEARCH_CRON = '0 4 * * *'`.
- `job.kind` novo: `'research_day'`; `'sync_reddit'` continua aceito no check.
- Fontes: `x | reddit | web | github`. Actor X: `apidojo/tweet-scraper` (id `61RPP7dywgiy0JPD0`), `maxItems` = 30 × nº de buscas, `sort: 'Top'`, `includeSearchTerms: true`, `start` = ontem, `end` = hoje (`YYYY-MM-DD`), sem `tweetLanguage`. Reddit: `fetchTop(subreddits, 15)`. GitHub: `https://github.com/trending?since=daily`, `/trending/python?since=daily`, `/trending/typescript?since=daily`.
- Plano: 4–6 subreddits, 10–14 buscas no X (cada uma com arquétipo 1–8), 3 buscas de notícia. Avaliação: até 10 ideias, decisão `make|maybe`, 1–2 arquétipos, ≥1 ref.
- Dedupe: títulos das ideias dos **2 dias** anteriores (SP) entram no prompt de avaliação.
- Arquétipos (nomes em PT, iguais em toda a UI e no MCP): 1 "Alguém construiu X", 2 "Empresa lançou X", 3 "Ferramenta gratuita", 4 "Correção contrária", 5 "X vs Y", 6 "Nova capacidade", 7 "Choque da indústria", 8 "Automação divertida".
- Decisão na UI: `make` = "Fazer", `maybe` = "Talvez".
- Texto de produto em PT-BR. Pacotes `@repo/*`. Commits com pathspec (outras sessões compartilham o tree) e terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Ajuste ao spec: o card criado a partir de uma ideia **não** copia porquê/ângulo para `content`; o editor do card mostra a ideia de origem (título, porquê, ângulo, links).

## Review Focus

- O `uri` de grounding do Gemini é um redirect `vertexaisearch.cloud.google.com/grounding-api-redirect/…`: deve ser resolvido para o `Location`, e falha de resolução mantém o redirect; nunca usar URL do texto do modelo (teste na Task 3).
- O Gemini planeja subreddit como `r/ChatGPT`, `Some Sub` ou vazio: normaliza (`chatgpt`), descarta inválido; zero válidos → Reddit com `error: 'no_subreddits'` e as outras fontes seguem (teste na Task 4).
- "Pesquisar agora" às 22h30 de SP (01h30 UTC do dia seguinte) grava `run_date` do dia de SP, não do UTC (teste na Task 5).
- Duplo clique em "Pesquisar agora" devolve o mesmo job em vez de criar dois (teste na Task 6).
- Avaliação lança na 1ª tentativa e passa no retry: fica uma run só, sem itens duplicados (teste na Task 5).

---

### Task 1: Migration, schema Drizzle e RLS

**Files:**
- Create: `supabase/migrations/20261020000001_pesquisa_do_dia.sql`
- Modify: `packages/db/src/schema/domain.ts` (tabelas novas, `cardSource` + `'research'`, `jobKinds` + `'research_day'`, `pipelineCard.sourceResearchIdeaId`)
- Test: `packages/db/test/research.test.ts`

**Interfaces:**
- Produces: `schema.researchRun`, `schema.researchItem`, `schema.researchIdea`, `schema.researchSource` (pgEnum `research_source`), `schema.pipelineCard.sourceResearchIdeaId`; colunas como na seção "Dados" do spec (snake_case no banco, camelCase no Drizzle: `runDate`, `sourceStats`, `evaluatedCount`, `skippedRepeats`, `alsoNoted`, `itemIds`, `publishedAt`…).

- [ ] **Step 1: Write the failing tests** em `packages/db/test/research.test.ts`, seguindo `packages/db/test/tenancy.test.ts` (`createTestUser`, `asAuthenticated`, `adminSql`):
  - `company A não lê research_run/item/idea da company B` — admin insere uma run com 1 item e 1 ideia em cada company; `asAuthenticated(A)` vê só as de A nas 3 tabelas.
  - `app_user não escreve em research_*` — insert como `app_user` (via `withUser`) em cada tabela rejeita (`permission denied` ou RLS).
  - `pipeline_card aceita uma fonte só` — insert com `source_post_id` e `source_research_idea_id` juntos viola o check.
  - `research_idea.rank é único por run` — duas ideias rank 1 na mesma run violam unique.
  - `job aceita research_day e ainda aceita sync_reddit`.
- [ ] **Step 2: Run** `pnpm exec supabase db reset && pnpm --filter @repo/db test test/research.test.ts` → FAIL (tabelas não existem).
- [ ] **Step 3: Write the migration** copiando os padrões de `20261012000002_domain.sql` (RLS, grants, unique `(company_id, id)` para FKs compostas) e de `20261016000001_perfil.sql` (troca de `job_kind_check`):
  - enum `research_source`; tabelas e índices do spec; RLS ligada; `grant select` a `authenticated, app_user`; policy select por `company_id = any(current_company_ids())` (mesma forma das policies de `reddit_post`).
  - `alter type card_source add value 'research'`; `pipeline_card.source_research_idea_id` FK `on delete set null` + índice; recriar o check de fonte única incluindo a coluna nova (descubra o nome do check atual na migration de domínio); `grant insert (source_research_idea_id) on pipeline_card to app_user` se as outras colunas de fonte tiverem grant por coluna (siga o que existir).
  - `job_kind_check` com `'research_day'` somado à lista atual.
  - `alter publication supabase_realtime add table public.research_run`.
- [ ] **Step 4: Update** `packages/db/src/schema/domain.ts` espelhando a migration.
- [ ] **Step 5: Run** `pnpm exec supabase db reset && pnpm --filter @repo/db test && pnpm --filter @repo/db typecheck` → PASS.
- [ ] **Step 6: Commit** `feat(db): tabelas da pesquisa do dia`.

### Task 2: Fonte de tendências (X e GitHub Trending)

**Files:**
- Create: `packages/integrations/src/trends/tweets.ts`, `packages/integrations/src/trends/github.ts`, `packages/integrations/src/trends/source.ts`
- Create: `packages/integrations/fixtures/tweets-search.json` (6 tweets em 2 `searchTerm`, 1 item `{ noResults: true }`, 1 retweet), `packages/integrations/fixtures/github-trending.html` (recorte real da estrutura `article.Box-row`, 4 repos, um sem descrição, um sem linguagem)
- Modify: `packages/integrations/src/index.ts`, `packages/integrations/fixtures/README.md`, `packages/integrations/scripts/record-fixtures.ts` (grava tweets com `TWEET_QUERY=...` e o HTML do GitHub)
- Test: `packages/integrations/test/trends.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Tweet = { externalId: string; url: string; text: string; author: string | null; likes: number; retweets: number; replies: number; bookmarks: number; views: number | null; postedAt: Date | null; searchTerm: string | null }
  export function normalizeTweet(raw: unknown): Tweet | null // null: noResults, retweet, sem id/texto
  export type TrendingRepo = { fullName: string; url: string; description: string | null; language: string | null; starsToday: number; stars: number }
  export function parseGithubTrending(html: string): TrendingRepo[]
  export interface TrendsSource {
    searchTweets(a: { queries: string[]; since: string; until: string; perQuery: number }): Promise<Tweet[]>
    fetchGithubTrending(languages: string[]): Promise<TrendingRepo[]> // '' = geral; dedup por fullName
  }
  export function createTrendsSource(token: string, opts?: { runActor?: RunActor; fetch?: typeof fetch }): TrendsSource
  ```

- [ ] **Step 1: Write the failing tests**:
  - `normalizeTweet` da fixture: 6 tweets viram `Tweet` (`text` = `fullText ?? text`, `author` = `author.userName`, métricas `likeCount`/`retweetCount`/`replyCount`/`bookmarkCount`/`viewCount`, `postedAt` parse do `createdAt` estilo `Wed Oct 15 12:00:00 +0000 2026`), `noResults` e retweet → `null`.
  - `searchTweets` chama `runActor('apidojo/tweet-scraper', input)` com `searchTerms` = queries, `maxItems` = queries.length × perQuery, `sort: 'Top'`, `start`/`end`, `includeSearchTerms: true`, e dedup por `externalId`.
  - `parseGithubTrending` da fixture: 4 repos com `fullName` `owner/name`, `url` `https://github.com/owner/name`, `starsToday` de "1,234 stars today" = 1234, `stars` total, nulos onde falta.
  - `fetchGithubTrending(['', 'python'])` busca as duas URLs com o fake `fetch`, dedup por `fullName`; resposta não-200 → lança `Error` com o status.
- [ ] **Step 2: Run** `pnpm --filter @repo/integrations test test/trends.test.ts` → FAIL.
- [ ] **Step 3: Implement** os três arquivos; parse do HTML sem dependência nova (regex por bloco `<article class="Box-row">`, `h2 a[href]`, `p` de descrição, `[itemprop=programmingLanguage]`, link `/stargazers`, "stars today"). Zod no raw do tweet como em `reddit/apify.ts`.
- [ ] **Step 4: Run** testes + `pnpm --filter @repo/integrations typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(integrations): fonte de tendências (X e GitHub Trending)`.

### Task 3: `searchWeb` no Gemini (Google Search grounding)

**Files:**
- Modify: `packages/integrations/src/gemini/client.ts` (interface `AI` + implementação), `packages/jobs/test/fakes.ts` (`fakeAI` aceita `searchWeb`, padrão lança)
- Create: `packages/integrations/fixtures/gemini-grounding.json` (resposta de `generateContent` com `candidates[0].groundingMetadata.groundingChunks` = 3 chunks `web: { uri: <redirect>, title: 'techcrunch.com' }` e `groundingSupports` com `segment.text` e `groundingChunkIndices`)
- Test: `packages/integrations/test/gemini.test.ts`

**Interfaces:**
- Produces (na interface `AI`):
  ```ts
  searchWeb(query: string): Promise<{ summary: string; sources: { url: string; title: string | null; snippet: string | null }[] }>
  ```
  `GeminiOptions` ganha `fetch?: typeof fetch` (só teste; padrão o global).

- [ ] **Step 1: Write the failing tests** (o `vi.mock('@google/genai')` já existente devolve a fixture):
  - `searchWeb chama generateContent com tools googleSearch e o modelo de análise`.
  - `fontes vêm só da groundingMetadata` — texto da resposta cita `https://inventado.com`; `sources` não contém essa URL; `snippet` de cada fonte = textos dos `groundingSupports` que apontam para ela, unidos.
  - `redirect resolvido pelo Location` — fake `fetch` (com `redirect: 'manual'`) devolve 302 `Location: https://techcrunch.com/x` → `url` = essa.
  - `falha ao resolver mantém o redirect` — fake `fetch` lança → `url` = o `uri` original.
  - `sem groundingMetadata → sources vazio, sem lançar`.
- [ ] **Step 2: Run** `pnpm --filter @repo/integrations test test/gemini.test.ts` → FAIL.
- [ ] **Step 3: Implement**; resolução das URLs em paralelo, timeout de 5 s por resolução (`AbortSignal.timeout`), dedup por URL final.
- [ ] **Step 4: Run** testes e `pnpm --filter @repo/integrations typecheck && pnpm --filter @repo/jobs typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(integrations): busca web com grounding no Gemini`.

### Task 4: Passos da pesquisa (contexto, plano, coleta)

**Files:**
- Create: `packages/jobs/src/research/types.ts`, `packages/jobs/src/research/dates.ts`, `packages/jobs/src/research/context.ts`, `packages/jobs/src/research/plan.ts`, `packages/jobs/src/research/collect.ts`, `packages/jobs/src/research/prompts/plan.md`, `packages/jobs/src/research/prompts/archetypes.md` (os 8 arquétipos com hooks, port PT da skill; incluído nos dois prompts)
- Modify: `packages/jobs/src/deps.ts` (`trends: TrendsSource` em `JobDeps`), `packages/jobs/src/config.ts` (constantes abaixo), `packages/jobs/test/fakes.ts` (`fakeTrends({ tweets?, repos?, failTweets?, failGithub? })`, `fakeDeps` inclui `trends`)
- Test: `packages/jobs/test/research-steps.test.ts`

**Interfaces:**
- Consumes: `TrendsSource`, `AI.searchWeb` (Tasks 2–3), `RedditSource.fetchTop`.
- Produces:
  ```ts
  // config.ts
  export const RESEARCH_TWEETS_PER_QUERY = 30
  export const RESEARCH_REDDIT_PER_SUBREDDIT = 15
  export const RESEARCH_GITHUB_LANGUAGES = ['', 'python', 'typescript']
  export const RESEARCH_DEDUP_DAYS = 2
  export const RESEARCH_MAX_ITEMS = { x: 120, reddit: 90, web: 20, github: 35 } // corte por engajamento antes da avaliação
  // dates.ts
  export function saoPauloDate(d: Date): string            // 'YYYY-MM-DD'
  export function addDays(date: string, n: number): string
  // types.ts
  export type ResearchSource = 'x' | 'reddit' | 'web' | 'github'
  export type CollectedItem = { ref: string; source: ResearchSource; url: string; title: string | null; body: string | null; author: string | null; metrics: Record<string, number>; publishedAt: Date | null }
  export type SourceStats = Record<ResearchSource, { count: number; error?: string }>
  export type ResearchContext = { niche: string | null; accounts: { platform: string; displayName: string | null; bio: string | null; category: string | null }[]; topics: string[]; recentIdeaTitles: string[] }
  export const ResearchPlan: z.ZodType<{ subreddits: string[]; x_queries: { archetype: number; query: string }[]; web_queries: string[]; language_note: string }>
  // context.ts
  export function loadResearchContext(sql: Sql, companyId: string, today: string): Promise<ResearchContext | null> // null = sem nicho, sem bio e sem tópicos
  // plan.ts
  export function planResearch(ai: AI, ctx: ResearchContext, today: string): Promise<z.infer<typeof ResearchPlan>> // subreddits normalizados
  // collect.ts
  export function collectSources(deps: Pick<JobDeps, 'reddit' | 'trends' | 'ai'>, plan: z.infer<typeof ResearchPlan>, today: string): Promise<{ items: CollectedItem[]; stats: SourceStats }>
  ```
  Refs: `x1..`, `r1..`, `w1..`, `g1..` na ordem final de cada fonte (depois do corte por `RESEARCH_MAX_ITEMS`, ordenado por engajamento: X likes+retweets+bookmarks, Reddit score, GitHub starsToday). Métricas: X `{likes, retweets, replies, bookmarks, views?}`; Reddit `{score, comments}`; GitHub `{stars_today, stars}`; web `{}`.

- [ ] **Step 1: Write the failing tests**:
  - `saoPauloDate(new Date('2026-10-21T01:30:00Z'))` = `'2026-10-20'`; `addDays('2026-10-01', -2)` = `'2026-09-29'`.
  - `loadResearchContext` (com `newCompany`/`insertAccount` de `test/helpers.ts`): devolve nicho, contas `own`, até 30 tópicos de `post_analysis` dos posts próprios, títulos das ideias com `run_date` em `[today-2, today-1]` (e não as de `today-3`); company sem nada → `null`.
  - `planResearch` com `fakeAI({ structured })`: o `text` enviado contém nicho e tópicos; subreddits `['r/ChatGPT', 'Some Sub', '', 'ClaudeAI']` saem `['chatgpt', 'claudeai']` (use `normalizeSubreddit` — copie a regra de `packages/core/src/normalize.ts` para `research/plan.ts`, o `jobs` não importa o `core`).
  - `collectSources` caminho feliz: X, Reddit (fixture `reddit-top.json` via `fakeReddit`), web (2 buscas × fake `searchWeb`) e GitHub viram itens com refs e stats `{ x: {count: n}, … }`; `searchTweets` recebeu `since` = ontem e `until` = hoje.
  - `uma fonte falha`: `failTweets` → `stats.x = { count: 0, error: <mensagem> }` e as outras vêm.
  - `zero subreddits válidos`: `fetchTop` não é chamado, `stats.reddit.error = 'no_subreddits'`.
  - `corte por fonte`: 150 tweets → 120 itens, os de maior engajamento.
- [ ] **Step 2: Run** `pnpm --filter @repo/jobs test test/research-steps.test.ts` → FAIL.
- [ ] **Step 3: Implement**. `plan.md`: port do Step 1–2 da skill (contexto da pessoa, buscas por arquétipo com a sintaxe do X, PT + EN, subreddits onde gente real discute ferramentas, nada acadêmico, notícias com a data de hoje). Prompts carregados como os de `analysis/` (veja `analysis/analyze.ts`).
- [ ] **Step 4: Run** testes + `pnpm --filter @repo/jobs typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(jobs): contexto, plano e coleta da pesquisa do dia`.

### Task 5: Avaliação, gravação e handler `researchDay`

**Files:**
- Create: `packages/jobs/src/research/evaluate.ts`, `packages/jobs/src/research/prompts/evaluate.md`, `packages/jobs/src/research/store.ts`, `packages/jobs/src/handlers/research.ts`
- Create: `packages/jobs/test/fixtures/research-plan.json`, `packages/jobs/test/fixtures/research-evaluation.json` (10 ideias + 3 also_noted, refs válidos da coleta fake, uma ideia com ref `x999` inexistente e outra com `['r1', 'x999']`)
- Test: `packages/jobs/test/research.test.ts`

**Interfaces:**
- Consumes: Task 4.
- Produces:
  ```ts
  export const ResearchEvaluation: z.ZodType<{ ideas: { title: string; archetypes: number[]; decision: 'make' | 'maybe'; why: string; angle: string; refs: string[] }[]; also_noted: { title: string; refs: string[]; skip_reason: string }[]; skipped_repeats: number }>
  export function evaluateResearch(ai: AI, ctx: ResearchContext, items: CollectedItem[]): Promise<z.infer<typeof ResearchEvaluation>> // refs inválidos limpos; ideia sem ref válido descartada; máx. 10
  export function saveResearchRun(sql: Sql, a: { companyId: string; jobId: string; runDate: string; plan: unknown; stats: SourceStats; items: CollectedItem[]; evaluation: z.infer<typeof ResearchEvaluation>; model: string } & JobOrigin): Promise<{ runId: string }> // uma transação; refs → item_ids
  export type ResearchJobData = { companyId: string; jobId: string } & JobOrigin
  export function researchDay(deps: JobDeps, data: ResearchJobData): Promise<void>
  ```
  Itens enviados ao Gemini: `ref`, fonte, título, texto cortado em 600 caracteres, autor, métricas, data. O `text` também traz `recentIdeaTitles` ("não repita estes temas dos últimos 2 dias, salvo novidade grande").

- [ ] **Step 1: Write the failing tests** em `research.test.ts` (padrão de `test/reddit.test.ts`: `fakeDeps`, `newCompany`, `newJob`, `getJob`):
  - `caminho feliz`: company com nicho → 1 `research_run` (run_date = `saoPauloDate(FIXED_NOW)`, `source_stats`, `evaluated_count` = nº de itens, `skipped_repeats`, `also_noted` com `item_ids`, `model`), itens gravados, 9 ideias (a do `x999` caiu) com rank 1..9 contíguo e `item_ids` apontando para os itens certos (a de `['r1','x999']` fica só com o de `r1`); job `succeeded`.
  - `run_date em SP`: `now` = `2026-10-21T01:30:00Z` → `run_date` `'2026-10-20'`.
  - `sem contexto`: company vazia → job `failed` com `error` `'no_context'`, `searchTweets`/`fetchTop` não chamados, nenhuma run.
  - `todas as fontes falham`: `researchDay` lança `all_sources_failed`, nenhuma run.
  - `retry não duplica`: 1ª chamada com `structured` da avaliação lançando → rejeita; 2ª com a fixture → exatamente 1 run e N itens.
  - `dedupe vai ao prompt`: run de ontem com ideia "Tema X" → o `text` da avaliação contém "Tema X".
  - `zero ideias válidas`: avaliação só com refs inválidos → run com 0 ideias, job `succeeded`.
- [ ] **Step 2: Run** `pnpm --filter @repo/jobs test test/research.test.ts` → FAIL.
- [ ] **Step 3: Implement**. `evaluate.md`: port em PT-BR do Step 3 e das CRITICAL RULES da skill (arquétipo primeiro, TAM com o público da pessoa, demo, hook, frescor com os temas recentes, unicidade; MAKE/MAYBE/SKIP; não inventar; ler o conteúdo; "por que é um vídeo" em 1–2 frases; ângulo específico para a pessoa; títulos em PT-BR). Handler: marca o job `running` no início (use/crie no `store/jobs.ts` o helper que faltar), `no_context` → `failJob` e retorna sem lançar; erro de Gemini lança (retry); fim → `finishJob`.
- [ ] **Step 4: Run** testes + typecheck → PASS.
- [ ] **Step 5: Commit** `feat(jobs): avaliação e job research_day`.

### Task 6: Fila, cron, enqueue e saída do sync de Reddit

**Files:**
- Modify: `packages/jobs/src/queues.ts` (+`research_day`, +`daily_research`; −`sync_reddit`, −`daily_reddit`), `packages/jobs/src/config.ts` (+`DAILY_RESEARCH_CRON = '0 4 * * *'`, −`DAILY_REDDIT_CRON`, −`REDDIT_POSTS_PER_SUBREDDIT`), `packages/jobs/src/enqueue.ts` (+`enqueueResearch`, −`enqueueRedditSync`, `createJobsPort`), `packages/jobs/src/boss.ts` (workers, `QUEUE_CONFIG`: `research_day` entre os `JOB_QUEUES` com a config `apify`; `daily_research` com `retries`; `scheduleCrons`; e `boss.unschedule('daily_reddit')` tolerante a não existir), `packages/jobs/src/handlers/research.ts` (+`dailyResearch`), `packages/jobs/src/index.ts`
- Delete: `packages/jobs/src/handlers/reddit.ts`, `packages/jobs/test/reddit.test.ts`
- Modify: `apps/api/src/server.ts` (e onde o `JobDeps` é montado) para criar `trends: createTrendsSource(env.APIFY_TOKEN)`
- Test: `packages/jobs/test/research.test.ts`, `packages/jobs/test/boss.test.ts`, `packages/jobs/test/enqueue.test.ts` (ou onde o enqueue é testado hoje)

**Interfaces:**
- Produces:
  ```ts
  export function enqueueResearch(deps: EnqueueDeps, a: { companyId: string } & JobOrigin): Promise<{ jobId: string }> // kind 'research_day', payload ResearchJobData
  export function dailyResearch(deps: JobDeps): Promise<void> // companies com niche não vazio OU conta own active; origin automation/daily_research
  // createJobsPort(...).enqueueResearch
  ```

- [ ] **Step 1: Write the failing tests**:
  - `enqueueResearch grava job research_day queued e envia para research_day com origem`.
  - `dailyResearch enfileira só companies com contexto` (uma com nicho, uma com só conta own ativa, uma vazia → 2 enfileiradas, `originDetail` `'daily_research'`); falha de uma não para as outras.
  - `scheduleCrons agenda daily_research às 0 4 * * * em America/Sao_Paulo` e não agenda `daily_reddit` (ajuste o teste existente em `boss.test.ts`).
- [ ] **Step 2: Run** `pnpm --filter @repo/jobs test` → FAIL nos novos.
- [ ] **Step 3: Implement** e remova o código de sync de Reddit (o `RedditSource.fetchTop` fica).
- [ ] **Step 4: Run** `pnpm --filter @repo/jobs test && pnpm --filter @repo/api typecheck && pnpm --filter @repo/jobs typecheck` → PASS (o core ainda referencia `enqueueRedditSync` no `JobsPort`: se o typecheck do api quebrar por isso, a Task 7 resolve; neste passo só os pacotes `jobs` precisam estar verdes, e o `createJobsPort` pode manter temporariamente `enqueueRedditSync` lançando `Error('removido')` até a Task 7).
- [ ] **Step 5: Commit** `feat(jobs): agenda diária da pesquisa e fim do sync de Reddit`.

### Task 7: Core — ação, consulta e card a partir de ideia

**Files:**
- Create: `packages/core/src/actions/research.ts`, `packages/core/src/research.ts` (`ARCHETYPE_NAMES`)
- Modify: `packages/core/src/actions/deps.ts` (`JobsPort.enqueueResearch`, −`enqueueRedditSync`; −`invalid_subreddit`, −`subreddit_exists` se nada mais usar), `packages/core/src/actions/pipeline.ts` (`sourceResearchIdeaId`), `packages/core/src/index.ts`, `packages/core/src/actions/workspace.ts` (−`setSubredditActive`)
- Delete: `packages/core/src/actions/reddit.ts` e seus testes
- Modify: `packages/jobs/src/enqueue.ts` (tira o placeholder da Task 6, se houver)
- Test: `packages/core/test/research.test.ts`, `packages/core/test/pipeline.test.ts` (ou o arquivo atual de pipeline)

**Interfaces:**
- Produces:
  ```ts
  export const ARCHETYPE_NAMES: Record<number, string> // 1..8, nomes das Global Constraints
  export function runDailyResearch(deps: ActionDeps, ctx: RequestContext): Promise<{ jobId: string; alreadyRunning: boolean }>
  export type DailyResearchSource = { source: 'x' | 'reddit' | 'web' | 'github'; url: string; title: string | null; author: string | null; metrics: Record<string, number> }
  export type DailyResearch = {
    date: string
    requested_date: string | null    // a pedida, quando caiu no fallback
    run: { id: string; created_at: string; source_stats: Record<string, { count: number; error?: string }>; evaluated_count: number; skipped_repeats: number }
    ideas: { id: string; rank: number; title: string; archetypes: number[]; decision: 'make' | 'maybe'; why: string; angle: string; sources: DailyResearchSource[] }[]
    also_noted: { title: string; skip_reason: string; sources: DailyResearchSource[] }[]
    previous_date: string | null
    next_date: string | null
  }
  export function getDailyResearch(deps: ActionDeps, ctx: RequestContext, a?: { date?: string }): Promise<DailyResearch | null> // null = nenhuma run na company
  // NewPipelineCard ganha sourceResearchIdeaId?: string; source_type 'research'
  ```

- [ ] **Step 1: Write the failing tests** (dados inseridos com `adminSql`):
  - `runDailyResearch enfileira com a origem do contexto`; `com job research_day queued/running da company devolve o mesmo e alreadyRunning true` (fake `JobsPort` conta chamadas = 1).
  - `getDailyResearch`: sem `date` → run mais recente de hoje (SP); duas runs no dia → a mais recente; `date` sem run → última anterior com `requested_date` preenchido; `previous_date`/`next_date` são os dias vizinhos com run; ideias ordenadas por rank com `sources` na ordem de `item_ids`; outra company não aparece; `date` inválida → `ActionError('invalid_body')`.
  - `createPipelineCard com sourceResearchIdeaId` → `source_type` `'research'`; ideia de outra company → `not_found`; com `sourcePostId` junto → `invalid_body`.
- [ ] **Step 2: Run** `pnpm --filter @repo/core test test/research.test.ts` → FAIL.
- [ ] **Step 3: Implement** (consulta com `withUser`, filtrando por `ctx.companyId`).
- [ ] **Step 4: Run** `pnpm --filter @repo/core test && pnpm --filter @repo/core typecheck && pnpm --filter @repo/jobs typecheck` → PASS (testes do MCP de reddit vão quebrar: são removidos na Task 9; se preferir, remova-os já aqui junto com a ação).
- [ ] **Step 5: Commit** `feat(core): pesquisa do dia e card a partir de ideia`.

### Task 8: API

**Files:**
- Create: `apps/api/src/routes/research.ts` (`POST /research/run`)
- Modify: `apps/api/src/app.ts` (ou onde as rotas montam), `apps/api/src/routes/pipeline.ts` (`sourceResearchIdeaId` uuid opcional no body), `apps/api/src/routes/workspace.ts` (−`PATCH /subreddits/:id`)
- Delete: `apps/api/src/routes/reddit.ts` e o teste dele
- Test: `apps/api/test/research.test.ts`, teste existente de pipeline

**Interfaces:**
- Consumes: `runDailyResearch`, `createPipelineCard(s)` (Task 7).
- Produces: `POST /v1/research/run` → `202 { jobId, alreadyRunning }`.

- [ ] **Step 1: Write the failing tests**: `POST /v1/research/run` autenticado → 202 com `jobId`; sem auth → 401; `POST /v1/subreddits` e `POST /v1/reddit/sync` → 404; `POST /v1/pipeline` com `sourceResearchIdeaId` cria card `source_type` `research`.
- [ ] **Step 2: Run** `pnpm --filter @repo/api test` → FAIL nos novos.
- [ ] **Step 3: Implement** seguindo o padrão de `routes/reddit.ts` (antes de apagar) para auth/contexto/erros.
- [ ] **Step 4: Run** `pnpm --filter @repo/api test && pnpm --filter @repo/api typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(api): rota da pesquisa do dia e fim das rotas de subreddit`.

### Task 9: MCP — tools e prompts

**Files:**
- Create: `packages/core/src/mcp/tools/research.ts`
- Modify: `packages/core/src/mcp/index.ts` (`TOOLS`), `packages/core/src/mcp/tools/pipeline.ts` (`source_research_idea_id` em `create_pipeline_card(s)`; `get_pipeline_card` mostra a ideia de origem com porquê, ângulo e links), `packages/core/src/mcp/tools/workspace.ts` (−subreddits), `packages/core/src/mcp/refs.ts` (−`resolveSubredditRef`), `packages/core/src/mcp/prompts/pesquisa_do_dia.md`, `packages/core/src/mcp/prompts/gerar_ideias.md`, `packages/core/src/mcp/prompts.ts` (descrições), `packages/core/src/mcp/markdown.generated.ts` (regerar pelo script que já existe; veja `package.json` do core)
- Delete: `packages/core/src/mcp/tools/reddit.ts` e testes
- Modify: `apps/mcp/src/*` onde o `JobsPort` é montado (nada além do typecheck, se o `createJobsPort` já estiver certo)
- Test: `packages/core/test/mcp/research.test.ts`, testes existentes do MCP (lista de tools, prompts)

**Interfaces:**
- Consumes: Task 7.
- Produces: tools `get_daily_research` (input `{ date?: 'YYYY-MM-DD' }`, `readOnlyHint`; texto no formato do Step 4 da skill: cabeçalho "Fontes: X n · Reddit n · GitHub n · Notícias n → n ideias · n repetidas filtradas", depois `### n. Título` / Fonte com links / Arquétipo com `ARCHETYPE_NAMES` / Decisão / Por que é um vídeo / Ângulo sugerido / `id` da ideia; sem run → texto dizendo que a primeira sai às 4h ou que pode chamar `run_daily_research`) e `run_daily_research` (sem input; texto com o `jobId` usando `jobQueuedLine` e orientação para `get_job` com `wait_seconds`).

- [ ] **Step 1: Write the failing tests** com `makeCaller`: `tools/list` tem as duas novas e não tem `list_reddit_posts`/`add_subreddit`/`remove_subreddit`/`sync_reddit`; `get_daily_research` devolve `structuredContent` com as ideias e texto com "Por que é um vídeo"; `run_daily_research` chama o `JobsPort` uma vez; `create_pipeline_card` com `source_research_idea_id` grava `source_type` `research`; `get_workspace` sem `subreddits`; prompt `pesquisa_do_dia` menciona `get_daily_research` e `source_research_idea_id`.
- [ ] **Step 2: Run** `pnpm --filter @repo/core test test/mcp` → FAIL.
- [ ] **Step 3: Implement**. `pesquisa_do_dia.md`: chamar `get_daily_research`, apresentar o Top 10 como a skill, perguntar quais viram card (não criar sozinho), criar com `create_pipeline_cards` + `source_research_idea_id`, sugerir `gerar_ideias`/roteiro depois. `gerar_ideias.md`: trocar Reddit por pesquisa do dia como fonte.
- [ ] **Step 4: Run** `pnpm --filter @repo/core test && pnpm --filter @repo/mcp test && pnpm --filter @repo/mcp typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(mcp): tools da pesquisa do dia`.

### Task 10: Web — aba "Pesquisa do dia" na Biblioteca

**Files:**
- Modify: `apps/web/src/lib/database.types.ts` (`pnpm --filter web gen:types` com a stack local migrada), `apps/web/src/lib/library-url.ts` (aba `pesquisa` padrão; `reddit` → `pesquisa`; `?dia=YYYY-MM-DD`), `apps/web/src/components/library/LibraryTabs.tsx`, `apps/web/src/app/(app)/biblioteca/page.tsx`, `apps/web/src/lib/labels.ts` (arquétipos, decisão, fontes)
- Create: `apps/web/src/lib/queries/research.ts`, `apps/web/src/components/library/DailyResearch.tsx`, `apps/web/src/components/library/ResearchIdeaCard.tsx`
- Delete: `apps/web/src/components/library/RedditList.tsx` (e `useRedditPosts`/`useLastRedditSync` de `lib/queries/posts.ts`; `useCreateCardFromSource` ganha `sourceResearchIdeaId`)
- Test: `apps/web/test/library/daily-research.test.tsx`, `apps/web/test/library-url.test.ts` (ou o teste atual de `library-url`)

**Interfaces:**
- Produces:
  ```ts
  export function useDailyResearch(companyId: string, date: string | null): UseQueryResult<WebDailyResearch | null> // PostgREST: research_run do dia (mais recente) + research_idea + research_item; datas vizinhas
  export function useRunResearch(): UseMutationResult<{ jobId: string; alreadyRunning: boolean }, Error, void> // POST /v1/research/run
  export function useActiveResearchJob(companyId: string): UseQueryResult<{ id: string; status: 'queued' | 'running' | 'failed' | 'succeeded'; error: string | null } | null> // último job research_day
  ```
  `WebDailyResearch` tem o mesmo formato de `DailyResearch` (Task 7), montado no cliente.

- [ ] **Step 1: Write the failing tests** (vitest, Supabase e api mockados como nos testes de `test/library`):
  - `parseLibraryUrl` sem `aba` → `pesquisa`; `aba=reddit` → `pesquisa`; `dia` válido passa, inválido some.
  - `DailyResearch` renderiza o cabeçalho "Fontes: X 80 · Reddit 31 · GitHub 35 · Notícias 10 → 10 ideias · 2 repetidas filtradas"; fonte com erro mostra "X: falhou"; cada ideia mostra título, selo de arquétipo ("Alguém construiu X"), "Fazer"/"Talvez", "Por que é um vídeo", "Ângulo sugerido" e links externos (`target="_blank"`, `rel="noopener noreferrer"`).
  - "Também notado" recolhido por padrão e abre no clique.
  - Estados: sem run e sem nicho → "Preencha o nicho em Configurações" com link; sem run com nicho → "A primeira pesquisa sai amanhã às 4h"; run com 0 ideias → "Nada que valha vídeo hoje".
  - "Pesquisar agora" chama `POST /v1/research/run`; com job `queued`/`running` fica desabilitado com "Pesquisando…"; job `failed` mostra o erro.
  - "Criar card" abre o mesmo seletor de plataforma/formato do fluxo atual e envia `{ title, platform, format, sourceResearchIdeaId }`, depois navega para `/pipeline?card=<id>`.
  - Navegação ← → troca `?dia=` usando `previous_date`/`next_date`.
- [ ] **Step 2: Run** `pnpm --filter web test test/library` → FAIL.
- [ ] **Step 3: Implement** seguindo o visual de `RedditList.tsx`/`PostCard.tsx` antes de apagar (mesmos componentes de `components/ui`); realtime em `research_run` e `job` da company invalidando as queries (padrão de `usePostsRealtime`). Leia `apps/web/node_modules/next/dist/docs/` antes de mexer no App Router.
- [ ] **Step 4: Run** `pnpm --filter web test && pnpm --filter web typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(web): aba Pesquisa do dia na Biblioteca`.

### Task 11: Web — dashboard, Conexões, onboarding, pipeline, seed e E2E

**Files:**
- Modify: `apps/web/src/app/(app)/page.tsx`, `apps/web/src/lib/queries/dashboard.ts` (top 3 de hoje no lugar do Reddit), `apps/web/src/components/dashboard/RedditToday.tsx` → renomear para `ResearchToday.tsx`
- Modify: página de Conexões (onde `SubredditsSection` é usada) e `lib/queries/connections.ts` (−hooks de subreddit); `components/onboarding/OnboardingShell.tsx` (−passo de subreddits)
- Delete: `components/connections/SubredditsSection.tsx`, `components/onboarding/StepSubreddits.tsx` e testes deles
- Modify: `components/pipeline/CardEditor.tsx` (fonte `research`: título, porquê, ângulo e links da ideia) e o filtro/rótulo de fonte do pipeline ("Pesquisa do dia")
- Modify: `apps/web/e2e/seed.ts` (run de ontem e de hoje com 3 ideias e itens cada; sem subreddits), `apps/web/e2e/library.spec.ts`, `apps/web/e2e/connections.spec.ts`, `apps/web/e2e/onboarding.spec.ts`
- Test: testes vitest de dashboard/connections/onboarding/pipeline afetados; E2E

- [ ] **Step 1: Write/adjust the failing tests**: dashboard mostra "Pesquisa do dia" com as 3 primeiras ideias e link para `/biblioteca?aba=pesquisa`; Conexões não tem "Subreddits"; onboarding não tem o passo; editor de card com fonte `research` mostra porquê e ângulo; E2E: Biblioteca abre na aba "Pesquisa do dia" com as ideias do seed, "Criar card" leva ao pipeline com o card, "Pesquisar agora" fica "Pesquisando…" (job na fila, sem workers), ← vai para ontem.
- [ ] **Step 2: Run** `pnpm --filter web test` → FAIL nos novos.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test && pnpm --filter web typecheck && pnpm build && pnpm --filter web e2e` → PASS.
- [ ] **Step 5: Commit** `feat(web): pesquisa do dia no dashboard e fim dos subreddits`.

### Task 12: Documentação e verificação final

**Files:**
- Modify: `CLAUDE.md` (regra "IA é Gemini": inclui a pesquisa diária com Google Search; `JobDeps.trends`; cron das 4h com `daily_research`; Reddit sem cadastro de subreddits; tools novas do MCP; "Pendente antes de produção": aplicar `20261020000001` na nuvem e gravar fixtures reais de tweets/GitHub), `docs/superpowers/specs/2026-10-12-autor-ai-mvp-design.md` (nota no topo apontando para o spec novo, que revoga "feed automático fora do MVP")

- [ ] **Step 1: Update docs.**
- [ ] **Step 2: Run** `pnpm typecheck && pnpm test && pnpm build` → tudo verde; cole o resumo da saída no relatório.
- [ ] **Step 3: Commit** `docs: pesquisa do dia no CLAUDE.md`.

# A — Ciclo de aprendizado — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar o laço "publiquei → aprendi → a próxima ideia já sabe": brief semanal automático por rede, resultado do card publicado (MCP e web) com `get_pipeline_results`, e card parado no `get_workspace` e no quadro.

**Architecture:** `packages/jobs` ganha a rotina `weekly_brief` (cron de segunda 5h) que enfileira `weekly_brief_company`; o handler seleciona posts próprios maduros em SQL, agrega em TypeScript puro, pede ao Gemini só o texto (`ai.structured`) e grava `content_brief` com `origin 'automation'`. `packages/core` ganha `pipeline-results.ts` (resultado de um card + consulta agregada) e o `stale_cards` do `get_workspace`; o web só lê pelo PostgREST.

**Tech Stack:** TypeScript, pg-boss 12, Drizzle + postgres.js, zod 4, Vitest, Next.js 16 + React Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-23-a-ciclo-de-aprendizado-design.md` (as seções "Alinhamento final dos contratos" e "Decisões do Gabriel sobre os specs" do `docs/superpowers/specs/2026-10-23-releitura-noe-roadmap-design.md` valem sobre ele).

## Global Constraints

- Worktree `/Users/gabrielbarbosa/projects/gabriel/autoria-worktrees/a-ciclo`, branch `ogabrielbarbosa/a-ciclo`. Antes de qualquer comando: `cd /Users/gabrielbarbosa/projects/gabriel/autoria-worktrees/a-ciclo && source ~/.nvm/nvm.sh && nvm use`.
- Commit por task, sempre com pathspec: `git commit -m "<msg>" -- <paths>`; mensagem termina com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nunca push, merge, deploy.
- Banco de teste **compartilhado** (creatorhub, 553xx): nunca `supabase db reset`. Migration nova aplicada com `docker exec -i supabase_db_creatorhub psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261024000100_ciclo_aprendizado.sql`. Testes criam as próprias companies (`createTestUser`) e só afirmam sobre elas: nunca igualdade exata sobre listas globais (ex.: companies enfileiradas pelo cron), nunca apagar dados de outros.
- Migration `supabase/migrations/20261024000100_ciclo_aprendizado.sql` (faixa `202610240001xx`), só soma.
- Arquivos compartilhados (`packages/core/src/mcp/index.ts`, `packages/core/src/mcp/prompts.ts`, `packages/jobs/src/{queues,boss,config}.ts`, `packages/db/src/schema/domain.ts`, `apps/web/src/lib/database.types.ts`, `CLAUDE.md`): só acrescentar no próprio bloco (comentário `// A — ciclo de aprendizado`), nunca reordenar.
- `apps/web/src/lib/database.types.ts`: **editar à mão** só a coluna `input_fingerprint` de `content_brief` (Row/Insert/Update). Não rodar `gen:types`: a stack compartilhada tem migrations dos outros agentes e o arquivo sairia com colunas que não são deste branch.
- Gemini nunca é chamado em teste: `fakeAI({ structured })` de `packages/jobs/test/fakes.ts`.
- Constantes (valores exatos do spec): `WEEKLY_BRIEF_CRON = '0 5 * * 1'`, `BRIEF_WINDOW_DAYS = 90`, `BRIEF_MATURE_DAYS = 14`, `BRIEF_MIN_POSTS = 8`, `BRIEF_HIT = 2`, `BRIEF_MANUAL_GRACE_DAYS = 7`, `BRIEF_TOP_POSTS = 5`, `BRIEF_TOPICS_MAX = 8`, `BRIEF_EXPIRE_SECONDS = 600`; core `RESULT_MATURE_DAYS = 14`, `STALE_CARD_DAYS = 7`, `STALE_ITEMS_MAX = 5`; web `STALE_CARD_DAYS = 7`, `RESULT_MATURE_DAYS = 14`. `BRIEF_MATURE_DAYS` e `RESULT_MATURE_DAYS` têm comentário apontando um para o outro.
- Brief: `body` até `20 000` caracteres (o check do banco); `origin = 'automation'`, `origin_detail = 'weekly_brief'`, `created_by = null`, `period_days = 90`.
- Toda cópia ao usuário em PT-BR; números em `pt-BR` (`1.240`, `4,2×`). LinkedIn diz "engajamento", nunca "views".
- Comandos de teste: `pnpm --filter <pkg> test <arquivo>` (sem `--`). Pacote alterado que outro consome: `pnpm turbo run build --filter=<pkg>...` antes de testar o consumidor.

## Review Focus

- **Duas análises do mesmo post (modelos diferentes):** o post conta uma vez só, com a análise mais recente, e o fingerprint usa o `model` dela. Teste em Task 4 ("post com duas análises conta uma vez").
- **Gemini devolve refs inventados em tudo:** `hook_templates` e `recommendations` vazios depois da limpeza não quebram o render; as seções saem com "(nenhum modelo com post de apoio)" / "(nenhuma recomendação com post de apoio)". Teste em Task 3.
- **Superadmin (RLS é teto):** `get_pipeline_results` e `stale_cards` filtram por `ctx.companyId`; o superadmin numa company não vê cards de outra. Teste em Task 6 e Task 9.
- **Card com `planned_for` no passado (data perdida):** conta como parado (a regra exclui só o futuro). Teste em Task 9.
- **Mediana não inteira** (n par, ex. 1.239,5 views): o cabeçalho do brief arredonda (`1.240`), o multiplicador vai com 1 casa (`2,4×`). Teste em Task 3.

---

## File Structure

| Arquivo | Responsabilidade |
|---|---|
| `supabase/migrations/20261024000100_ciclo_aprendizado.sql` | coluna `content_brief.input_fingerprint` + índice parcial `pipeline_card_open_updated_idx` |
| `packages/db/src/schema/domain.ts` | `inputFingerprint` no `contentBrief`; índice parcial no `pipelineCard` |
| `packages/db/test/ciclo.test.ts` | coluna existe; `app_user` não atualiza |
| `packages/jobs/src/config.ts`, `queues.ts`, `boss.ts` | constantes, filas, workers, cron |
| `packages/jobs/src/research/business.ts` | + `loadResearchBusiness(sql, companyId)` (extraído de `context.ts`) |
| `packages/jobs/src/brief/eligible.ts` | SQL: posts elegíveis de uma company/rede; companies elegíveis |
| `packages/jobs/src/brief/aggregate.ts` | puro: grupos por dimensão, visão geral, topo/fundo, refs |
| `packages/jobs/src/brief/fingerprint.ts` | puro: sha256 dos posts |
| `packages/jobs/src/brief/draft.ts` | zod `WeeklyBriefDraft`, texto do usuário, chamada e limpeza de refs |
| `packages/jobs/src/brief/render.ts` | puro: markdown final, teto de 20 000 |
| `packages/jobs/src/brief/prompts/weekly-brief.md` | prompt de sistema |
| `packages/jobs/src/handlers/weekly-brief.ts` | `weeklyBrief`, `weeklyBriefCompany` |
| `packages/core/src/actions/pipeline-results.ts` | `CardResult`, SQL do join, `summarizeResults`, `getPipelineResults` |
| `packages/core/src/actions/content-brief.ts` | `origin`/`originDetail` no `ContentBrief` |
| `packages/core/src/mcp/tools/pipeline.ts` | `result` nos cards, `get_pipeline_results` |
| `packages/core/src/mcp/tools/workspace.ts` | `stale_cards`, `content_briefs[].automatic` |
| `packages/core/src/mcp/tools/hooks.ts` | `get_content_brief` com `automatic` |
| `packages/core/src/mcp/prompts/analisar_meu_conteudo.md` | passo novo, item de diagnóstico, aviso do brief automático |
| `apps/web/src/lib/pipeline.ts` | **novo**: `STALE_CARD_DAYS`, `RESULT_MATURE_DAYS`, `staleDays`, `cardResultOf` |
| `apps/web/src/lib/queries/pipeline.ts` | `published_post` com as colunas do resultado |
| `apps/web/src/components/pipeline/PipelineCard.tsx` | selo de resultado e de parado |
| `apps/web/src/components/pipeline/CardResult.tsx` | **novo**: bloco Resultado do editor |
| `apps/web/src/components/pipeline/CardEditor.tsx` | usa `CardResult` acima do seletor de post |
| `apps/web/e2e/seed.ts`, `apps/web/e2e/pipeline.spec.ts` | card parado + publicado medido |

---

### Task 1: Migration, Drizzle e teste do banco

**Files:**
- Create: `supabase/migrations/20261024000100_ciclo_aprendizado.sql`
- Modify: `packages/db/src/schema/domain.ts` (bloco `contentBrief` ~linha 556; tabela `pipelineCard` ~linha 385, índice)
- Modify: `apps/web/src/lib/database.types.ts` (só `content_brief`: `input_fingerprint: string | null` em Row, `input_fingerprint?: string | null` em Insert/Update)
- Test: `packages/db/test/ciclo.test.ts`

**Interfaces:**
- Produces: coluna `public.content_brief.input_fingerprint text` (nula nos manuais), índice `pipeline_card_open_updated_idx on pipeline_card (company_id, updated_at) where status in ('idea','script','ready')`; Drizzle `schema.contentBrief.inputFingerprint`.

- [ ] **Step 1: Write the failing test** `packages/db/test/ciclo.test.ts` (modelo: `packages/db/test/business-profile.test.ts`, que usa `adminSql` e `asAppUser`/`withUser` para conferir `permission denied`):

```ts
it('content_brief.input_fingerprint existe e é text nulo', async () => {
  const [c] = await adminSql`select data_type, is_nullable from information_schema.columns
    where table_schema='public' and table_name='content_brief' and column_name='input_fingerprint'`
  expect(c).toEqual({ data_type: 'text', is_nullable: 'YES' })
})
it('app_user não atualiza input_fingerprint', async () => {
  // brief inserido pelo adminSql na company de um createTestUser; update como app_user (withUser) → /permission denied/
})
it('índice parcial pipeline_card_open_updated_idx existe', async () => {
  const [i] = await adminSql`select indexdef from pg_indexes where indexname = 'pipeline_card_open_updated_idx'`
  expect(i!.indexdef).toMatch(/\(company_id, updated_at\) WHERE .*idea.*script.*ready/)
})
```

- [ ] **Step 2: Run to verify it fails** — `pnpm --filter @repo/db test test/ciclo.test.ts` → FAIL (coluna ausente).
- [ ] **Step 3: Write the migration** com o SQL exato do spec (seção Banco) e um comentário de cabeçalho; aplicar: `docker exec -i supabase_db_creatorhub psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261024000100_ciclo_aprendizado.sql`.
- [ ] **Step 4: Drizzle** — `inputFingerprint: text('input_fingerprint')` antes de `...originColumns()` no `contentBrief`, e no `pipelineCard` o índice `index('pipeline_card_open_updated_idx').on(t.companyId, t.updatedAt).where(sql\`status in ('idea','script','ready')\`)`. Editar `database.types.ts` à mão (ver Global Constraints).
- [ ] **Step 5: Run** — `pnpm --filter @repo/db test test/ciclo.test.ts test/drift.test.ts` → PASS. (O drift só confere colunas; tabelas de outros agentes na stack compartilhada podem fazer o "toda tabela de public existe no Drizzle" falhar: se falhar só por tabela de outro sub-projeto, anote e siga — não é regressão deste branch.)
- [ ] **Step 6: Commit** — `git commit -m "feat(db): input_fingerprint do brief e índice de card parado" -- supabase/migrations/20261024000100_ciclo_aprendizado.sql packages/db/src/schema/domain.ts packages/db/test/ciclo.test.ts apps/web/src/lib/database.types.ts`

---

### Task 2: Agregação e fingerprint do brief (puros)

**Files:**
- Modify: `packages/jobs/src/config.ts` (bloco novo "Brief semanal" no fim, com as 9 constantes)
- Create: `packages/jobs/src/brief/aggregate.ts`, `packages/jobs/src/brief/fingerprint.ts`
- Test: `packages/jobs/test/brief-aggregate.test.ts`

**Interfaces:**
- Produces (em `aggregate.ts`):

```ts
export type BriefPost = {
  postId: string; url: string | null; format: string; caption: string | null; postedAt: Date
  durationSeconds: number | null          // de post.duration_seconds
  metricValue: number | null              // views (IG) ou engajamento (LI)
  outlierScore: number; outlierTier: 'viral' | 'hit' | 'above_average' | 'average' | 'below_average'
  model: string                           // da análise vigente
  hookStructure: string | null; visualFormat: string | null; contentStructure: string | null
  topic: string | null; spokenHook: string | null; textHook: string | null; hookFramework: string | null
}
export type BriefInput = { posts: BriefPost[]; maturingCount: number }
export type BriefDimension = 'hook_structure' | 'content_structure' | 'format' | 'visual_format' | 'duration' | 'topic'
export type BriefGroup = { key: string; n: number; medianOutlier: number; hits: number; hitRate: number; small: boolean; best: BriefPost; worst: BriefPost }
export type BriefRef = { ref: string; post: BriefPost }   // p1…pN
export type BriefAggregates = {
  overview: { posts: number; medianMetric: number | null; hits: number; maturingCount: number }
  dimensions: Record<BriefDimension, BriefGroup[]>       // cada lista ordenada por medianOutlier desc, depois n desc
  top: BriefRef[]; bottom: BriefRef[]                    // BRIEF_TOP_POSTS cada; refs únicos (post no topo e no fundo tem um só ref)
  refs: BriefRef[]                                       // união, p1 = melhor
}
export function median(xs: number[]): number
export function durationBucket(seconds: number): '0–15' | '16–30' | '31–45' | '46–60' | '60+'
export function aggregateBrief(input: BriefInput): BriefAggregates
```
- `fingerprint.ts`: `export function briefFingerprint(posts: BriefPost[]): string` — `sha256` hex de `post_id:outlier.toFixed(2):model`, ordenados por `postId`, unidos por `\n`.

- [ ] **Step 1: Write the failing tests** (`brief-aggregate.test.ts`, com um `post(over: Partial<BriefPost>)` local):
  - `durationBucket`: `15→'0–15'`, `16→'16–30'`, `60→'46–60'`, `61→'60+'` (regra: `≤15`, `≤30`, `≤45`, `≤60`, senão `60+`).
  - `median([3,1,2]) === 2`, `median([1,2,3,4]) === 2.5`.
  - acerto: grupo com outliers `[2, 1.99, 3]` → `hits 2`, `hitRate 2/3` (2× exato é acerto, `BRIEF_HIT`).
  - `small`: grupo de 2 posts → `small true`; de 3 → `false`.
  - nulo não forma grupo: posts com `hookStructure: null` não aparecem em `dimensions.hook_structure`; `visual_format` e `duration` sem valor ficam `[]`.
  - temas: `'  Agentes '` e `'agentes'` caem no mesmo grupo `'agentes'`; com 10 temas distintos saem só `BRIEF_TOPICS_MAX` (8), os de mais posts.
  - `overview.medianMetric` ignora `metricValue` nulo; `top[0].ref === 'p1'` e é o maior outlier; com 8 posts, `refs` tem 8 itens (sem duplicar quem está no topo e no fundo).
  - fingerprint: mesma lista em outra ordem → mesmo hash; outlier `2.004 → 2.01` muda; `model` diferente muda.
- [ ] **Step 2: Run** — `pnpm --filter @repo/jobs test test/brief-aggregate.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3: Implement** `config.ts` (bloco), `aggregate.ts`, `fingerprint.ts` (`node:crypto` `createHash('sha256')`).
- [ ] **Step 4: Run** — mesmo comando → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(jobs): agregação e fingerprint do brief semanal" -- packages/jobs/src/config.ts packages/jobs/src/brief packages/jobs/test/brief-aggregate.test.ts`

---

### Task 3: Rascunho do Gemini e render do brief

**Files:**
- Create: `packages/jobs/src/brief/prompts/weekly-brief.md`, `packages/jobs/src/brief/draft.ts`, `packages/jobs/src/brief/render.ts`
- Modify: `packages/jobs/package.json` (`build`: `['analysis','research','brief']` no `cpSync`)
- Test: `packages/jobs/test/brief-render.test.ts`

**Interfaces:**
- Consumes: `BriefAggregates`, `BriefRef` (Task 2); `businessLines` de `research/business.ts`; `ResearchBusiness` de `research/types.ts`.
- Produces:

```ts
// draft.ts
export const WeeklyBriefDraft = z.object({ ... })   // schema exato do spec, seção "Contrato do Gemini"
export type WeeklyBriefDraft = z.infer<typeof WeeklyBriefDraft>
export function briefDraftText(platform: Platform, business: ResearchBusiness | null, agg: BriefAggregates): string
export function cleanDraft(raw: WeeklyBriefDraft, refs: BriefRef[]): WeeklyBriefDraft  // refs fora saem; template sem ref válido cai; ≤5 templates, ≤3 recomendações
export async function draftBrief(ai: AI, input: { platform: Platform; business: ResearchBusiness | null; aggregates: BriefAggregates }): Promise<WeeklyBriefDraft>
// render.ts
export function renderBrief(platform: Platform, agg: BriefAggregates, draft: WeeklyBriefDraft, now: Date): string
```

- `briefDraftText`: linhas, na ordem: `Rede: Instagram (métrica: views)` / `Rede: LinkedIn (métrica: engajamento = curtidas + 2·comentários + 3·compartilhamentos)`; `businessLines(business)`; `Visão geral: …`; para cada dimensão `Dimensão <nome>: <JSON de [{key,n,median_outlier,hits,hit_rate,small}]>`; `Posts do topo e do fundo, um JSON por linha:` e um JSON por `refs` com `ref`, `outlier`, `tier`, `format`, `hook_structure`, `hook` (`spokenHook ?? textHook ?? caption?.slice(0,150) ?? null`), `topic`, `duration_seconds`.
- Prompt `.md`: os pontos do spec (agregados já calculados, PT-BR, não inventar números, <3 posts não é padrão, grupo pouco explorado, comparar hook topo × fundo, LinkedIn: hook = primeiras linhas antes do "ver mais", métrica engajamento; citar só `p1`…`pN`). Carregado como em `research/evaluate.ts` (`readFileSync(new URL('./prompts/weekly-brief.md', import.meta.url))`).
- `renderBrief`: formato exato do spec ("Formato do brief gravado"). Detalhes que o spec deixa abertos:
  - data: `segunda 26/10/2026` = dia da semana curto (`domingo, segunda, terça, quarta, quinta, sexta, sábado`) + `dd/mm/aaaa`, no fuso `America/Sao_Paulo`;
  - `(N de fora, com menos de 14 dias)` só quando `maturingCount > 0`;
  - mediana: `Math.round` + `Intl.NumberFormat('pt-BR')`, `views` (IG) ou `de engajamento` (LI); multiplicador `x.toFixed(1)` com vírgula + `×`;
  - modelo de hook: `- "<template>" ← "<hook real do post>" (4,2×, <url>)`; post sem `url` → `id <postId>`;
  - recomendação: `1. <text> (posts: 4,2× <url>; 3,1× <url>)`;
  - listas vazias depois da limpeza: `- (nenhum modelo com post de apoio)` / `1. (nenhuma recomendação com post de apoio)`;
  - Evidência: rótulos `Estrutura do hook`, `Estrutura do conteúdo`, `Formato`, `Formato visual`, `Duração` (`16–30 s`), `Tema`; `Posts` com ` ⚠` quando `small`; `≥2×` como `4 de 6`; rodapé `_⚠ = menos de 3 posts: não é padrão._` + ` ${caveat}` se não nulo;
  - teto: acima de `20 000` caracteres, tira linhas da tabela de Evidência do fim para o começo até caber; o bloco do topo nunca é cortado.

- [ ] **Step 1: Write the failing tests** (`brief-render.test.ts`, agregados montados com `aggregateBrief` sobre posts sintéticos):
  - Instagram: começa com `## Brief para roteiro — Instagram`; contém `mediana 1.240 views` para mediana `1239.5` (Review Focus); contém `- **Hooks que mais rendem:** ` + `draft.hooks`; contém `| Estrutura do hook | Choque | 6 | 2,4× | 4 de 6 |`; grupo de 2 posts mostra `2 ⚠`.
  - LinkedIn: cabeçalho com `de engajamento`, nunca `views`.
  - `(4 de fora, com menos de 14 dias)` com `maturingCount 4`; ausente com 0.
  - `cleanDraft`: ref `p99` sai de recomendação; template com `ref: 'p99'` cai; 7 templates válidos → 5; 4 recomendações → 3.
  - tudo inválido (Review Focus): render contém `(nenhum modelo com post de apoio)` e `(nenhuma recomendação com post de apoio)`.
  - teto: 200 temas com chave de 150 caracteres (passe `BRIEF_TOPICS_MAX` por cima montando `agg.dimensions.topic` à mão) → `length <= 20000`, ainda contém `### Modelos de hook` e `### Recomendações`.
  - `briefDraftText` com `business.whatYouDo = 'Ensino IA'` contém `O que faz: Ensino IA`, `"hook_structure"`-dimensão e `"ref":"p1"`.
  - `draftBrief` com `fakeAI({ structured: async (a) => { seen = a; return DRAFT } })`: `seen.system` contém `p1` e `seen.text === briefDraftText(...)`.
- [ ] **Step 2: Run** — `pnpm --filter @repo/jobs test test/brief-render.test.ts` → FAIL.
- [ ] **Step 3: Implement** os três arquivos e a mudança do `build`.
- [ ] **Step 4: Run** — mesmo comando → PASS; `pnpm --filter @repo/jobs build && ls packages/jobs/dist/brief/prompts/weekly-brief.md` existe.
- [ ] **Step 5: Commit** — `git commit -m "feat(jobs): rascunho do Gemini e render do brief semanal" -- packages/jobs/src/brief packages/jobs/package.json packages/jobs/test/brief-render.test.ts`

---

### Task 4: Seleção no banco e handlers do brief semanal

**Files:**
- Modify: `packages/jobs/src/research/business.ts` (+ `loadResearchBusiness`), `packages/jobs/src/research/context.ts` (passa a usá-la; comportamento igual)
- Create: `packages/jobs/src/brief/eligible.ts`, `packages/jobs/src/handlers/weekly-brief.ts`
- Test: `packages/jobs/test/weekly-brief.test.ts`

**Interfaces:**
- Consumes: Tasks 2–3; `JobDeps` (`sql`, `ai`, `enqueue`, `now`).
- Produces:

```ts
// research/business.ts
export async function loadResearchBusiness(sql: Sql, companyId: string): Promise<ResearchBusiness | null> // null quando não há linha ou está toda vazia (regra hasBusiness atual)
// brief/eligible.ts
export async function loadBriefPosts(sql: Sql, companyId: string, platform: Platform, now: Date): Promise<BriefInput>
export async function eligibleBriefCompanies(sql: Sql, now: Date): Promise<string[]>   // ≥ BRIEF_MIN_POSTS elegíveis em alguma rede
// handlers/weekly-brief.ts
export type WeeklyBriefData = { companyId: string }
export async function weeklyBrief(deps: JobDeps): Promise<void>
export async function weeklyBriefCompany(deps: JobDeps, data: WeeklyBriefData): Promise<void>
```

- SQL de elegibilidade (o mesmo predicado nas duas funções; `now` sempre de `deps.now()`, nunca `now()` do banco): `post_with_score ps join account a on a.id = ps.account_id and a.kind = 'own' and a.status = 'active'`, `ps.posted_at between now − 90 d and now − 14 d`, `ps.outlier_score is not null`, `ps.analysis_status = 'done'`, `join lateral (select … from post_analysis pa where pa.post_id = ps.id order by pa.created_at desc limit 1)` como análise vigente. `maturingCount` = posts da mesma conta/rede com `posted_at > now − 14 d` e `≤ now`.
- `weeklyBriefCompany`, por rede em `['instagram','linkedin']`, em sequência: `loadBriefPosts` → `< BRIEF_MIN_POSTS` pula → `briefFingerprint` → lê o brief mais recente da rede (`origin`, `input_fingerprint`, `created_at`) → pula se mesmo fingerprint, ou se `origin <> 'automation'` e `created_at > now − BRIEF_MANUAL_GRACE_DAYS` → `aggregateBrief` → `draftBrief` (com `loadResearchBusiness`) → `renderBrief` → insert em `content_brief` numa transação própria da rede (`createServiceDb(deps.sql)`), com os campos do spec. Erro do Gemini/zod propaga.
- `weeklyBrief`: `eligibleBriefCompanies` e `deps.enqueue('weekly_brief_company', { companyId })` em `try/catch` por company, com `console.error` (como `dailyResearch`).

- [ ] **Step 1: Write the failing tests** (`weekly-brief.test.ts`, stack local; `now = FIXED_NOW`; helper local `seedPosts(u, accountId, platform, n, { daysAgoStart, analysis?: Partial<…> | null, views? })` que insere `n` posts com `analysis_status 'done'` e uma `post_analysis` cada; lembrar que o outlier precisa de ≥ 5 posts anteriores na conta, então seedar 5 posts "base" mais antigos que 90 dias antes dos elegíveis):
  - cron: company com 8 elegíveis no Instagram **está** em `deps.enqueued` (`queue 'weekly_brief_company'`, `data.companyId`); companies com 7 elegíveis, com 8 posts de rival, com 8 posts de 10 dias, com 8 sem análise, ou com conta own `paused` **não estão**. Afirmar com `map(d => d.data.companyId)` + `toContain`/`not.toContain`, nunca igualdade (banco compartilhado).
  - handler: grava uma linha por rede elegível (IG com 8, LI com 8 de engajamento) com `origin 'automation'`, `origin_detail 'weekly_brief'`, `created_by null`, `period_days 90`, `input_fingerprint` com 64 hex; rede com 7 não grava.
  - segunda rodada sem mudança → contagem de briefs igual (mesmo fingerprint); mudar `views` de um post (outlier muda) → grava mais um.
  - brief manual (`origin 'mcp'`) com `created_at = now − 3 d` → não grava; com `now − 8 d` → grava.
  - `fakeAI` que lança → `weeklyBriefCompany` rejeita e nada é gravado para a rede.
  - texto mandado ao Gemini contém `O que faz:` do `business_profile` inserido e `Dimensão`.
  - post com duas `post_analysis` (modelos `m1` antigo e `m2` recente, `hook_structure` diferentes) conta uma vez (`overview.posts` = 8 via `loadBriefPosts`) com o `hookStructure` de `m2` (Review Focus).
  - `loadResearchContext` continua passando (`pnpm --filter @repo/jobs test test/research.test.ts test/research-steps.test.ts`).
- [ ] **Step 2: Run** — `pnpm --filter @repo/jobs test test/weekly-brief.test.ts` → FAIL.
- [ ] **Step 3: Implement** `loadResearchBusiness` (+ uso em `context.ts`), `eligible.ts`, `weekly-brief.ts`.
- [ ] **Step 4: Run** — `pnpm --filter @repo/jobs test test/weekly-brief.test.ts test/research.test.ts test/research-steps.test.ts` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(jobs): brief semanal automático por company e rede" -- packages/jobs/src/research packages/jobs/src/brief/eligible.ts packages/jobs/src/handlers/weekly-brief.ts packages/jobs/test/weekly-brief.test.ts`

---

### Task 5: Filas, workers e cron no pg-boss

**Files:**
- Modify: `packages/jobs/src/queues.ts` (fim do objeto: `weekly_brief`, `weekly_brief_company`), `packages/jobs/src/boss.ts` (cada item no próprio bloco)
- Test: `packages/jobs/test/boss.test.ts`

**Interfaces:**
- Consumes: `weeklyBrief`, `weeklyBriefCompany`, `WeeklyBriefData` (Task 4); `WEEKLY_BRIEF_CRON`, `BRIEF_EXPIRE_SECONDS` (Task 2).
- Produces: `QUEUE_CONFIG` + `['weekly_brief', retries]`, `['weekly_brief_company', { ...retries, policy: 'exclusive', expireInSeconds: BRIEF_EXPIRE_SECONDS }]` (fora de `JOB_QUEUES`, sem dead letter); `bossEnqueue`: `weekly_brief_company` com `singletonKey = data.companyId`; `registerWorkers` liga os dois; `scheduleCrons`: `boss.schedule('weekly_brief', WEEKLY_BRIEF_CRON, null, { tz: CRON_TZ })`.

- [ ] **Step 1: Write the failing tests** (no `boss.test.ts`, seguindo os existentes):
  - `createQueues`: `boss.getQueue('weekly_brief_company')` tem `policy 'exclusive'`, `expireInSeconds 600`, `retryLimit 2`, sem `deadLetter`; `weekly_brief` com `retryLimit 2`.
  - `bossEnqueue(boss)('weekly_brief_company', { companyId: X })` duas vezes → só um job na fila (`boss.findJobs('weekly_brief_company', { data: { companyId: X } })` ou consulta ao schema de teste) com `singletonKey X`.
  - `scheduleCrons`: `boss.getSchedules()` contém `{ name: 'weekly_brief', cron: '0 5 * * 1', options.tz 'America/Sao_Paulo' }`.
- [ ] **Step 2: Run** — `pnpm --filter @repo/jobs test test/boss.test.ts` → FAIL.
- [ ] **Step 3: Implement** em `queues.ts` e `boss.ts`.
- [ ] **Step 4: Run** — `pnpm --filter @repo/jobs test test/boss.test.ts` → PASS; `pnpm --filter @repo/jobs typecheck` limpo.
- [ ] **Step 5: Commit** — `git commit -m "feat(jobs): filas e cron do brief semanal" -- packages/jobs/src/queues.ts packages/jobs/src/boss.ts packages/jobs/test/boss.test.ts`

---

### Task 6: Resultado do card e consulta `getPipelineResults` (core)

**Files:**
- Create: `packages/core/src/actions/pipeline-results.ts`
- Modify: `packages/core/src/index.ts` (exporta o que está em Produces)
- Test: `packages/core/test/pipeline-results.test.ts`

**Interfaces:**
- Produces:

```ts
export const RESULT_MATURE_DAYS = 14 // mesmo valor de BRIEF_MATURE_DAYS (packages/jobs/src/config.ts)
export type CardResult = { … }        // exatamente o tipo do spec (seção "Resultado de um card")
/** `left join lateral` em post_with_score pelo published_post_id; `alias` do card (padrão `c`); colunas prefixadas `r_`. */
export function cardResultJoin(cardAlias?: string): SQL
export const CARD_RESULT_COLUMNS: SQL   // r_post_id, r_url, r_posted_at, r_score_metric, r_metric_value, r_views, r_likes, r_comments, r_shares, r_outlier_score, r_outlier_tier, r_maturing
export type CardResultRow = { r_post_id: string | null; …; r_maturing: boolean | null }
export function toCardResult(row: CardResultRow): CardResult | null   // null sem post; numeric → number; posted_at → toSaoPauloIso
export type ResultRow = { card_id: string; title: string; source_type: CardSource; format: CardFormat; parent_card_id: string | null; archetypes: number[] | null; linked: boolean; maturing: boolean; outlier_score: number | null }
export type ResultGroup = { key: string; label: string; n: number; median_outlier: number; hits: number; hit_rate: number; small: boolean; best: { card_id: string; title: string; outlier_score: number } | null }
export type PipelineResults = { period_days: number; platform: Platform | null; totals: { published: number; unlinked: number; maturing: number; unmeasured: number; measured: number }; by_source: ResultGroup[]; by_archetype: ResultGroup[]; by_format: ResultGroup[]; by_lineage: ResultGroup[] }
export function summarizeResults(rows: ResultRow[]): Omit<PipelineResults, 'period_days' | 'platform'>
export async function getPipelineResults(deps: ActionDeps, ctx: RequestContext, a?: { platform?: Platform; periodDays?: number }): Promise<PipelineResults>
```

- `metric_value` = `post_score_metric(...)` (já é a métrica da rede); `maturing` = `posted_at > now() - interval '14 days'` no SQL.
- Totais são uma partição: sem post → `unlinked`; senão `maturing` → `maturing`; senão outlier nulo → `unmeasured`; senão `measured`. `published` = soma.
- Grupos só sobre `measured`, ordenados por `median_outlier` desc; `small = n < 3`; acerto `≥ 2`. Chaves/rótulos: fonte `research`→`Pesquisa do dia`, `own`→`Meu post`, `rival`+`reference`→chave `inspiration`/`Inspiração`, `reddit`→`Reddit`, `free`→`Livre`; arquétipo: cada número de `archetypes` (`ARCHETYPE_NAMES`), card com 2 conta nos 2, sem ideia não entra; formato: `reel Reel, carousel Carrossel, text Texto, image Imagem, document Documento, video Vídeo`; linhagem `original`/`Original`, `variation`/`Variação`.
- Consulta: `withUser`, `c.company_id = ctx.companyId`, `c.status = 'published'`, `platform` opcional, `left join research_idea ri on ri.id = c.source_research_idea_id and ri.company_id = c.company_id`; janela: com post `posted_at >= now() − periodDays`, sem post `c.updated_at >= now() − periodDays`. `periodDays` padrão 90; fora de 7–365 → `ActionError('invalid_body', 'period_days: de 7 a 365')`.

- [ ] **Step 1: Write the failing tests** (`pipeline-results.test.ts`; modelo de setup: `packages/core/test/pipeline.test.ts`; posts próprios com ≥ 5 anteriores para ter outlier):
  - `summarizeResults` puro: arquétipos `[1,5]` aparecem em `by_archetype` com chaves `'1'` e `'5'`; variação × original em `by_lineage`; `rival` e `reference` no mesmo grupo `inspiration`; grupo de 2 → `small true`; `best` = maior outlier.
  - consulta: card publicado com post de 20 dias e outlier → `measured 1`; post de 5 dias → `maturing 1`; post sem outlier (conta nova) → `unmeasured 1`; publicado sem post → `unlinked 1`; card `ready` não conta; post de 120 dias fora da janela padrão e dentro com `periodDays 180`.
  - isolamento: cards da company B nunca aparecem para A; superadmin (`makePlatformAdmin`) com `ctx.companyId = A` vê só os de A (Review Focus).
  - `periodDays 6` e `366` → `ActionError` `invalid_body`.
- [ ] **Step 2: Run** — `pnpm --filter @repo/core test test/pipeline-results.test.ts` → FAIL.
- [ ] **Step 3: Implement** `pipeline-results.ts` e exports.
- [ ] **Step 4: Run** — mesmo comando → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): resultado do card publicado e getPipelineResults" -- packages/core/src/actions/pipeline-results.ts packages/core/src/index.ts packages/core/test/pipeline-results.test.ts`

---

### Task 7: `result` em `list_pipeline` e `get_pipeline_card`

**Files:**
- Modify: `packages/core/src/mcp/tools/pipeline.ts`
- Test: `packages/core/test/mcp/pipeline.test.ts`

**Interfaces:**
- Consumes: `cardResultJoin`, `CARD_RESULT_COLUMNS`, `toCardResult`, `CardResult` (Task 6).
- Produces: `CardItem.result: CardResultSchema.nullable()` (zod espelho do `CardResult`, exportado do mesmo arquivo como `CardResultSchema`). `CardOutput` (create/update/adapt) passa a ser `CardItem.omit({ result: true }).extend(...)`: essas tools não mudam de saída.
- Linha: `cardLine` acrescenta, quando `result`: ` · rendeu 3,4× hit (12.300 views)`; LinkedIn `(230 de engajamento)`; `medindo` no lugar do tier quando `maturing`; sem outlier: ` · rendeu sem multiplicador (… views)`. Multiplicador com 1 casa e vírgula; número com `fmtNumber`.
- `get_pipeline_card`: linha `Resultado: <o mesmo texto sem o " · rendeu ">` e, se `maturing`, `O post tem N dias: o número ainda sobe.` (N = dias inteiros desde `posted_at`).
- Descrição do `update_pipeline_card`: acrescentar "Ligar `published_post_id` faz o card mostrar o resultado (`result`) e entrar no `get_pipeline_results`."

- [ ] **Step 1: Write the failing tests** em `mcp/pipeline.test.ts` (novo `describe('resultado do card')`, com company própria e conta `own` IG e LI com ≥ 6 posts):
  - `list_pipeline`: card publicado IG ligado a post de 20 dias com 12300 views e outlier → `result.score_metric 'views'`, `result.maturing false`, texto contém `rendeu ` e `(12.300 views)`; card não publicado → `result null`.
  - LinkedIn: texto contém `de engajamento)` e não `views)`.
  - post de 3 dias → texto `medindo`; `get_pipeline_card` contém `O post tem 3 dias: o número ainda sobe.`
  - post sem base (conta com 2 posts) → `sem multiplicador`, `result.outlier_score null`.
  - `update_pipeline_card` continua validando o output (o `makeCaller` já confere `output.safeParse`).
- [ ] **Step 2: Run** — `pnpm --filter @repo/core test test/mcp/pipeline.test.ts` → FAIL.
- [ ] **Step 3: Implement** nos dois handlers (join no SQL existente) e na `cardLine`.
- [ ] **Step 4: Run** — mesmo comando → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): resultado do post publicado nos cards do MCP" -- packages/core/src/mcp/tools/pipeline.ts packages/core/test/mcp/pipeline.test.ts`

---

### Task 8: Tool `get_pipeline_results`

**Files:**
- Modify: `packages/core/src/mcp/tools/pipeline.ts` (nova tool no fim do bloco de leitura), `packages/core/src/mcp/index.ts` (import e `TOOLS`: bloco `// A — ciclo de aprendizado` logo depois de `getPipelineCardTool`)
- Modify: `apps/mcp/test/protocol.test.ts` (`READ_TOOLS` + `'get_pipeline_results'`; `33 → 34` tools e `34 → 35` no texto do `it`)
- Test: `packages/core/test/mcp/pipeline.test.ts`

**Interfaces:**
- Consumes: `getPipelineResults`, `PipelineResults` (Task 6).
- Produces: `getPipelineResultsTool` (`name 'get_pipeline_results'`, `title 'Resultados da pipeline'`), input `{ platform?: platformArg, period_days?: z.number().int().min(7).max(365) }` com as descrições do spec; output = `PipelineResults` em zod; `annotations { readOnlyHint: true, idempotentHint: true }`; descrição exata do spec.
- Texto: `N cards publicados em D dias (M medidos, K medindo, U sem post ligado — ligue com \`update_pipeline_card\` e \`published_post_id\`).`; sem `platform` acrescenta `Instagram e LinkedIn juntos: o multiplicador é relativo a cada conta.`; por grupo não vazio, `Por fonte:` / `Por arquétipo:` / `Por formato:` / `Original × variação:` e linhas `- Pesquisa do dia: 4 posts, mediana 2,1×, 3 de 4 ≥2×` (+ ` (amostra pequena)` se `small`). Sem medidos: `Ainda não há card publicado medido; ligue os posts aos cards e volte depois de 14 dias.`

- [ ] **Step 1: Write the failing tests**:
  - `get_pipeline_results` sem `platform` → `structuredContent.platform null`, texto com `juntos`; com `platform 'instagram'` → só cards IG em `totals.published`.
  - `period_days 6` → `isError true`, `errorCode 'invalid_body'` (ver conflito no relatório: o spec diz `invalid_args`, mas o `runTool` devolve `invalid_body` para argumento fora do schema; `invalid_args` é dos playbooks).
  - company sem publicados → texto `Ainda não há card publicado medido`.
  - `protocol.test.ts`: lista com `get_pipeline_results`, 34 tools.
- [ ] **Step 2: Run** — `pnpm --filter @repo/core test test/mcp/pipeline.test.ts` → FAIL.
- [ ] **Step 3: Implement** a tool e o registro em `TOOLS`.
- [ ] **Step 4: Run** — `pnpm --filter @repo/core test test/mcp/pipeline.test.ts test/mcp/research.test.ts test/mcp/prompts.test.ts` → PASS; `pnpm turbo run build --filter=@repo/core...` e `pnpm --filter @repo/mcp test test/protocol.test.ts` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): tool get_pipeline_results" -- packages/core/src/mcp/tools/pipeline.ts packages/core/src/mcp/index.ts packages/core/test/mcp/pipeline.test.ts apps/mcp/test/protocol.test.ts`

---

### Task 9: Origem do brief e card parado no `get_workspace`

**Files:**
- Modify: `packages/core/src/actions/content-brief.ts`, `packages/core/src/mcp/tools/hooks.ts` (`get_content_brief`), `packages/core/src/mcp/tools/workspace.ts`
- Test: `packages/core/test/mcp/workspace.test.ts`, `packages/core/test/mcp/hooks.test.ts`

**Interfaces:**
- Produces:
  - `ContentBrief` ganha `origin: Origin` e `originDetail: string | null` (`saveContentBrief` e `getContentBriefs` devolvem).
  - Saída de `get_content_brief`: cada brief ganha `automatic: boolean` (`originDetail === 'weekly_brief'`); cabeçalho do texto `## instagram (2026-10-26) (automático, de segunda 26/10)` ou `(guardado na conversa em 22/10)` (dia da semana e data em São Paulo).
  - `WorkspaceOutput.content_briefs[]` ganha `automatic`; `WorkspaceOutput.stale_cards: { count: number; threshold_days: number; items: { id, title, status: 'idea'|'script'|'ready', platform, days_stale: number }[] }`.
  - Em `workspace.ts`: `export const STALE_CARD_DAYS = 7`, `export const STALE_ITEMS_MAX = 5`.
- Regra (SQL): `status in ('idea','script','ready') and updated_at < now() − 7 d and (planned_for is null or planned_for < now())`, `company_id = cid`; `count(*)` à parte; itens `order by updated_at asc limit 5`; `days_stale = floor(extract(epoch from now() − updated_at) / 86400)`.
- Texto, logo depois da linha `Pipeline: …`, só com `count > 0`: `Cards parados há mais de 7 dias: 4 (o mais antigo: "Título" em roteiro há 19 d). Pergunte se a pessoa quer retomar, adaptar ou apagar; não mexa sem o "sim".` (status em PT: ideia/roteiro/pronto).

- [ ] **Step 1: Write the failing tests** (cards inseridos pelo `adminSql` com `updated_at` explícito: o trigger `set_updated_at` só roda no update):
  - 6 cards parados (10–20 dias) + 1 publicado antigo + 1 `ready` antigo com `planned_for` daqui a 14 dias + 1 `idea` de 3 dias → `count 6`, `items` 5, primeiro é o de 20 dias, nenhum publicado/planejado/novo; texto contém `Cards parados há mais de 7 dias: 6 (o mais antigo:` e `não mexa sem o "sim"`.
  - card `script` antigo com `planned_for` 2 dias atrás → conta (Review Focus).
  - company sem parados → `count 0` e o texto não contém `Cards parados`.
  - superadmin com `ctx.companyId` de A não vê parados de B (Review Focus).
  - `content_briefs[0].automatic true` para brief inserido com `origin 'automation', origin_detail 'weekly_brief'`; `false` para `origin 'mcp'`.
  - `hooks.test.ts`: `get_content_brief` devolve `automatic` e o texto `(automático, de ` / `(guardado na conversa em `.
- [ ] **Step 2: Run** — `pnpm --filter @repo/core test test/mcp/workspace.test.ts test/mcp/hooks.test.ts` → FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** — mesmo comando → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): card parado e origem do brief no MCP" -- packages/core/src/actions/content-brief.ts packages/core/src/mcp/tools/hooks.ts packages/core/src/mcp/tools/workspace.ts packages/core/test/mcp/workspace.test.ts packages/core/test/mcp/hooks.test.ts`

---

### Task 10: Playbook `analisar_meu_conteudo`

**Files:**
- Modify: `packages/core/src/mcp/prompts/analisar_meu_conteudo.md` (o `markdown.generated.ts` é regerado pelo `gen:md` do build/test; commitar o gerado junto)
- Test: `packages/core/test/mcp/prompts.test.ts` (`ROTEIROS.analisar_meu_conteudo` ganha `'get_pipeline_results'` depois de `'posting_time_performance'`, e `'update_pipeline_card'` se a ordem de 1ª menção o incluir — conferir com a saída do teste)
- Modify (se citar o texto): `apps/web/test/mcp-prompts.test.ts`

- [ ] **Step 1: Write the failing test** — ajustar `ROTEIROS` e acrescentar `expect(getPrompt('analisar_meu_conteudo', {}).text).toContain('O autor.ai também atualiza este brief sozinho toda segunda')` (usar a forma de chamar `getPrompt` que o arquivo já usa).
- [ ] **Step 2: Run** — `pnpm --filter @repo/core test test/mcp/prompts.test.ts` → FAIL.
- [ ] **Step 3: Edit the markdown** — novo passo 5 (texto exato do spec), renumerar 5→6, 6→7, 7→8; no diagnóstico, depois de "Por dimensão", o item **De onde vêm os acertos:** do spec; no passo de guardar o brief, a frase do spec.
- [ ] **Step 4: Run** — `pnpm --filter @repo/core test test/mcp/prompts.test.ts test/mcp/playbook.test.ts` → PASS; `pnpm turbo run build --filter=@repo/core...` e `pnpm --filter web test test/mcp-prompts.test.ts` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(core): analisar_meu_conteudo lê os resultados da pipeline" -- packages/core/src/mcp/prompts/analisar_meu_conteudo.md packages/core/src/mcp/markdown.generated.ts packages/core/test/mcp/prompts.test.ts`

---

### Task 11: Web — resultado e selo de parado no quadro

**Files:**
- Create: `apps/web/src/lib/pipeline.ts`
- Modify: `apps/web/src/lib/queries/pipeline.ts` (`CARD_COLUMNS`: `published_post` com `id, platform, score_metric, views, likes, comments, shares, outlier_score, outlier_tier, posted_at, url, caption, thumbnail_url`; `PipelineCardItem.publishedPost` com esses campos e `outlier_score: number | null` convertido com `Number` em `toItem`)
- Modify: `apps/web/src/components/pipeline/PipelineCard.tsx`
- Test: `apps/web/test/pipeline/stale.test.ts`, `apps/web/test/pipeline/pipeline.test.tsx` (casos novos)

**Interfaces:**
- Produces (`lib/pipeline.ts`):

```ts
export const STALE_CARD_DAYS = 7 // mesmo valor do core (STALE_CARD_DAYS em packages/core/src/mcp/tools/workspace.ts)
export const RESULT_MATURE_DAYS = 14 // mesmo valor do core
export function staleDays(card: { status: CardStatus; updated_at: string; planned_for: string | null }, now: Date): number | null
export type WebCardResult = { tier: OutlierTier | null; score: number | null; metric: 'views' | 'engagement'; value: number | null; likes: number | null; comments: number | null; shares: number | null; postedAt: string | null; maturing: boolean; url: string | null }
export function cardResultOf(p: NonNullable<PipelineCardItem['publishedPost']>, now: Date): WebCardResult  // value: views (IG) ou likes + 2·comments + 3·shares (LI; null se os três nulos)
```
- `PipelineCardBody`: publicado com post → `OutlierBadge compact` (tier/score; `maturing` → texto `medindo` ao lado) + `Metric` (`metric="views"` com `aria-label="Views"` no Instagram; no LinkedIn o valor de engajamento com `aria-label="Engajamento"`); `staleDays !== null` → `Badge` neutro com ícone `Clock` (lucide), texto `parado há N d`, `title="Sem edição há N dias"`, na linha da data.

- [ ] **Step 1: Write the failing tests**:
  - `stale.test.ts`: `updated_at` = now − 7 d exatos → `null`; now − 7 d − 1 min → `7`; now − 19 d → `19`; status `published` → `null`; `planned_for` no futuro → `null`; `planned_for` no passado → número.
  - `cardResultOf` LI: likes 10, comments 5, shares 2 → `value 26`; os três nulos → `null`; post de 3 dias → `maturing true`.
  - `pipeline.test.tsx` (mock do Supabase existente; acrescentar as colunas novas nas linhas): card `script` com `updated_at` de 10 dias mostra `parado há 10 d` com `title` `Sem edição há 10 dias`; card publicado IG mostra o multiplicador (`3,4×`) e `aria-label="Views"`; LI mostra `aria-label="Engajamento"`; publicado com post de 3 dias mostra `medindo`.
- [ ] **Step 2: Run** — `pnpm --filter web test test/pipeline` → FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** — `pnpm --filter web test test/pipeline` → PASS; `pnpm --filter web typecheck` limpo.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): resultado do post e selo de card parado no quadro" -- apps/web/src/lib/pipeline.ts apps/web/src/lib/queries/pipeline.ts apps/web/src/components/pipeline/PipelineCard.tsx apps/web/test/pipeline`

---

### Task 12: Web — bloco Resultado no editor

**Files:**
- Create: `apps/web/src/components/pipeline/CardResult.tsx`
- Modify: `apps/web/src/components/pipeline/CardEditor.tsx` (renderiza `<CardResult>` acima do `PropLabel` "Post publicado" ~linha 630, só com `card.publishedPost`)
- Test: `apps/web/test/pipeline/card-result.test.tsx`

**Interfaces:**
- Consumes: `cardResultOf`, `WebCardResult` (Task 11).
- Produces: `export function CardResult({ post, now }: { post: NonNullable<PipelineCardItem['publishedPost']>; now?: Date })` — título "Resultado"; `OutlierBadge` (tier, score, `metric`); Instagram: views; LinkedIn: engajamento + curtidas, comentários e compartilhamentos; `publicado há N d` (`formatRelative`); `maturing` → `Ainda medindo: o número sobe até uns 14 dias`; score nulo → `Poucos posts anteriores para comparar (precisa de 5)`.

- [ ] **Step 1: Write the failing tests** — IG com score 3.4/hit: texto `Resultado`, `3,4×`, views; LI: `Engajamento`, `Curtidas`, `Comentários`, `Compartilhamentos`; post de 3 dias: `Ainda medindo: o número sobe até uns 14 dias`; score nulo: `Poucos posts anteriores para comparar (precisa de 5)`.
- [ ] **Step 2: Run** — `pnpm --filter web test test/pipeline/card-result.test.tsx` → FAIL.
- [ ] **Step 3: Implement** e ligar no `CardEditor`.
- [ ] **Step 4: Run** — `pnpm --filter web test test/pipeline` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): bloco Resultado no editor do card" -- apps/web/src/components/pipeline/CardResult.tsx apps/web/src/components/pipeline/CardEditor.tsx apps/web/test/pipeline/card-result.test.tsx`

---

### Task 13: Seed e E2E

**Files:**
- Modify: `apps/web/e2e/seed.ts` (na lista de cards do criador: um `script` "Roteiro esquecido" inserido com `updated_at = now() - interval '10 days'` — o insert precisa da coluna `updated_at` explícita; e conferir que o card publicado "Bastidores do estúdio" aponta para um post com ≥ 5 anteriores e > 14 dias, senão ligar a um que tenha)
- Modify: `apps/web/e2e/pipeline.spec.ts` (fixture dos títulos em `seedFixture` se o arquivo usa `f.cards.*`)

- [ ] **Step 1: Write the failing E2E** — no quadro, o card "Roteiro esquecido" mostra `parado há 10 d`; o card publicado mostra um multiplicador (`/\d+,\d×/`).
- [ ] **Step 2: Run** — só se as portas 8787 e 3000 estiverem livres (`lsof -i :8787 -i :3000` vazio; outros agentes podem estar usando): `pnpm build && pnpm --filter web e2e e2e/pipeline.spec.ts` → FAIL. Portas ocupadas: não derrubar processo de ninguém; pular a execução e registrar no relatório.
- [ ] **Step 3: Implement** no seed.
- [ ] **Step 4: Run** — mesmo comando → PASS (ou registrado como não executado).
- [ ] **Step 5: Commit** — `git commit -m "test(web): seed e e2e do card parado e do resultado" -- apps/web/e2e/seed.ts apps/web/e2e/pipeline.spec.ts`

---

### Task 14: CLAUDE.md e verificação final

**Files:**
- Modify: `CLAUDE.md` (seção nova **Ciclo de aprendizado** na parte do MCP, com o conteúdo do spec "Deploy e CLAUDE.md"; em "Pendente antes de produção", a migration `20261024000100_ciclo_aprendizado.sql` e a conferência da primeira segunda)

- [ ] **Step 1: Edit `CLAUDE.md`** (só acrescentar).
- [ ] **Step 2: Build e testes do repo** — `pnpm build`, `pnpm typecheck`, `pnpm test`. Esperado: tudo verde. Falha que venha de estado da stack compartilhada (tabela/coluna de outro agente, ex. o drift de "toda tabela existe no Drizzle") é investigada com `superpowers:systematic-debugging` e, se não for deste branch, registrada no relatório com a saída.
- [ ] **Step 3: Commit** — `git commit -m "docs: ciclo de aprendizado no CLAUDE.md" -- CLAUDE.md`

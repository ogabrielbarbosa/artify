# C1 — Métricas de evolução: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** curva do post em 1/3/7/14/28 dias comparada à própria conta na mesma idade (`get_post.growth`, `list_posts` com `at_day`, bloco no detalhe do post) e seguidores líquidos por dia (`followers_daily`, dashboard e `get_account_overview.followers_by_day`).

**Architecture:** duas migrations só de funções SQL (`security invoker`, RLS vale dentro) são a regra; o `core` só lê e formata (`growth.ts` + tools de post e conta); o web lê as mesmas funções pelo PostgREST com o JWT. Nenhuma tabela, coluna, tool, fila ou job novo.

**Tech Stack:** Postgres (Supabase), Drizzle `sql` em `packages/core`, zod, Vitest, Next.js 16 + TanStack Query + recharts.

**Spec:** `docs/superpowers/specs/2026-10-23-c-metricas-de-evolucao-design.md` (seções C1.1 e C1.3) e `docs/superpowers/specs/2026-10-23-releitura-noe-roadmap-design.md` (as seções "Alinhamento final dos contratos" e "Decisões do Gabriel sobre os specs" valem sobre o spec).

## Global Constraints

- **C1.2 sai inteiro** (decisão do Gabriel, 2026-10-23): `SYNC_WINDOW_DAYS` continua 30, não existe `SYNC_POST_LIMIT`, `collectAccount`/`syncAccount` e `packages/jobs/test/sync.test.ts` não mudam. Nada em `packages/jobs`.
- Marcos: `GROWTH_DAYS = [1, 3, 7, 14, 28]`; tolerância 1 d (1 e 3), 2 d (7), 3 d (14), 5 d (28); faixa do marco `d` = `(posted_at + d − tol(d), posted_at + d]`.
- Base do marco: mediana do valor no marco dos até 20 posts anteriores da mesma conta **que têm o ponto**, ordem `(posted_at, id)` como o `post_with_score`; nula com menos de 5.
- Valor = `public.post_score_metric(platform, views, likes, comments, shares)` do snapshot.
- Migrations: `supabase/migrations/20261024000300_curva_post.sql` e `supabase/migrations/20261024000301_seguidores_por_dia.sql`; só somam.
- Toda função: `language sql stable security invoker set search_path = ''` (a tolerância é `immutable`), `revoke all ... from public, anon` e `grant execute ... to authenticated, app_user`.
- Banco de teste compartilhado: **nunca** `supabase db reset`. Aplicar cada migration com `docker exec -i supabase_db_creatorhub psql -U postgres -d postgres -v ON_ERROR_STOP=1 < <arquivo>`. Testes criam a própria company (`createTestUser`) e nunca contam linhas globais.
- Datas de saída do MCP em `toSaoPauloIso`; métricas nulas com `metricWithReason`; razões com 2 casas.
- Arquivos compartilhados com outros sub-projetos (`prompts/*.md`, `prompts.test.ts`, `database.types.ts`, `CLAUDE.md`): só acrescentar, nunca reordenar.
- Node 22 (`source ~/.nvm/nvm.sh && nvm use` no worktree). Todos os comandos rodam em `/Users/gabrielbarbosa/projects/gabriel/autoria-worktrees/c-metricas`.
- Commits por task com pathspec: `git commit -m "..." -- <paths>`, mensagem terminando em `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Snapshot fora da faixa do marco** (sync falhou no dia 7, só há o do dia 5): o ponto do dia 7 tem de vir nulo com `no_snapshot`, nunca o número do dia 5 → teste na Task 1 (`fora da tolerância → nulo`) e na Task 3 (`no_snapshot`).
2. **Ponto anterior ao período no mesmo dia de SP** (o dashboard pede `now() − 30 d`, no meio do dia): o "ponto anterior" do `followers_daily` tem de ser de um dia de SP **anterior** ao primeiro dia do período, senão o primeiro dia sai com `days_since_previous = 0` → teste na Task 2 (`ponto anterior no mesmo dia de SP não conta`).
3. **Superadmin ou outra company**: `post_growth` não filtra company (a RLS é teto); `readGrowth` e o `list_posts` têm de prender em `company_id` do contexto, e outra company não vê nada → teste RLS na Task 1 e `not_found` de outra company na Task 3.
4. **Cursor do `at_day` reaproveitado com outro marco** (`at_day: 7` → `at_day: 14` com o mesmo `cursor`): a chave numérica é de outro marco; tem de dar `invalid_body`, não página errada → teste na Task 4.
5. **Base zero** (todos os anteriores com 0 views no marco): `ratio` nulo, não `Infinity` nem erro → teste na Task 3 (`base 0 → ratio nulo`).

---

## Arquivos

| Arquivo | Responsabilidade |
|---|---|
| Create `supabase/migrations/20261024000300_curva_post.sql` | `post_growth_tolerance`, `post_growth`, `post_value_at_day`, `post_growth_baseline` |
| Create `supabase/migrations/20261024000301_seguidores_por_dia.sql` | `followers_daily` |
| Create `packages/db/test/curva-post.test.ts`, `packages/db/test/seguidores-por-dia.test.ts` | regras SQL |
| Create `packages/core/src/growth.ts` | `GROWTH_DAYS`, tipos, `readGrowth`, `growthMissing` |
| Modify `packages/core/src/index.ts` | reexporta `growth.ts` |
| Modify `packages/core/src/mcp/format.ts` | `fmtCompact` |
| Modify `packages/core/src/mcp/tools/posts.ts` | `get_post.growth` + linha do resumo; `list_posts` com `at_day` |
| Modify `packages/core/src/mcp/tools/accounts.ts` | `followers_by_day` + linha do resumo |
| Create `packages/core/test/mcp/posts-growth.test.ts` | `growth` e `at_day` com cenário próprio (o `posts.test.ts` tem contagens fixas da company A; não mexer) |
| Modify `packages/core/test/mcp/accounts.test.ts` | `followers_by_day` |
| Modify `packages/core/src/mcp/prompts/analisar_meu_conteudo.md`, `analisar_rivais.md`, `packages/core/test/mcp/prompts.test.ts` | frase da curva |
| Modify `apps/web/src/lib/queries/posts.ts` | `usePostGrowth`, `toGrowthPoints` |
| Create `apps/web/src/components/library/GrowthCurve.tsx` | bloco "Curva de crescimento" |
| Modify `apps/web/src/components/library/PostDetail.tsx` | monta o bloco abaixo dos dois `SnapshotChart` |
| Modify `apps/web/src/lib/queries/dashboard.ts`, `apps/web/src/components/dashboard/FollowersChart.tsx` | `followers_daily`, barras do líquido |
| Modify `apps/web/src/lib/database.types.ts` | entradas das 5 funções novas, à mão (ver Task 7) |
| Create `apps/web/test/library/growth-curve.test.tsx`, `apps/web/test/dashboard/followers-chart.test.tsx` | web |
| Modify `CLAUDE.md` | seção C1 |

---

### Task 1: Migration da curva do post

**Files:**
- Create: `supabase/migrations/20261024000300_curva_post.sql`
- Test: `packages/db/test/curva-post.test.ts`

**Interfaces:**
- Produces (SQL, usado pelas Tasks 3, 4 e 7):
  - `public.post_growth_tolerance(p_day int) returns interval` — `immutable`; `1→'1 day'`, `3→'1 day'`, `7→'2 days'`, `14→'3 days'`, `28→'5 days'`, outro → `null`.
  - `public.post_growth(p_post_ids uuid[]) returns table (post_id uuid, day int, reached boolean, captured_at timestamptz, value numeric, views int, likes int, comments int, shares int)` — uma linha por post × marco (`cross join unnest(array[1,3,7,14,28])`), `left join lateral` no snapshot mais recente da faixa (`order by captured_at desc limit 1`), `reached = posted_at + make_interval(days => day) <= now()`, `value = post_score_metric(p.platform, s.views, s.likes, s.comments, s.shares)`. Post sem `posted_at` não devolve linha.
  - `public.post_value_at_day(p_post_id uuid, p_day int) returns numeric` — o `value` da mesma regra (nulo sem snapshot na faixa).
  - `public.post_growth_baseline(p_post_id uuid) returns table (day int, baseline_median numeric, posts int)` — 5 linhas; para cada marco, `posts` = quantos dos até 20 anteriores com valor não nulo (filtra não nulo **antes** do `limit 20`), `baseline_median = percentile_cont(0.5)` deles, nulo com `posts < 5`.

- [ ] **Step 1: Write the failing test** `packages/db/test/curva-post.test.ts`, no padrão do `frontend.test.ts` (`createTestUser`, `creatorFor`, `adminSql` para inserir, `withUser` para ler, `deleteTestUsers` no `afterAll`). Helpers locais: `newAccount(u, platform)`, `newPost(u, acc, daysAgo, platform)` (`posted_at = now() - make_interval(days => daysAgo)`), `snap(u, postId, hoursAfterPost, {views, likes, comments, shares})` (`captured_at = posted_at + make_interval(hours => h)`). Casos:

```ts
it('marco com snapshot na faixa: o mais recente da faixa vence', ...)
// post de 40 dias; snaps em +20h (100 views) e +23h (150) → dia 1 = 150, captured_at = o de +23h, reached true
it('snapshot fora da tolerância → nulo', ...)
// snap só em +5d (dia 7 tem faixa (5d, 7d]: +5d exato fica fora) → day 7: captured_at null, value null, reached true
it('reached falso para marco no futuro', ...)
// post de 2 dias: days 3,7,14,28 → reached false; day 1 reached true
it('LinkedIn usa engajamento', ...)
// post linkedin, snap +20h likes 10, comments 2, shares 1 → value 17; views null
it('post sem posted_at não devolve linha', ...)
it('post_value_at_day devolve o mesmo valor da curva', ...)
it('baseline: < 5 anteriores com o marco → nulo; com 5+ → mediana', ...)
// conta com 6 posts anteriores (daysAgo 60..55) com dia-7 = 100,200,300,400,500 e 1 sem snapshot no dia 7,
// + post alvo daysAgo 40 → day 7: posts 5, baseline_median 300; day 28 (só 4 anteriores com o marco) → posts 4, null
it('RLS: outra company não vê a curva nem a base', ...)
// withUser(b) → post_growth([postDeA]) vazio; post_growth_baseline(postDeA) com posts 0 em todos os marcos
it('funções são security invoker com search_path fixo; anon não executa', ...)
// pg_proc para post_growth, post_growth_baseline, post_value_at_day, post_growth_tolerance:
// prosecdef false, proconfig ['search_path=""'], has_function_privilege('anon', oid, 'execute') false
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @repo/db test test/curva-post.test.ts`
Expected: FAIL com `function post_growth(uuid[]) does not exist`.

- [ ] **Step 3: Write the migration** com as quatro funções acima, cabeçalho de comentário explicando marcos e tolerância, e os `revoke`/`grant` no fim. Aplicar:

```bash
docker exec -i supabase_db_creatorhub psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261024000300_curva_post.sql
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @repo/db test test/curva-post.test.ts`
Expected: PASS (9 testes).

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261024000300_curva_post.sql packages/db/test/curva-post.test.ts
git commit -m "feat(db): curva do post em 1/3/7/14/28 dias e base da conta na mesma idade" -- supabase/migrations/20261024000300_curva_post.sql packages/db/test/curva-post.test.ts
```

---

### Task 2: Migration dos seguidores por dia

**Files:**
- Create: `supabase/migrations/20261024000301_seguidores_por_dia.sql`
- Test: `packages/db/test/seguidores-por-dia.test.ts`

**Interfaces:**
- Produces: `public.followers_daily(p_account_id uuid, p_from timestamptz, p_to timestamptz, p_platform public.platform default null) returns table (day date, platform public.platform, followers int, net int, days_since_previous int)`, ordenado por `day, platform`.
  - Escopo igual ao `followers_series` (`20261017000003_score_por_rede.sql`): a conta e as do mesmo `creator_id`, filtradas por `p_platform`.
  - Ponto do dia = último `account_snapshot` com `followers` não nulo no dia de SP (`captured_at at time zone 'America/Sao_Paulo'`), por rede, com `captured_at` em `[p_from, p_to)`.
  - Ponto anterior (por rede) = último snapshot de um **dia de SP anterior** a `(p_from at time zone 'America/Sao_Paulo')::date`; entra só para o `lag`, não sai na resposta.
  - `net = followers − followers do ponto anterior`, `days_since_previous = day − dia do ponto anterior`; sem anterior, ambos nulos. `followers_series` não muda.

- [ ] **Step 1: Write the failing test** (mesmos helpers do `frontend.test.ts`: `newAccount`, `snapshot`; datas fixas como `FROM = '2026-09-01T03:00:00Z'` = meia-noite de SP):

```ts
it('líquido por dia: um ponto por dia de SP (último do dia)', ...)
// snaps 02/09 12h 1000, 03/09 10h 1030, 03/09 20h 1037 → [{day '2026-09-02', followers 1000, net null, dsp null},
//  {day '2026-09-03', followers 1037, net 37, dsp 1}]
it('lacuna de 2 dias: days_since_previous 2', ...)
// snaps 02/09 1000 e 04/09 1052 → segundo ponto net 52, dsp 2
it('ponto anterior a p_from dá o líquido do primeiro dia', ...)
// snap 30/08 980 (antes do período) e 02/09 1000 → 30/08 não sai; 02/09 net 20, dsp 3
it('ponto anterior no mesmo dia de SP não conta', ...)
// p_from = '2026-09-02T15:00:00Z'; snaps 02/09 13:00Z 990 (antes de p_from, mesmo dia de SP), 01/09 12:00Z 970, 02/09 20:00Z 1000
// → só 02/09: followers 1000, net 30, dsp 1
it('por rede: Instagram e LinkedIn da mesma pessoa têm séries separadas; p_platform filtra', ...)
it('security invoker, search_path fixo, anon não executa; outra company não vê', ...)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @repo/db test test/seguidores-por-dia.test.ts`
Expected: FAIL com `function followers_daily(...) does not exist`.

- [ ] **Step 3: Write the migration** (CTEs `scope`, `daily` com `distinct on (dia, platform)`, `prior` com `distinct on (platform)`, `union all` marcando `is_prior`, `lag(...) over (partition by platform order by day)`, filtro `not is_prior`) e aplicar com o `docker exec` da Task 1 trocando o arquivo.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @repo/db test test/seguidores-por-dia.test.ts test/frontend.test.ts`
Expected: PASS (o `frontend.test.ts` segue verde: `followers_series` intacta).

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(db): seguidores líquidos por dia (followers_daily)" -- supabase/migrations/20261024000301_seguidores_por_dia.sql packages/db/test/seguidores-por-dia.test.ts
```

(antes: `git add` dos dois arquivos)

---

### Task 3: Core `growth.ts` e `get_post.growth`

**Files:**
- Create: `packages/core/src/growth.ts`
- Modify: `packages/core/src/index.ts`, `packages/core/src/mcp/format.ts`, `packages/core/src/mcp/tools/posts.ts` (`GetPostOutput`, handler e descrição do `get_post`)
- Test: `packages/core/test/mcp/posts-growth.test.ts`

**Interfaces:**
- Consumes: `post_growth`, `post_growth_baseline` (Task 1).
- Produces (`packages/core/src/growth.ts`, reexportado em `index.ts`):

```ts
export const GROWTH_DAYS = [1, 3, 7, 14, 28] as const
export type GrowthDay = (typeof GROWTH_DAYS)[number]
export type GrowthMissing = 'not_reached' | 'no_snapshot' | 'metric_null'
export type GrowthPoint = {
  day: GrowthDay
  value: number | null
  captured_at: string | null      // toSaoPauloIso
  age_hours: number | null        // (captured_at − posted_at) em horas, 1 casa
  missing: GrowthMissing | null
  baseline_median: number | null  // 2 casas
  baseline_posts: number
  ratio: number | null            // value / baseline_median, 2 casas; nulo se base nula ou 0
}
export type PostGrowth = { metric: 'views' | 'engagement'; points: GrowthPoint[] }
/** reached falso → not_reached; sem captured_at → no_snapshot; value nulo → metric_null; senão null. */
export function growthMissing(r: { reached: boolean; captured_at: unknown; value: unknown }): GrowthMissing | null
/** Curva do post `postId` da company `companyId` (join em `post` com `company_id`); post sem `posted_at` → `points: []`. */
export async function readGrowth(tx: Tx, companyId: string, postId: string): Promise<PostGrowth>
```

- `packages/core/src/mcp/format.ts`: `export const fmtCompact = (n: number | null): string` — `Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })`, nulo → `'—'` (`1234 → '1,2 mil'`).
- `GetPostOutput` ganha `growth: z.object({ metric: ScoreMetric, points: z.array(GrowthPointSchema) })` com `GrowthPointSchema` espelhando `GrowthPoint` (`day: z.union(GROWTH_DAYS.map(z.literal))`, `missing: z.enum([...]).nullable()`).

- [ ] **Step 1: Write the failing test** `packages/core/test/mcp/posts-growth.test.ts` com company própria (`createTestUser({ companyName: 'Curva A' })` e `'Curva B'`), uma conta `own` `curva_eu`, `call` igual ao do `posts.test.ts` (valida `output.safeParse`). Cenário (Instagram): 5 posts anteriores (40–36 dias atrás) com snapshot em +23h (dia 1) = 100/200/300/400/500 e em +2d12h (dia 3) = 0 views em todos; post alvo de 35 dias com snapshots em +23h (1200 views), +2d12h (450 views), +13d (views `null`), nenhum em (5d, 7d] nem em (23d, 28d]; post recente de 2 dias com snapshot em +23h (80 views).

```ts
it('growth: ponto com valor, idade, base e razão', ...)
// alvo points[0] = { day: 1, value: 1200, age_hours: 23, missing: null, baseline_median: 300, baseline_posts: 5, ratio: 4 }
it('growth: os quatro estados de missing', ...)
// alvo: day 7 → no_snapshot (baseline_posts 0); day 14 → metric_null; recente: day 1 → null, day 3 → not_reached
it('base 0 → ratio nulo', ...)
// alvo day 3: value 450, baseline_median 0, ratio null
it('resumo traz a linha da curva', ...)
// texto contém 'Curva (views): 1d 1,2 mil (4x) · 3d 450 · 7d — (sem coleta) · 14d — (sem métrica) · 28d — (sem coleta)'
it('post de outra company → not_found (a curva nunca vaza)', ...)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @repo/core test test/mcp/posts-growth.test.ts`
Expected: FAIL (`growth` ausente: `toMatchObject` falha).

- [ ] **Step 3: Implement** `growth.ts`, `fmtCompact` e, no `get_post`: `growth: await readGrowth(tx, ctx.companyId, id)` no `data`; linha nova no `summary` logo depois da do outlier, no formato do spec:

`Curva (views): 1d 1,2 mil (0,8x) · 3d 4,5 mil (1,6x) · 7d — (sem coleta) · 14d ainda não · 28d ainda não.`

(`(engajamento)` no LinkedIn; razão omitida quando nula; `metric_null` → `— (sem métrica)`). Descrição da tool ganha: "`growth` traz a curva em 1/3/7/14/28 dias com a razão contra a conta na mesma idade: compare posts pela mesma idade, não pelo total."

- [ ] **Step 4: Run tests**

Run: `pnpm --filter @repo/core test test/mcp/posts-growth.test.ts test/mcp/posts.test.ts`
Expected: PASS (o `posts.test.ts` segue verde).

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(core): get_post traz a curva do post contra a conta na mesma idade" -- packages/core/src/growth.ts packages/core/src/index.ts packages/core/src/mcp/format.ts packages/core/src/mcp/tools/posts.ts packages/core/test/mcp/posts-growth.test.ts
```

---

### Task 4: `list_posts` com `at_day`

**Files:**
- Modify: `packages/core/src/mcp/tools/posts.ts` (`ListPostsInput`, `ListPostsOutput`, `readPostsCursor`, `selectPostSummaries`, handler)
- Test: `packages/core/test/mcp/posts-growth.test.ts`

**Interfaces:**
- Consumes: `post_value_at_day`, `post_growth_baseline` (Task 1); `GROWTH_DAYS`, `GrowthDay` (Task 3).
- Produces:
  - `ListPostsInput.at_day: z.union(GROWTH_DAYS.map(z.literal)).optional()` e `sort` aceita `'at_day'`.
  - `selectPostSummaries(tx, a)` ganha `atDay?: GrowthDay` e `sort: PostSort | 'at_day'`; com `atDay`, cada linha traz `at_day_value` e `at_day_ratio` (`round(value / base, 2)`, nulo com base nula ou 0); chave do sort `at_day` = `coalesce(public.post_value_at_day(p.id, d), -1)::numeric` (nulos por último). As outras chamadas (`get_post`, `search_posts`, `top_outliers`, `get_account_overview`) não passam `atDay` e não mudam.
  - Item do `list_posts`: `PostSummary.extend(z.object(metricFields(['at_day_value', 'at_day_ratio'] as const)).partial().shape)`; os campos só existem com `at_day`.
  - Cursor: `s` = `'at_day:<d>'` quando `sort === 'at_day'`; `readPostsCursor` compara com esse valor.

- [ ] **Step 1: Write the failing tests** (mesmo arquivo e cenário da Task 3, que tem posts de 35–40 dias e um de 2 dias):

```ts
it('at_day filtra quem já tem a idade e traz at_day_value/at_day_ratio', ...)
// list_posts { account: 'curva_eu', at_day: 7 } → o post de 2 dias não aparece; alvo traz at_day_value e _null_reason
it('sort at_day ordena pelo valor no marco, nulos por último, com cursor estável', ...)
// { at_day: 1, sort: 'at_day', limit: 2 } → página 1 [alvo 1200, 500]; next_cursor → página 2 começa em 400
it('sort at_day sem at_day → invalid_body', ...)
// errorCode 'invalid_body' (decisão do Gabriel), texto contém 'passe `at_day` para ordenar por idade'
it('cursor de outro marco → invalid_body', ...)
// cursor de { at_day: 1, sort: 'at_day' } usado com { at_day: 7, sort: 'at_day' }
it('sem at_day os itens não têm at_day_value (contrato antigo intacto)', ...)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @repo/core test test/mcp/posts-growth.test.ts`
Expected: FAIL (`at_day` rejeitado pelo schema → `invalid_body`).

- [ ] **Step 3: Implement.** No handler: `sort === 'at_day' && !args.at_day` → `throw new ActionError('invalid_body', 'passe \`at_day\` para ordenar por idade')`; com `at_day`, `where.push(dsql\`p.posted_at <= now() - make_interval(days => ${d})\`)`. Ratio via `left join lateral (select b.baseline_median from public.post_growth_baseline(p.id) b where b.day = d)`, só quando `atDay` vem. Descrição da tool ganha: "Com `at_day` (1, 3, 7, 14 ou 28) cada post traz o valor naquela idade e a razão contra a conta; `sort: at_day` mostra quem estava melhor no mesmo dia de vida."

- [ ] **Step 4: Run tests**

Run: `pnpm --filter @repo/core test test/mcp/posts-growth.test.ts test/mcp/posts.test.ts test/mcp/accounts.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(core): list_posts compara posts pela mesma idade (at_day)" -- packages/core/src/mcp/tools/posts.ts packages/core/test/mcp/posts-growth.test.ts
```

---

### Task 5: `get_account_overview.followers_by_day`

**Files:**
- Modify: `packages/core/src/mcp/tools/accounts.ts` (`OverviewOutput`, handler, descrição)
- Test: `packages/core/test/mcp/accounts.test.ts`

**Interfaces:**
- Consumes: `followers_daily` (Task 2), chamada com `acc.id`, o mesmo `from`/`to` do handler e `acc.platform`.
- Produces: `OverviewOutput.followers_by_day: z.array(z.object({ day: z.string(), followers: z.number(), net: z.number().nullable(), days_since_previous: z.number().nullable() }))` (`day` = `YYYY-MM-DD`).

- [ ] **Step 1: Write the failing test** no `describe('get_account_overview')`, sobre o cenário que já existe (`@fulano`: snapshots em −40 d 1000, −20 d 1100, −1 h 1250):

```ts
it('followers_by_day: líquido por dia com o ponto anterior ao período e melhor/pior dia no resumo', async () => {
  // period 30 → 2 pontos: { followers: 1100, net: 100, days_since_previous: 20 }, { followers: 1250, net: 150, days_since_previous: 20 }
  // day casa /^\d{4}-\d{2}-\d{2}$/; texto contém 'melhor dia +150' e 'pior dia +100'
})
// no teste 'sem snapshots e sem posts' existente, acrescente: followers_by_day: []
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @repo/core test test/mcp/accounts.test.ts`
Expected: FAIL (`followers_by_day` undefined).

- [ ] **Step 3: Implement.** `select day::text as day, followers, net, days_since_previous from public.followers_daily(...)`. Linha do resumo, depois da de seguidores, só se houver algum `net`: `Seguidores por dia: melhor dia +X (DD/MM), pior dia −Y (DD/MM).` (sinal com `+`/`−`, data do `day`; com `days_since_previous > 1` acrescente ` em N dias` ao número). Descrição da tool cita `followers_by_day`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @repo/core test test/mcp/accounts.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(core): get_account_overview traz seguidores líquidos por dia" -- packages/core/src/mcp/tools/accounts.ts packages/core/test/mcp/accounts.test.ts
```

---

### Task 6: Playbooks comparam pela curva

**Files:**
- Modify: `packages/core/src/mcp/prompts/analisar_meu_conteudo.md` (fim do passo 3), `packages/core/src/mcp/prompts/analisar_rivais.md` (fim do passo 3), `packages/core/test/mcp/prompts.test.ts` (`ROTEIROS.analisar_rivais`), `packages/core/src/mcp/markdown.generated.ts` (regerado)
- Test: `packages/core/test/mcp/prompts.test.ts`

- [ ] **Step 1: Update the test first**: em `ROTEIROS.analisar_rivais`, inserir `'list_posts'` logo depois de `'get_post'` (`[..., 'top_outliers', 'get_post', 'list_posts', 'search_posts']`) e acrescentar, no bloco de conteúdo dos prompts:

```ts
it('as análises comparam pela curva, não pelo total', () => {
  for (const name of ['analisar_meu_conteudo', 'analisar_rivais']) {
    expect(getPrompt(name)!.render({})).toMatch(/`at_day`: 7/)
    expect(getPrompt(name)!.render({})).toMatch(/get_post\.growth/)
  }
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @repo/core test test/mcp/prompts.test.ts`
Expected: FAIL nos dois testes.

- [ ] **Step 3: Add the sentence** (texto fixo do spec) ao fim do passo 3 dos dois arquivos: `Compare posts pela curva (\`list_posts\` com \`at_day\`: 7, \`get_post.growth\`), não pelo total: posts novos ainda não terminaram de crescer.` (o `analisar_rivais` usa também `kind` `rival` no exemplo: `list_posts` com `kind` `rival` e `at_day`: 7). Regerar: `pnpm --filter @repo/core gen:md`.

- [ ] **Step 4: Run tests**

Run: `pnpm --filter @repo/core test test/mcp/prompts.test.ts test/mcp/playbook.test.ts`
Expected: PASS. Se a ordem de 1ª menção sair diferente, ajuste a posição da frase (não o `ROTEIROS`) até a ordem ser a do Step 1.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(core): playbooks de análise comparam posts pela curva" -- packages/core/src/mcp/prompts/analisar_meu_conteudo.md packages/core/src/mcp/prompts/analisar_rivais.md packages/core/src/mcp/markdown.generated.ts packages/core/test/mcp/prompts.test.ts
```

---

### Task 7: Web — curva no detalhe do post

Antes de escrever: ler `apps/web/node_modules/next/dist/docs/` (o componente é client, sem rota nova).

**Files:**
- Modify: `apps/web/src/lib/queries/posts.ts`, `apps/web/src/components/library/PostDetail.tsx` (abaixo de cada `<SnapshotChart>`, linhas ~273 e ~285), `apps/web/src/lib/database.types.ts`, `apps/web/test/library/post-detail.test.tsx` (mock)
- Create: `apps/web/src/components/library/GrowthCurve.tsx`
- Test: `apps/web/test/library/growth-curve.test.tsx`

**Interfaces:**
- Consumes: `post_growth`, `post_growth_baseline` (Task 1).
- Produces (`lib/queries/posts.ts`):

```ts
export const GROWTH_DAYS = [1, 3, 7, 14, 28] as const   // espelho do core (o web não importa @repo/core além de mcp-prompts)
export type GrowthMissing = 'not_reached' | 'no_snapshot' | 'metric_null'
export type PostGrowthPoint = { day: number; value: number | null; missing: GrowthMissing | null;
  baseline_median: number | null; baseline_posts: number; ratio: number | null }
/** Junta as linhas de `post_growth` e `post_growth_baseline` por `day`, na ordem de GROWTH_DAYS; mesma regra de missing/ratio do core. */
export function toGrowthPoints(growth: Record<string, unknown>[], baseline: Record<string, unknown>[]): PostGrowthPoint[]
/** queryKey [...postsKey(companyId), 'growth', postId]; as duas rpc em paralelo. */
export function usePostGrowth(companyId: string, postId: string): UseQueryResult<PostGrowthPoint[]>
```

- `GrowthCurve({ points }: { points: PostGrowthPoint[] | undefined })`: `<section aria-label="Curva de crescimento">`, título "Curva de crescimento" e subtítulo "Comparada à mediana da conta na mesma idade"; tabela de 5 colunas (`1d`…`28d`), linha do valor (`formatCompact`) e da razão (`1,6x`; classe `text-success` com ≥ 1,5, `text-error` com < 0,5); nulo: `not_reached` → "ainda não", `no_snapshot` → "sem coleta", `metric_null` → "—". Acima, `LineChart` do recharts sem eixo Y: linha do post e a base tracejada (`strokeDasharray="4 4"`). `points` indefinido → `Skeleton`; todos `not_reached` → só a tabela.
- `database.types.ts`: **não regerar** (o banco local é compartilhado e traria funções de outros branches). Acrescentar à mão, em ordem alfabética dentro de `Functions`, as entradas de `followers_daily`, `post_growth`, `post_growth_baseline`, `post_growth_tolerance` e `post_value_at_day`, no formato das vizinhas (ex.: `followers_series`).

- [ ] **Step 1: Write the failing test** `growth-curve.test.tsx`:

```ts
it('toGrowthPoints junta curva e base e calcula missing e ratio', ...)
// growth [{day:1,reached:true,captured_at:'…',value:'1200'}, {day:7,reached:true,captured_at:null,value:null},
//  {day:14,reached:true,captured_at:'…',value:null}, {day:28,reached:false,captured_at:null,value:null}, {day:3,…'450'}]
// baseline [{day:1,baseline_median:'300',posts:5}, {day:3,baseline_median:'0',posts:5}, …]
// → day 1 ratio 4; day 3 ratio null (base 0); day 7 no_snapshot; day 14 metric_null; day 28 not_reached; ordem 1,3,7,14,28
it('GrowthCurve mostra valor, razão colorida e os nulos', ...)
// render com points → '1,2 mil', '4x' com classe text-success, 'sem coleta', '—', 'ainda não'
it('razão abaixo de 0,5 em vermelho', ...)
```

No `post-detail.test.tsx`, acrescentar `rpc: async () => ({ data: [], error: null })` ao cliente mockado e um caso: o detalhe mostra a região "Curva de crescimento".

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter web test test/library/growth-curve.test.tsx test/library/post-detail.test.tsx`
Expected: FAIL (módulo `GrowthCurve` não existe).

- [ ] **Step 3: Implement** `toGrowthPoints`, `usePostGrowth`, `GrowthCurve`, o encaixe no `PostDetail` (`usePostGrowth(companyId, id)`) e as entradas do `database.types.ts`.

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm --filter web test test/library && pnpm --filter web typecheck`
Expected: PASS e typecheck sem erro.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(web): curva de crescimento do post contra a conta" -- apps/web/src/lib/queries/posts.ts apps/web/src/components/library/GrowthCurve.tsx apps/web/src/components/library/PostDetail.tsx apps/web/src/lib/database.types.ts apps/web/test/library/growth-curve.test.tsx apps/web/test/library/post-detail.test.tsx
```

---

### Task 8: Web — líquido de seguidores por dia no dashboard

**Files:**
- Modify: `apps/web/src/lib/queries/dashboard.ts` (`FollowersPoint`, `useFollowersSeries`), `apps/web/src/components/dashboard/FollowersChart.tsx`, `apps/web/test/dashboard/dashboard.test.tsx` (linha 379: `followers_series` → `followers_daily`)
- Test: `apps/web/test/dashboard/followers-chart.test.tsx`

**Interfaces:**
- Consumes: `followers_daily` (Task 2).
- Produces:
  - `FollowersPoint = { day: string; followers: number; platform?: Platform; net: number | null; days_since_previous: number | null }`; `useFollowersSeries` chama `rpc('followers_daily', ...)` com os mesmos argumentos.
  - Em `FollowersChart.tsx`, exportados para teste: `netLabel(net: number, days: number | null): string` (`37, 1 → '+37 no dia'`; `52, 2 → '+52 em 2 dias'`; `-12, 1 → '−12 no dia'`, com o sinal de menos tipográfico) e `followerRows(points: FollowersPoint[]): { rows: Row[]; multi: boolean }` (a montagem que hoje está inline; na rede única, cada linha leva `net` e `netDays`).
  - Rede única: `AreaChart` vira `ComposedChart` com a `Area` de hoje e `Bar dataKey="net"` num `YAxis yAxisId="net" orientation="right" hide`, uma `Cell` por barra (`var(--color-success)` ≥ 0, `var(--color-error)` < 0). Com mais de uma rede ("Todas"), só as linhas, como hoje. Tooltip da rede única acrescenta `netLabel` quando `net` não é nulo.

- [ ] **Step 1: Write the failing test** `followers-chart.test.tsx`:

```ts
it('netLabel: no dia, em N dias e negativo', ...)
it('followerRows: rede única leva net e netDays; duas redes não', ...)
```

e, no `dashboard.test.tsx`, trocar o nome esperado na linha 379 por `followers_daily`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter web test test/dashboard`
Expected: FAIL (`netLabel` não exportado; `followers_daily` não chamado).

- [ ] **Step 3: Implement** as mudanças acima; descrição do painel: "Um ponto por coleta diária, barras com o líquido do dia".

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm --filter web test test/dashboard && pnpm --filter web typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(web): líquido de seguidores por dia no dashboard" -- apps/web/src/lib/queries/dashboard.ts apps/web/src/components/dashboard/FollowersChart.tsx apps/web/test/dashboard/dashboard.test.tsx apps/web/test/dashboard/followers-chart.test.tsx
```

---

### Task 9: CLAUDE.md e verificação final

**Files:**
- Modify: `CLAUDE.md` (seção MCP, depois de "Análise mais rica"; e "Pendente antes de produção")

- [ ] **Step 1: Add the C1 section** (o texto do spec sem a janela de 90 dias):

```md
- **Métricas de evolução (C1):** curva do post em 1/3/7/14/28 dias
  (`post_growth`, `post_growth_baseline`, `post_value_at_day`; snapshot mais
  recente dentro da tolerância do marco, senão nulo), em `get_post.growth`, no
  `list_posts` com `at_day` (e `sort: at_day`) e no detalhe do post. A janela do
  sync segue em 30 dias (decisão do Gabriel, 2026-10-23). Seguidores líquidos por
  dia em `followers_daily` (dashboard e `get_account_overview.followers_by_day`).
```

e em "Pendente antes de produção": `- Migrations 20261024000300_curva_post.sql e 20261024000301_seguidores_por_dia.sql (supabase db push) antes do merge em main: só somam.`

- [ ] **Step 2: Build and run everything**

```bash
pnpm turbo run build --filter=@repo/core... --filter=web...
pnpm typecheck
pnpm test
```

Expected: typecheck sem erro; `pnpm test` verde. Falha em pacote que este branch não tocou e que vem de objeto de outro agente no banco compartilhado (ex.: `drift.test.ts` com tabela nova de outro branch) → registrar no relatório, não "corrigir".

- [ ] **Step 3: Commit**

```bash
git commit -m "docs: métricas de evolução (C1) no CLAUDE.md" -- CLAUDE.md
```

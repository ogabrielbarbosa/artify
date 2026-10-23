# B — Configurar uma vez — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Onboarding de 8 passos (Redes e Assistente), guia de voz automático a partir dos posts próprios, cota da semana no MCP e no quadro, e o `descobrir_rivais` com a regra 5/3/2.

**Architecture:** Uma migration aditiva (colunas do guia em `business_profile`, `job_kind_check` com a lista única, função `week_quota`). O worker `voice_guide` em `packages/jobs` gera o guia com Gemini e grava só se a pessoa nunca editou; o `core` expõe leitura/edição/regeneração e a cota pelos dois transportes. O web lê pelo PostgREST e age pela api.

**Tech Stack:** Postgres/Supabase (migrations SQL), Drizzle, zod, pg-boss, Hono, MCP SDK, Next.js 16 + TanStack Query, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-23-b-configurar-uma-vez-design.md`, com as seções "Alinhamento final dos contratos" e "Decisões do Gabriel sobre os specs" de `docs/superpowers/specs/2026-10-23-releitura-noe-roadmap-design.md` valendo por cima dele.

## Global Constraints

- Trabalhar só em `/Users/gabrielbarbosa/projects/gabriel/autoria-worktrees/b-configurar`, branch `ogabrielbarbosa/b-configurar`. `source ~/.nvm/nvm.sh && nvm use` antes de qualquer `pnpm`.
- Commit por task, sempre com pathspec: `git commit -m "<msg>" -- <paths>`; mensagem termina com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nunca push, merge, deploy nem `supabase db reset`.
- Banco de teste compartilhado com outros 3 agentes: aplicar a migration com `docker exec -i supabase_db_creatorhub psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261024000200_configurar_uma_vez.sql`; corrigir migration já aplicada = migration nova em cima (`20261024000201_…`). Testes não dependem de tabela vazia nem apagam dados globais.
- Migration só soma; nome `supabase/migrations/20261024000200_configurar_uma_vez.sql` (faixa de B `202610240002xx`).
- `job_kind_check` exatamente: `'ingest_account', 'sync_account', 'analyze_url', 'sync_reddit', 'reanalyze_post', 'sync_profile', 'research_day', 'voice_guide', 'publish_card', 'collect_comments', 'render_carousel'` (roadmap, item 7). O `jobKinds` do Drizzle usa a mesma lista.
- Volta do OAuth: parâmetro `returnTo` (não `voltar`): `/conectar/redes?returnTo=%2Fonboarding%3Fpasso%3D7`.
- Gemini, Apify, Meta e LinkedIn nunca chamados em teste (fakes/fixtures).
- Arquivos compartilhados (`mcp/index.ts` `TOOLS`, `prompts.ts`, `jobs/src/{queues,boss,config}.ts`, `db/src/schema/domain.ts`, `CLAUDE.md`): só acrescentar no próprio bloco, com comentário `// B — configurar uma vez`, nunca reordenar.
- `apps/web/src/lib/database.types.ts`: **editar à mão** só com os objetos de B (o `gen:types` contra a stack compartilhada traria tabelas de A/C1/D). O coordenador regenera no merge.
- Next.js 16: ler `apps/web/node_modules/next/dist/docs/01-app/` (páginas client, `useSearchParams`/`Suspense`, `Link`) antes de escrever código do web.
- Constantes (copiar): `VOICE_GUIDE_MIN_POSTS = 5`, `VOICE_GUIDE_POSTS_PER_PLATFORM = 30`, `VOICE_GUIDE_NEW_POSTS = 10`, `VOICE_GUIDE_MAX_AGE_DAYS = 30`, `VOICE_GUIDE_DEBOUNCE_S = 900`, `VOICE_GUIDE_MAX_CHARS = 4000`.
- Textos de UI e do MCP em português do Brasil, copiados do spec onde ele fixa a frase.
- Antes de reportar pronto: `pnpm test` e `pnpm typecheck` do repo inteiro.

## Review Focus

1. **Guia só com espaços** (`voice_guide: '   '` no patch): o `normalizePatch` apara para `null` → limpa e volta ao automático, não grava "manual" vazio. Teste na Task 2.
2. **Citação com aspas tipográficas ou espaços a mais** (“olha só isso”, quebra de linha no meio): a normalização tira aspas retas e curvas e colapsa espaços, então o trecho real é aceito. Teste na Task 3.
3. **Gemini devolve seção de uma rede não elegível** (ex.: LinkedIn com 2 posts): a seção é descartada, e se nenhuma sobra não grava nada. Teste na Task 4.
4. **`voice_guide` automático (sem `jobId`) esgota as tentativas:** o `job_failed` não pode quebrar ao chamar `failJob` sem id. Teste na Task 4.
5. **View de D com duas linhas da mesma rede** (uma `revoked`, outra `active`): o passo 7 e o checklist mostram "Conectado". Teste na Task 9.

---

### Task 1: Migration, Drizzle e testes do banco

**Files:**
- Create: `supabase/migrations/20261024000200_configurar_uma_vez.sql`
- Modify: `packages/db/src/schema/domain.ts` (`jobKinds` na linha 41; bloco `businessProfile` ~linha 463)
- Test: `packages/db/test/voice-guide.test.ts`, `packages/db/test/week-quota.test.ts`

**Interfaces:**
- Produces: colunas `business_profile.voice_guide text`, `voice_guide_source text`, `voice_guide_updated_at timestamptz`, `voice_guide_post_count int not null default 0`; Drizzle `voiceGuide`, `voiceGuideSource`, `voiceGuideUpdatedAt`, `voiceGuidePostCount`; função `public.week_quota(p_company uuid) returns table (week_start date, week_end date, target int, planned int, published int)`.

- [ ] **Step 1: Write the failing tests**

`voice-guide.test.ts` (mesmo esqueleto de `test/business-profile.test.ts`: `createTestUser` A e B, `withUser`, `asAuthenticated`, `pgErrorOf`):
- `app_user edita voice_guide/source/updated_at da própria company` → valores gravados.
- `app_user não escreve voice_guide de outra company` → `/row-level security/` (ou 0 linhas no update).
- `authenticated não escreve` → `/permission denied/`.
- `app_user não grava voice_guide_post_count`: update → `/permission denied/`; insert com `voiceGuidePostCount: 7` → linha lida pelo `adminSql` tem `voice_guide_post_count = 0`.
- `check de 4000`: `'x'.repeat(4001)` → `/business_profile_voice_guide_check/`; `voice_guide_source = 'outro'` → `/business_profile_voice_guide_source_check/`.
- `job aceita kind voice_guide` (insert pelo `adminSql`).

`week-quota.test.ts` (`adminSql` cria cards; `asAuthenticated`/`withUser` chamam `select * from public.week_quota($1)`; limites calculados no teste a partir de `date_trunc('week', now() at time zone 'America/Sao_Paulo')` lido do próprio banco):
- `week_start` é segunda, `week_end` = `week_start + 6`.
- `planned_for` no domingo 23:30 SP da semana conta em `planned`; na segunda seguinte 00:10 SP não; na segunda 00:10 SP desta semana conta; no domingo anterior 23:30 SP não.
- card `published` conta em `published` e não em `planned`; publicado com `published_post_id` cujo `posted_at` é desta semana conta mesmo com `planned_for` da semana passada; sem post e sem `planned_for` não conta.
- `weekly_videos` `'1'→1`, `'2-3'→2`, `'4-6'→4`, `'daily'→7`; sem linha de perfil → `target` nulo.
- usuário B chamando com a company de A → `planned 0`, `published 0`, `target` nulo.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @repo/db test test/voice-guide.test.ts test/week-quota.test.ts`
Expected: FAIL (coluna `voice_guide` e função `week_quota` não existem).

- [ ] **Step 3: Write the migration**

Conteúdo, nesta ordem:
- `alter table public.business_profile add column` das 4 colunas + `constraint business_profile_voice_guide_check check (char_length(voice_guide) <= 4000)` e `business_profile_voice_guide_source_check check (voice_guide_source in ('auto', 'manual'))`.
- `grant update (voice_guide, voice_guide_source, voice_guide_updated_at) on public.business_profile to app_user;`
- Bloqueio do `voice_guide_post_count` no insert do `app_user`: o grant de insert da tabela é inteiro e o Drizzle lista todas as colunas no insert, então **não** revogar por coluna; criar `public.business_profile_guard_post_count()` (`plpgsql`, `set search_path = ''`) + trigger `before insert` que faz `if current_user = 'app_user' then new.voice_guide_post_count := 0; end if;`.
- `alter table public.job drop constraint job_kind_check; add constraint job_kind_check check (kind in (<lista única das Global Constraints>));`
- `create function public.week_quota(p_company uuid) returns table (...) language sql stable security invoker set search_path = ''` com a regra do spec (semana `date_trunc('week', now() at time zone 'America/Sao_Paulo')`, limites de volta com `at time zone 'America/Sao_Paulo'`, `planned` = `status <> 'published'` com `planned_for` na semana, `published` = `status = 'published'` e `coalesce(post.posted_at, card.planned_for)` na semana via `left join public.post on post.id = card.published_post_id`, `target` pelo `case` do `weekly_videos`). Sempre devolve uma linha (subselects escalares).
- `revoke all on function public.week_quota(uuid) from public, anon; grant execute on function public.week_quota(uuid) to authenticated, app_user;`

- [ ] **Step 4: Apply and update Drizzle**

Run: `docker exec -i supabase_db_creatorhub psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261024000200_configurar_uma_vez.sql`
Expected: `ALTER TABLE` / `CREATE FUNCTION` sem `ERROR`.

Drizzle: `jobKinds` com a lista única; no `businessProfile`, `voiceGuide: text('voice_guide')`, `voiceGuideSource: text('voice_guide_source')`, `voiceGuideUpdatedAt: timestamp('voice_guide_updated_at', { withTimezone: true })`, `voiceGuidePostCount: integer('voice_guide_post_count').notNull().default(0)` e os dois `check(...)`.

- [ ] **Step 5: Run tests to verify they pass**

Run: `pnpm --filter @repo/db test test/voice-guide.test.ts test/week-quota.test.ts test/business-profile.test.ts`
Expected: PASS. (`test/drift.test.ts` pode falhar por tabelas de outros agentes no banco compartilhado; conferir que a falha não cita `business_profile` e anotar para o relatório.)

- [ ] **Step 6: Build and commit**

Run: `pnpm turbo run build --filter=@repo/db`
```bash
git commit -m "feat(db): guia de voz no business_profile, voice_guide no job e week_quota" -- supabase/migrations/20261024000200_configurar_uma_vez.sql packages/db/src/schema/domain.ts packages/db/test/voice-guide.test.ts packages/db/test/week-quota.test.ts
```

---

### Task 2: Core — perfil de negócio com o guia e `regenerateVoiceGuide`

**Files:**
- Modify: `packages/core/src/business-profile.ts`, `packages/core/src/actions/business-profile.ts`, `packages/core/src/actions/deps.ts`, `packages/core/src/index.ts` (export)
- Modify (tipagem do `Record<keyof JobsPort>`): `packages/core/test/mcp/actions.test.ts` (`KIND.enqueueVoiceGuide = 'voice_guide'`)
- Test: `packages/core/test/business-profile.test.ts`, `packages/core/test/business-profile-actions.test.ts`

**Interfaces:**
- Consumes: colunas da Task 1.
- Produces:
  - `BUSINESS_LIMITS.voice_guide = 4000`; `VOICE_GUIDE_SOURCES = ['auto', 'manual'] as const`; `type VoiceGuideSource`.
  - `BusinessProfilePatch.voice_guide: text(4000)` (sem `voice_guide_source` no patch: a fonte nunca vem do cliente).
  - `BusinessProfile` + `voice_guide: string | null`, `voice_guide_source: VoiceGuideSource | null`, `voice_guide_updated_at: string | null` (nulos no `EMPTY_BUSINESS_PROFILE`).
  - `JobsPort.enqueueVoiceGuide(a: { companyId: string } & JobOrigin): Promise<{ jobId: string }>`.
  - `regenerateVoiceGuide(deps: ActionDeps, ctx: RequestContext): Promise<{ jobId: string }>` em `actions/business-profile.ts`.

- [ ] **Step 1: Write the failing tests**

`business-profile.test.ts` (puro):
- `businessProfileToText` com `voice_guide: '## Instagram\n…'` termina com `## Guia de voz\n## Instagram\n…` (texto inteiro, seção final); sem guia, não tem `Guia de voz`.
- `hasAnyBusinessField({ ...EMPTY, voice_guide: 'x', voice_guide_source: 'auto', voice_guide_updated_at: '…' })` → `false`.
- `BusinessProfilePatch.safeParse({ voice_guide: 'x'.repeat(4001) }).success` → `false`; `{ voice_guide_source: 'manual' }` → `false` (strict).

`business-profile-actions.test.ts` (banco):
- patch `{ voice_guide: 'Fala direto.' }` → retorno com `voice_guide_source: 'manual'` e `voice_guide_updated_at` não nulo; `updated_by` = usuário.
- patch `{ voice_guide: null }` depois → `voice_guide: null`, `voice_guide_source: null`.
- patch `{ voice_guide: '   ' }` → igual ao `null` (Review Focus 1).
- patch com 4 001 caracteres → `ActionError` `invalid_body`.
- `regenerateVoiceGuide` com guia `manual` → linha fica `voice_guide_source = 'auto'` e o `JobsPort` fake recebe `{ companyId, origin: 'web', originDetail, createdBy }`, devolvendo o `jobId` do fake; sem linha de perfil → cria a linha com `auto`.
- `getBusinessProfile` devolve os 3 campos novos.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @repo/core test test/business-profile.test.ts test/business-profile-actions.test.ts`
Expected: FAIL (campos e ação não existem).

- [ ] **Step 3: Implement**

- `readBusinessProfile`: copia os 3 campos (`voice_guide_updated_at` como ISO ou `null`).
- `updateBusinessProfile`: com `'voice_guide' in clean`, soma aos `values` `voiceGuide`, `voiceGuideSource: clean.voice_guide === null ? null : 'manual'`, `voiceGuideUpdatedAt: sql\`now()\``. O resto do upsert segue igual.
- `regenerateVoiceGuide`: `withUser` → `insert … values ({ companyId, voiceGuideSource: 'auto' }) on conflict (company_id) do update set voice_guide_source = 'auto'` (sem mexer em `updated_at`/`updated_by`), depois `deps.jobs.enqueueVoiceGuide({ companyId: ctx.companyId, ...originOf(ctx) })`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @repo/core test test/business-profile.test.ts test/business-profile-actions.test.ts && pnpm --filter @repo/core typecheck`
Expected: PASS; typecheck pode acusar só `packages/jobs`/apps (o `createJobsPort` ainda sem `enqueueVoiceGuide`), resolvido na Task 4.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(core): guia de voz no perfil de negócio e regenerateVoiceGuide" -- packages/core/src/business-profile.ts packages/core/src/actions/business-profile.ts packages/core/src/actions/deps.ts packages/core/src/index.ts packages/core/test/business-profile.test.ts packages/core/test/business-profile-actions.test.ts packages/core/test/mcp/actions.test.ts
```

---

### Task 3: Jobs — contrato do Gemini, render, conferência dos trechos e `voiceGuideDue`

**Files:**
- Create: `packages/jobs/src/voice/schema.ts`, `packages/jobs/src/voice/render.ts`, `packages/jobs/src/voice/due.ts`, `packages/jobs/src/voice/prompts/voice-guide.md`
- Modify: `packages/jobs/src/config.ts` (bloco novo com as 6 constantes), `packages/jobs/package.json` (o `build` copia também `voice`: `['analysis','research','voice']`)
- Test: `packages/jobs/test/voice-render.test.ts`, `packages/jobs/test/voice-due.test.ts`

**Interfaces:**
- Produces:
  - `VoiceGuidePlatform`, `VoiceGuideOutput` (zod, exatamente como no spec) e `type VoiceGuideOutput`.
  - `normalizeForMatch(s: string): string` — minúsculas, sem aspas retas/curvas (`"“”'‘’«»`), espaços colapsados, `trim`.
  - `type VoicePost = { id: string; platform: 'instagram' | 'linkedin'; format: string; postedAt: Date | null; caption: string | null; transcript: string | null }`
  - `verifyVoiceGuide(out: VoiceGuideOutput, posts: VoicePost[], eligible: Platform[]): VoiceGuideOutput | null` — descarta seções de rede fora de `eligible`; `examples` só se `normalizeForMatch(quote)` for substring de `normalizeForMatch(caption)` ou de `transcript` **do `post_id` citado e da mesma rede**; `expressions` só se aparecem em ≥2 posts da rede; `null` se não sobra seção.
  - `renderVoiceGuide(out: VoiceGuideOutput, today: Date, posts: VoicePost[]): string` — formato do spec (cabeçalho `_Gerado dos seus posts em DD/MM/AAAA. Edite à vontade: depois de editado, o autor.ai não muda mais._`, resumo, `## Instagram`/`## LinkedIn`, exemplo com `(reel de 01/10)` vindo do formato e da data do post, datas em São Paulo); corta até `VOICE_GUIDE_MAX_CHARS`: tira exemplos do fim, depois itens de lista do fim, nunca o `## <rede>`.
  - `countTextPosts(sql: Sql, companyId: string): Promise<number>` e `voiceGuideDue(sql: Sql, companyId: string, now: Date): Promise<boolean>` em `due.ts` ("post com texto" do spec: conta `own`, `analysis_status = 'done'`, legenda ≥40 caracteres ou transcrição não vazia na análise mais recente).

- [ ] **Step 1: Write the failing tests**

`voice-render.test.ts` (puro, sem banco):
- `normalizeForMatch('“Olha  SÓ\nisso”')` → `'olha só isso'`.
- citação inventada some; citação real com aspas curvas e quebra de linha fica (Review Focus 2); citação real mas com `post_id` de outro post some.
- expressão presente em 1 post some; em 2 posts fica.
- seção `linkedin` com `eligible = ['instagram']` some; com `eligible = []` → `null` (Review Focus 3).
- `renderVoiceGuide` com saída grande (2 redes, todos os arrays no máximo, strings no máximo) → `length <= 4000`, ainda contém `## Instagram` e `## LinkedIn`, e os exemplos saíram antes dos itens.
- render pequeno bate com o formato (cabeçalho com `23/10/2026` para `today = 2026-10-23T12:00Z`, `**Expressões:** "bora", "olha só isso"`, `> "…" (reel de 01/10)`).

`voice-due.test.ts` (banco, `newCompany` + `insertAccount` + posts/análises pelo `db()`; cada teste na própria company):
- 4 posts com texto → `false`; 5 → `true` (sem guia).
- guia com `voice_guide_post_count = 5` e 14 posts → `false`; 15 → `true`.
- guia com 6 posts, `post_count = 5`, `voice_guide_updated_at` = `now − 31 dias` → `true`; `now − 29 dias` → `false`; 31 dias e `post_count = 6` → `false`.
- `voice_guide_source = 'manual'` com 50 posts → `false`.
- post de `rival`, post `pending` e post com legenda de 39 caracteres sem transcrição não contam.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @repo/jobs test test/voice-render.test.ts test/voice-due.test.ts`
Expected: FAIL (módulos não existem).

- [ ] **Step 3: Implement the four files and the constants**

Prompt `voice-guide.md`: descrever **como ela fala**, não o que fala; copiar trechos literalmente com o `post_id`; nada de elogio ou adjetivo vago ("autêntico", "envolvente"); português do Brasil; LinkedIn sem transcrição é texto escrito; respeitar tom e sempre/nunca fazer do contexto.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @repo/jobs test test/voice-render.test.ts test/voice-due.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(jobs): guia de voz — schema do Gemini, conferência dos trechos, render e gatilho" -- packages/jobs/src/voice packages/jobs/src/config.ts packages/jobs/package.json packages/jobs/test/voice-render.test.ts packages/jobs/test/voice-due.test.ts
```

---

### Task 4: Jobs — handler `voiceGuide`, fila, gatilho no `analyzePost` e `enqueueVoiceGuide`

**Files:**
- Create: `packages/jobs/src/handlers/voice-guide.ts`, `packages/jobs/test/fixtures/voice-guide.json`
- Modify: `packages/jobs/src/queues.ts` (`voice_guide`), `packages/jobs/src/deps.ts` (`Enqueue` opts ganha `startAfterSeconds?: number`), `packages/jobs/src/boss.ts`, `packages/jobs/src/enqueue.ts`, `packages/jobs/src/handlers/analyze-post.ts`, `packages/jobs/src/index.ts`
- Test: `packages/jobs/test/voice-guide.test.ts`, `packages/jobs/test/boss.test.ts`, `packages/jobs/test/analyze.test.ts`, `packages/jobs/test/enqueue.test.ts`

**Interfaces:**
- Consumes: Task 3 (`VoiceGuideOutput`, `verifyVoiceGuide`, `renderVoiceGuide`, `voiceGuideDue`, `countTextPosts`, constantes); `markJobRunning`, `finishJob`, `failJob` de `store/jobs.ts`.
- Produces:
  - `type VoiceGuideJobData = { companyId: string; jobId?: string; force?: boolean }`
  - `voiceGuide(deps: JobDeps, data: VoiceGuideJobData): Promise<'rescheduled' | 'skipped' | 'written' | 'not_enough_posts'>`
  - `enqueueVoiceGuide(deps: EnqueueDeps, a: { companyId: string } & JobOrigin): Promise<{ jobId: string }>` e `createJobsPort(...).enqueueVoiceGuide`.
  - `bossEnqueue` para `voice_guide`: sem `force` → `singletonKey = companyId`, `startAfter = opts.startAfterSeconds ?? VOICE_GUIDE_DEBOUNCE_S`; com `force` → `singletonKey = manual:${companyId}`, `startAfter = opts.startAfterSeconds` (sem espera por padrão).

- [ ] **Step 1: Write the failing tests**

Fixture `voice-guide.json`: saída válida de `VoiceGuideOutput` para Instagram, com 1 citação inventada, 1 citação real e 1 expressão de um post só. Helper do teste cria 6 posts `own` analisados com legendas que contêm a citação real e a expressão repetida.

`voice-guide.test.ts`:
- fonte nula → grava `voice_guide` (contém `## Instagram`), `voice_guide_source = 'auto'`, `voice_guide_post_count = 6`; não mexe em `updated_at`/`updated_by` de linha já existente.
- citação inventada e expressão de um post só não aparecem no texto gravado.
- fonte `manual` → `'skipped'`, `structured` não é chamado.
- troca para `manual` no meio (o `fakeAI.structured` faz `update business_profile set voice_guide_source = 'manual', voice_guide = 'meu'` antes de responder) → texto fica `'meu'`.
- 4 posts → `'skipped'`; com `force` + `jobId` → job `failed`, `error = 'not_enough_posts'`.
- só LinkedIn (6 posts de texto) → só `## LinkedIn`.
- `structured` devolvendo seção `linkedin` sem posts do LinkedIn → seção não gravada (Review Focus 3).
- `ingest_account` `running` de conta `own` → `'rescheduled'`, `deps.enqueued` tem `{ queue: 'voice_guide', data: <mesmo payload> }`, nada gravado; de conta `rival` não reagenda.
- com `jobId` e sucesso → job `succeeded`.
- `ai.structured` lança → `voiceGuide` rejeita (retry do pg-boss).

`analyze.test.ts`: `analyzePost` de conta `own` → `enqueued` contém `{ queue: 'voice_guide', data: { companyId } }`; de `rival` → não contém.

`boss.test.ts`:
- `bossEnqueue` de `voice_guide` duas vezes sem `force` para a mesma company → 1 job em `pgboss.job` com `singleton_key = companyId` e `start_after` ≥ `now + 890 s`.
- com `force` → `singleton_key = manual:<companyId>`, `start_after` ≈ agora.
- `createQueues` cria `voice_guide` com política `stately` e `deadLetter: 'job_failed'`.
- `voice_guide` sem `jobId` que esgota as tentativas → o worker de `job_failed` não lança (Review Focus 4).

`enqueue.test.ts`: `enqueueVoiceGuide` grava `job` `kind 'voice_guide'`, `queued`, origem, e envia `{ companyId, jobId, force: true }`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @repo/jobs test test/voice-guide.test.ts test/boss.test.ts test/analyze.test.ts test/enqueue.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- Handler segue os passos 1–8 do spec. Leitura dos posts: por rede, últimos 30 por `posted_at desc` de `post_with_score` (para `outlier_tier`), legenda cortada em 1 200 e transcrição em 2 000, hook falado/texto da análise mais recente. Contexto do perfil (tom, sempre/nunca fazer) formatado no `jobs`, sem importar o `core`. Upsert condicional numa instrução com `where business_profile.voice_guide_source is distinct from 'manual'`.
- `boss.ts`: `['voice_guide', { ...retries, policy: 'stately', deadLetter: 'job_failed' }]` no `QUEUE_CONFIG`; `boss.work<VoiceGuideJobData>('voice_guide', each((j) => voiceGuide(deps, j.data).then(() => {})))`; no `job_failed`, `if (jobId) await failJob(...)`.
- `analyzePost`: depois do `incrementProgress`, um select de `account.kind` do post; `own` → `deps.enqueue('voice_guide', { companyId: data.companyId })`.
- Reagendar = `deps.enqueue('voice_guide', data, { startAfterSeconds: VOICE_GUIDE_DEBOUNCE_S })`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @repo/jobs test && pnpm turbo run build --filter=@repo/jobs... && pnpm typecheck`
Expected: PASS (o `createJobsPort` agora satisfaz o `JobsPort` nos apps).

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(jobs): worker voice_guide com debounce, gatilho na análise própria e enqueueVoiceGuide" -- packages/jobs/src packages/jobs/test
```

---

### Task 5: Core MCP — tools do guia e `week_quota` no `get_workspace`

**Files:**
- Modify: `packages/core/src/mcp/tools/business-profile.ts`, `packages/core/src/mcp/tools/workspace.ts`, `packages/core/src/mcp/index.ts` (bloco de B no fim de `TOOLS`)
- Test: `packages/core/test/mcp/business-profile.test.ts`, `packages/core/test/mcp/workspace.test.ts`

**Interfaces:**
- Consumes: Task 2 (`regenerateVoiceGuide`, campos novos), Task 1 (`week_quota`).
- Produces: tool `regenerate_voice_guide` (`regenerateVoiceGuideTool`, input `{}`, output `{ job_id: string }`, `annotations: { idempotentHint: true }`); `WorkspaceOutput.business_profile.voice_guide: z.enum(['auto','manual']).nullable()`; `WorkspaceOutput.week_quota` (schema do spec, com `remaining = target === null ? null : max(target − planned − published, 0)`).

- [ ] **Step 1: Write the failing tests**

`mcp/business-profile.test.ts`:
- `get_business_profile` com guia gravado → `structuredContent.voice_guide`, `voice_guide_source`, `voice_guide_updated_at`; texto contém `## Guia de voz`.
- `update_business_profile` `{ voice_guide: 'x' }` → `voice_guide_source: 'manual'`.
- `regenerate_voice_guide` com JobsPort fake → `{ job_id }`, texto termina com a linha de acompanhar com `get_job`; o fake recebeu a company do usuário.
- descrições: `get_business_profile` contém `voice_guide`; `update_business_profile` contém `não muda mais`; `regenerate_voice_guide` começa com `Use quando a pessoa pede para refazer o guia de voz` e contém `confirme antes`.

`mcp/workspace.test.ts`:
- `week_quota` com `weekly_videos '2-3'`, 1 card agendado nesta semana e 1 publicado → `{ target: 2, planned: 1, published: 1, remaining: 0 }`, `week_start` segunda `YYYY-MM-DD`.
- sem perfil → `target: null, remaining: null`; resumo contém `meta não informada (weekly_videos)`.
- resumo contém `Semana DD/MM–DD/MM: meta 2, 1 publicado, 1 agendado, falta 0.`
- resumo do guia: sem guia `Guia de voz: ainda não gerado (precisa de 5 posts próprios analisados)`; `auto` → `Guia de voz: automático`; `manual` → `Guia de voz: editado pela pessoa`; `business_profile.voice_guide` igual à fonte.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @repo/core test test/mcp/business-profile.test.ts test/mcp/workspace.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`BusinessProfileOutput` ganha os 3 campos (descrição do `voice_guide`: "Use o `voice_guide` para escrever como a pessoa fala."). Descrições novas copiadas do spec (seção Transportes → MCP). `getWorkspace` lê `select * from public.week_quota(${cid}::uuid)` na mesma `withUser`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @repo/core test test/mcp`
Expected: PASS (incluindo `actions.test.ts` com o `KIND` da Task 2).

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(core): regenerate_voice_guide, guia no get_business_profile e week_quota no get_workspace" -- packages/core/src/mcp packages/core/test/mcp/business-profile.test.ts packages/core/test/mcp/workspace.test.ts
```

---

### Task 6: Core MCP — `list_accounts` com outliers, `descobrir_rivais` 5/3/2 e playbooks

**Files:**
- Modify: `packages/core/src/mcp/tools/accounts.ts` (`listAccountsTool`), `packages/core/src/mcp/prompts.ts` (bloco `descobrir_rivais`), `packages/core/src/mcp/prompts/{descobrir_rivais,escrever_roteiro_reel,escrever_carrossel,escrever_post_linkedin,planejar_semana}.md`
- Test: `packages/core/test/mcp/accounts.test.ts`, `packages/core/test/mcp/prompts.test.ts`

**Interfaces:**
- Produces: `splitRivals(q: number): { micro: number; macro: number; outlier: number }` exportada de `prompts.ts`; `list_accounts` ganha `outliers_3x: number` e `scored_posts: number` por conta.

- [ ] **Step 1: Write the failing tests**

`prompts.test.ts`:
- `splitRivals`: `1 → 1/0/0`, `3 → 2/1/0`, `5 → 3/1/1`, `10 → 5/3/2`, `20 → 10/6/4`.
- `descobrir_rivais` sem args renderiza `10 perfis`, `5 **micro**`, `3 **macro**`, `2 **outliers**`; com `plataforma: 'instagram'` contém `25 mil`; `linkedin` → `10 mil`; sem plataforma → `25 mil no Instagram, 10 mil no LinkedIn`; `quantidade: '8'` segue `/\b8 perfis\b/`.
- a lista de tools citadas de `descobrir_rivais` (linha 24) ganha `remove_account`.
- `escrever_roteiro_reel` contém `voice_guide` e `top_outliers`; `escrever_carrossel` e `escrever_post_linkedin` contêm `voice_guide`; `planejar_semana` contém `week_quota` e `remaining`.

`accounts.test.ts`: conta com 8 posts (6 com score possível: baseline de 5 anteriores) dos quais 2 com `views` ≥ 3× a mediana → `outliers_3x: 2`, `scored_posts` = posts com `outlier_score` não nulo entre os 30 mais recentes; texto da linha contém `· 2 de N posts ≥3x`; conta sem posts → `0` e `0`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @repo/core test test/mcp/prompts.test.ts test/mcp/accounts.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`splitRivals`: piso de 50/30/20% (`Math.floor`), sobra distribuída micro → macro → outlier, uma por vez. Vars novas `micro`, `macro`, `outlier`, `min_seguidores` (por `porRede`); `quantidade` padrão 10, descrição "de 1 a 20 (padrão 10)". `.md`: textos dos passos copiados do spec (seção Playbooks). `list_accounts`: subselect lateral sobre os 30 mais recentes de `post_with_score` com `outlier_score is not null` → `count(*) filter (where outlier_score >= 3)` e `count(*)`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @repo/core test && pnpm turbo run build --filter=@repo/core`
Expected: PASS (o `test` regera o `markdown.generated.ts`).

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(core): descobrir_rivais 5/3/2, outliers no list_accounts e playbooks com guia e cota" -- packages/core/src/mcp packages/core/test/mcp/prompts.test.ts packages/core/test/mcp/accounts.test.ts
```

---

### Task 7: Transportes — api e MCP

**Files:**
- Modify: `apps/api/src/routes/workspace.ts`
- Test: `apps/api/test/workspace.test.ts`, `apps/mcp/test/protocol.test.ts`, `apps/mcp/test/isolation.test.ts`

**Interfaces:**
- Consumes: `regenerateVoiceGuide`, `regenerate_voice_guide`.
- Produces: `POST /v1/business-profile/voice-guide` → `202 { job_id }`.

- [ ] **Step 1: Write the failing tests**

`apps/api/test/workspace.test.ts`:
- `PATCH /v1/business-profile { voice_guide: 'x' }` → 200 com `voice_guide_source: 'manual'`; 4 001 caracteres → 400 `invalid_body`.
- `POST /v1/business-profile/voice-guide` → 202 `{ job_id }`, linha `job` `voice_guide` da company com `origin 'web'`.

`apps/mcp/test/protocol.test.ts`: `regenerate_voice_guide` em `WRITE_TOOLS`; `tools` 33 → 34 e admin 34 → 35 (título do teste também).

`apps/mcp/test/isolation.test.ts`: `regenerate_voice_guide` com o token de A cria job só na company de A e não muda a `voice_guide_source` de B.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @repo/api test test/workspace.test.ts && pnpm --filter @repo/mcp test test/protocol.test.ts test/isolation.test.ts`
Expected: FAIL (rota inexistente, contagem 33).

- [ ] **Step 3: Implement**

`.post('/business-profile/voice-guide', async (c) => c.json({ job_id: (await regenerateVoiceGuide(deps, c.get('ctx'))).jobId }, 202))`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm turbo run build --filter=@repo/api... --filter=@repo/mcp... && pnpm --filter @repo/api test && pnpm --filter @repo/mcp test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(api,mcp): POST /v1/business-profile/voice-guide e regenerate_voice_guide no MCP" -- apps/api/src/routes/workspace.ts apps/api/test/workspace.test.ts apps/mcp/test/protocol.test.ts apps/mcp/test/isolation.test.ts
```

---

### Task 8: Web — bloco "Guia de voz" em Meu negócio

**Files:**
- Modify: `apps/web/src/lib/database.types.ts` (à mão: 4 colunas em `business_profile` Row/Insert/Update; `week_quota` em `Functions`), `apps/web/src/lib/labels.ts` (`JobKind` + `voice_guide: 'Guia de voz'`; `jobErrorLabel` para `not_enough_posts`: "Ainda não há posts seus com texto suficiente."), `apps/web/src/lib/queries/business-profile.ts`, `apps/web/src/components/business/BusinessSections.tsx` (`VoiceGuideSection`), `apps/web/src/components/settings/BusinessForm.tsx` (renderiza abaixo de "Sua voz"), `apps/web/src/components/onboarding/StepBusiness.tsx` (linha de ajuda no passo 5)
- Test: `apps/web/test/settings/voice-guide.test.tsx`

**Interfaces:**
- Produces (em `lib/queries/business-profile.ts`): `COLUMNS` com `voice_guide, voice_guide_source, voice_guide_updated_at`; `useRegenerateVoiceGuide(): UseMutationResult<{ job_id: string }, ApiError, void>` (`POST /v1/business-profile/voice-guide`, invalida o perfil e `activeJobsKey`); `useLatestVoiceGuideJob(companyId: string): UseQueryResult<{ id: string; status: string; error: string | null } | null>` (último `job` `kind = 'voice_guide'` da company).
- `VoiceGuideSection(): JSX.Element` — estados e textos da tabela do spec, precedência: Gerando (job `voice_guide` em `useActiveJobs`) > Falhou (último job `failed` com erro `not_enough_posts` e sem guia) > Editado > Automático > Sem guia.

- [ ] **Step 1: Write the failing tests**

`voice-guide.test.tsx` (mocks de Supabase e `apiFetch` como em `test/settings/business.test.tsx`), um `it` por estado:
- sem guia → texto "Assim que 5 posts seus forem analisados…", só "Salvar".
- gerando → "Gerando a partir dos seus posts…", textarea `readonly`.
- automático (`updated_at` 2026-10-23) → "Gerado dos seus posts em 23/10", "Salvar" e "Gerar de novo" (POST sem confirmação).
- editado → "Editado por você: o autor.ai não muda mais"; "Gerar de novo" abre confirmação "Isso substitui o que você escreveu." e só então faz o POST.
- falhou → "Ainda não há posts seus com texto suficiente.".
- Salvar com textarea vazio → `PATCH { voice_guide: null }`; com texto → `PATCH { voice_guide: '<texto>' }`; contador `n/4000` e `maxLength={4000}`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter web test test/settings/voice-guide.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** (componentes `Textarea`, `Button`, `ConfirmDialog`, `Badge` de `@/components/ui`; ajuda do textarea: vazio volta ao automático).

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter web test && pnpm --filter web typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(web): guia de voz em Meu negócio" -- apps/web/src/lib apps/web/src/components/business/BusinessSections.tsx apps/web/src/components/settings/BusinessForm.tsx apps/web/src/components/onboarding/StepBusiness.tsx apps/web/test/settings/voice-guide.test.tsx
```

---

### Task 9: Web — onboarding de 8 passos (Redes e Assistente)

**Files:**
- Create: `apps/web/src/components/onboarding/StepConnections.tsx`, `apps/web/src/components/onboarding/StepAssistant.tsx`
- Modify: `apps/web/src/components/onboarding/OnboardingShell.tsx` (`ONBOARDING_STEPS`), `apps/web/src/app/onboarding/page.tsx` (`LAST_STEP = 8`, roteamento 7/8, passo 6 "Continuar"), `apps/web/src/components/onboarding/StepBusiness.tsx` (6 deixa de ser o último), `apps/web/src/lib/queries/connections.ts`, `apps/web/src/lib/queries/oauth.ts`
- Test: `apps/web/test/onboarding/steps-7-8.test.tsx`, `apps/web/test/onboarding/onboarding.test.tsx` (ajuste de "PASSO N DE 6" → 8 e do Concluir)

**Interfaces:**
- Produces:
  - `ONBOARDING_STEPS = ['Conta', 'Inspiração', 'Negócio', 'Público', 'Voz', 'Momento', 'Redes', 'Assistente']`.
  - `type ConnectionStatus = { state: 'unavailable' } | { state: 'ready'; instagram: string | null; linkedin: string | null }` e `usePlatformConnections(companyId: string): UseQueryResult<ConnectionStatus>` em `lib/queries/connections.ts` — lê `platform_connection_public` com cliente sem tipo (`getSupabaseBrowser() as unknown as SupabaseClient`, a view não está nos tipos de B), `.select('*').eq('company_id', companyId)`; `PGRST205`/`42P01`/status 404 → `unavailable`; outro erro lança; por rede, `'active'` se alguma linha é `active`, senão o status da primeira; `refetchOnWindowFocus: true`.
  - `type AssistantStatus = { state: 'waiting' } | { state: 'authorized' } | { state: 'connected'; firstCallAt: string }` e `useAssistantStatus(userId: string): UseQueryResult<AssistantStatus>` em `lib/queries/oauth.ts` — `listGrants` + `mcp_audit_log` `.eq('profile_id', userId).order('created_at', { ascending: true }).limit(1)`; `refetchInterval: (q) => q.state.data?.state === 'connected' ? false : 5000`.
  - `StepConnections({ companyId }: { companyId: string })`, `StepAssistant({ userId }: { userId: string })`.

- [ ] **Step 1: Write the failing tests**

`steps-7-8.test.tsx`:
- Redes, view ausente (erro `PGRST205`) → "Em breve: conexão oficial com Instagram e LinkedIn. Por enquanto seguimos pelo perfil que você informou no passo 1.", sem botão "Conectar".
- Redes, erro qualquer → `Alert` "Não deu para carregar o status" e "Tentar de novo" refaz a consulta.
- Redes, `[{ platform: 'instagram', status: 'active' }, { platform: 'linkedin', status: 'expired' }]` → "Conectado" e "Reconectar"; sem linha → "Não conectado"; link "Conectar" com `href="/conectar/redes?returnTo=%2Fonboarding%3Fpasso%3D7"`.
- Redes, Instagram com uma linha `revoked` e outra `active` → "Conectado" (Review Focus 5).
- Assistente: sem concessão → "Esperando a conexão. Siga o passo a passo acima."; concessão sem auditoria → "Autorizado. Agora peça ao assistente: 'chame get_workspace do autor.ai'."; auditoria às 17:32Z → "Conectado: primeira chamada recebida às 14:32."; mostra a URL do MCP (`McpUrl`) e as abas de cliente (`ClientTabs`).
- Página: `?passo=7` mostra "PASSO 7 DE 8", "Pular esta etapa" e "Continuar" levam a `?passo=8`; `?passo=8` → "Concluir" faz `push('/')`; `?passo=9` cai no 8; passo 6 mostra "Continuar" e leva a `?passo=7`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter web test test/onboarding`
Expected: FAIL.

- [ ] **Step 3: Implement** (textos de título/subtítulo copiados do spec; `StepAssistant` reusa `McpUrl`/`mcpUrl` e `ClientTabs`, sem `PromptList` nem `ConnectedApps`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter web test && pnpm --filter web typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(web): onboarding com Redes (status de D ou em breve) e Assistente" -- apps/web/src/components/onboarding apps/web/src/app/onboarding/page.tsx apps/web/src/lib/queries/connections.ts apps/web/src/lib/queries/oauth.ts apps/web/test/onboarding
```

---

### Task 10: Web — checklist da home e cota no quadro

**Files:**
- Create: `apps/web/src/components/home/SetupChecklist.tsx`, `apps/web/src/components/pipeline/WeekQuota.tsx`
- Delete: `apps/web/src/components/home/BusinessProfileBanner.tsx`
- Modify: `apps/web/src/app/(app)/page.tsx` (troca o banner), `apps/web/src/app/(app)/pipeline/page.tsx` (cabeçalho), `apps/web/src/lib/queries/pipeline.ts` (`useWeekQuota`)
- Test: `apps/web/test/home/setup-checklist.test.tsx`, `apps/web/test/pipeline/week-quota.test.tsx`

**Interfaces:**
- Consumes: `usePlatformConnections`, `useAssistantStatus` (Task 9), `useBusinessProfile`, `isBusinessProfileFilled`, `useWorkspace().actingAsAdmin`.
- Produces: `useWeekQuota(companyId: string): UseQueryResult<{ week_start: string; week_end: string; target: number | null; planned: number; published: number }>` via `supabase.rpc('week_quota', { p_company: companyId })` (primeira linha).

- [ ] **Step 1: Write the failing tests**

`setup-checklist.test.tsx`:
- três itens com links: perfil → `/configuracoes#meu-negocio`, assistente → `/onboarding?passo=8`, redes → `/onboarding?passo=7`; item feito aparece marcado.
- tudo feito → nada renderizado.
- view ausente → item de redes some; erro na view → item de redes some.
- "Fechar" grava `autor:setup-checklist:<companyId>` = `'1'` e some; `localStorage` que lança não quebra a renderização.
- `actingAsAdmin: true` → nada renderizado.

`week-quota.test.tsx`: `{ target: 2, planned: 1, published: 1 }` → "Semana: 1 publicado · 1 agendado · meta 2"; `target: null` → "Defina quantos conteúdos por semana em Meu negócio" com link `/configuracoes#meu-negocio`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter web test test/home test/pipeline/week-quota.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** (mesmo padrão de `try/catch` do `localStorage` do banner antigo).

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter web test && pnpm --filter web typecheck`
Expected: PASS (testes que citavam o banner antigo ajustados para o checklist).

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(web): checklist de configuração na home e cota da semana no quadro" -- apps/web/src/components/home apps/web/src/components/pipeline/WeekQuota.tsx "apps/web/src/app/(app)/page.tsx" "apps/web/src/app/(app)/pipeline/page.tsx" apps/web/src/lib/queries/pipeline.ts apps/web/test/home apps/web/test/pipeline/week-quota.test.tsx
```

---

### Task 11: E2E, CLAUDE.md e verificação final

**Files:**
- Modify: `apps/web/e2e/onboarding.spec.ts`, `CLAUDE.md` (seção do spec, no fim do bloco do MCP)

- [ ] **Step 1: Write the E2E**

Em `onboarding.spec.ts`: o teste existente passa a percorrer 8 passos ("PASSO 1 DE 8"…), pula 7 e 8 com "Pular esta etapa", conclui e cai na home; na home aparece o checklist com o item do assistente; clicar nele abre `/onboarding?passo=8` com "Esperando a conexão".

- [ ] **Step 2: Run E2E**

Só se as portas 8787 e 3000 estiverem livres (outros agentes podem estar com elas): `lsof -i :8787 -i :3000` vazio → `pnpm build && pnpm --filter web e2e e2e/onboarding.spec.ts`.
Expected: PASS. Portas ocupadas: não matar processos de outros; registrar no relatório que o E2E não rodou.

- [ ] **Step 3: CLAUDE.md**

Colar o bloco "Seção do `CLAUDE.md`" do spec e somar: `POST /v1/business-profile/voice-guide`; migration `20261024000200_configurar_uma_vez.sql` em "Pendente antes de produção" (`supabase db push` antes do merge em `main`).

- [ ] **Step 4: Full verification**

Run: `pnpm turbo run build && pnpm typecheck && pnpm test`
Expected: tudo verde; falha só em `packages/db/test/drift.test.ts` por objetos de outros agentes no banco compartilhado é aceitável se a mensagem não citar objetos de B (registrar no relatório).

- [ ] **Step 5: Commit**

```bash
git commit -m "test(web): e2e do onboarding de 8 passos; docs: configurar uma vez no CLAUDE.md" -- apps/web/e2e/onboarding.spec.ts CLAUDE.md
```

---

## Contrato publicado (para o coordenador repassar)

- D: a view `platform_connection_public` precisa expor `company_id`, `platform`, `status` (`active` = válida); `/conectar/redes` aceita `returnTo=/onboarding?passo=7`; ao somar `pipeline_card.published_at`, D recria `week_quota` com `coalesce(card.published_at, post.posted_at, card.planned_for)`.
- A, D, E: `job_kind_check` com a lista única.
- Playbooks de roteiro leem `get_business_profile.voice_guide`.

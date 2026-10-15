# Decisões tomadas na execução (fundação + coleta)

Registro das decisões que o controlador tomou sem perguntar enquanto executava
os planos `2026-10-12-fundacao.md` e `2026-10-14-coleta.md`. Cada linha diz o
que foi decidido, por quê e quanto custa se estiver errado. Revise e reverta o
que discordar.

## Fundação
- | T1 internal | plan says pnpm 10/Node 22; host default is Node 20 | Ruling below |
- Ruling: Use nvm Node 22.23.3 + corepack pnpm 10 (every shell must `source ~/.nvm/nvm.sh && nvm use 22.23.3`) — plan mandates Node 22 — cost if wrong: none.
- Ruling: Existing .gitignore (.env*, !.env.example) is extended, not replaced — keeps .env.cloud ignored — cost if wrong: none.
- Ruling: gabriel-ai's Supabase stack already holds ports 54321-54327; this project uses 55321-55329 (api 55321, db 55322, studio 55323, inbucket 55324, analytics 55327, shadow 55320, pooler 55329) and project_id "creatorhub" (neutral, no "autor") — never stop the other stack — cost if wrong: env values differ from plan text (127.0.0.1:54321 → 55321).
- Ruling: Pin typescript to ^5.9 (not 7.x native port) — Next.js/drizzle-kit/tsx/vitest rely on the TS JS API which TS7 drops — cost if wrong: miss TS7 speed, trivially bumped later.
- Ruling: withUser via drizzle(sql).transaction() (Tx = PgTransaction) instead of drizzle(tx-from-sql.begin) — postgres.js tx object lacks options; same semantics (claims then role, is_local) — cost if wrong: Tx type name differs from plan.
- Ruling: admin_access_log.admin_profile_id nullable, on delete set null — keeps audit rows when an admin is deleted — cost if wrong: tiny migration.
- Ruling: pipeline_card.format NOT NULL default 'reel' — spec: every card is Reel or Carrossel and content schema depends on it — cost if wrong: drop constraint.
- Ruling: add trigger setting pipeline_card.updated_at = now() on update — DB-level guarantee, both transports — cost if wrong: none.
- Ruling: user-writable tables' insert policy also requires created_by is null or = auth.uid() — prevents attributing rows to another user — cost if wrong: admin "acting as" still uses own uid, fine.
- Ruling: created_by checked only on insert; authorship/origin/company_id immutable via column-level UPDATE grants — fixes editing others' cards — cost if wrong: future editable columns must be added to the grant.
- Ruling: Task 4 window test replaced by one that distinguishes windowed vs unwindowed median (25×1000, 20×10, target 100) — brief's scenario couldn't detect the bug — cost if wrong: none.
- Ruling: protect all /v1/* except /v1/health with auth+company now (instead of per-route) — coleta adds /v1 routes — cost if wrong: none.
- Ruling: Final #1 — add dedicated role `app_user` (NOLOGIN, granted to postgres) holding all write grants (column-level update grants) used by withUser (`set role app_user` + same claims); `authenticated` (PostgREST/web) keeps SELECT only; policies `to authenticated, app_user` — enforces "leitura pelo Supabase, ação pela API" — cost if wrong: one more role to keep in sync in future migrations.
- Ruling: Final #1b — app_user's account update grant excludes worker-owned columns (external_id, display_name, avatar_url, last_synced_at); `status` stays editable (pause) — cost if wrong: narrow/widen grant.
- Ruling: Final #2 (for Coleta plan) — actions commit the user write in withUser first, then call enqueue* (privileged, one transaction inserting job + pg-boss send via same connection), with company_id/created_by taken only from RequestContext; on enqueue failure the action throws and the account stays (recoverable via sync) — cost if wrong: orphan account without job until resync.
- Ruling: Final #3/#4/#6/#7 fixed now (view security_invoker invariant test; createServiceDb for jobs; score boundary/off-by-one tests; createSql options incl. prepare:false + .env.example note). Final #5 (handle/subreddit normalization + CHECK) deferred to Coleta Task 8 which owns normalizers.
- Ruling: policies use public.current_profile_id() (security definer wrapping auth.uid()) because app_user can't use schema auth — core code inside withUser must not call auth.* directly — cost if wrong: one extra function per policy eval (wrapped in select, once per statement).
- - parked — stale withUser doc mentions auth.uid() — Ruling: carry to Coleta Task 1 as a one-line fix.
- - parked — default ACL leaves MAINTAIN (PG17) and sequence rwU for authenticated on future objects — Ruling: carry to Coleta Task 1 (add maintain + sequences to default revoke); no sequences exist, PostgREST can't issue MAINTAIN.
- - parked — cloud unverified for create role app_user / grant to postgres — Ruling: verify at first `supabase db push` (user-run); Supabase postgres has CREATEROLE.

## Coleta
- | Fundação→all | withUser now sets role app_user; policies use current_profile_id(); authenticated read-only; createServiceDb for jobs | plan predates this — Rulings 1,2 |
- | T2,T3 Step 1 | record fixtures needs APIFY_TOKEN (real spend) | no token available — Ruling 3 |
- | T4 consumes Origin from @repo/core; T8 core actions call jobs enqueue* | core→jobs and jobs→core = circular dep | Ruling 4 |
- | T4 store fns take `sql: Sql` | raw sql returns timestamps as strings once drizzle attached | Ruling 5 |
- | T8 addAccount then enqueue | atomicity (Fundação final #2) | Ruling 6 |
- | T8 normalize + Fundação final #5 (CHECKs) | constraints belong in a migration | Ruling 7 (into T1) |
- | T9 | real Apify+Gemini + gabriel-ai DB + user decision | Ruling 8 |
- Ruling 1: All writes from core actions go through withUser (role app_user); no `auth.*` calls inside withUser — use current_profile_id() — cost if wrong: none.
- Ruling 2: packages/jobs uses a privileged connection (createSql + createServiceDb, or raw adminSql-like) — it is the only privileged writer — cost if wrong: none.
- Ruling 3: Fixtures are hand-built synthetic JSON matching the documented output of apify/instagram-scraper and trudax/reddit-scraper-lite (use Apify MCP/docs/README, field names exact), clearly marked synthetic in fixtures/README.md; scripts/record-fixtures.ts is written but not run; real fixtures recorded later by the user — cost if wrong: normalizers may miss real-world field quirks until re-recorded.
- Ruling 4: `Origin` type exported from @repo/db (derived from the DB enum); @repo/core re-exports it. @repo/core never imports @repo/jobs: core defines a `JobsPort` interface (enqueueIngest/enqueueSync/enqueueAnalyzeUrl/enqueueRedditSync with the plan's signatures minus deps) and `ActionDeps = { sql; jobs: JobsPort }`; apps/api wires jobs' enqueue* into it. — cost if wrong: small refactor.
- Ruling 5: jobs store code uses drizzle via createServiceDb or a dedicated raw connection without drizzle attached; never relies on Date vs string ambiguity — cost if wrong: none.
- Ruling 6: actions commit the user write in withUser first, then call jobs.enqueue* (privileged: one tx inserting job + pg-boss send in same tx where possible); company_id/created_by only from RequestContext; on enqueue failure the action throws, account remains (resync recovers) — cost if wrong: orphan account until resync.
- Ruling 7: Task 1 migration also adds CHECKs: account.handle = lower(handle) and !~ '^@'; subreddit.name = lower(name) and !~ '^/?r/'; plus Fundação carry-overs: default ACL revoke MAINTAIN + sequences for authenticated/app_user/anon; fix stale withUser doc comment. — cost if wrong: none.
- Ruling 8: Task 9 (real smoke test + Gemini×legacy comparison) is NOT executed autonomously — needs APIFY_TOKEN/GEMINI_API_KEY, real spend and Gabriel's decision; plan stops after Task 8 and reports it as pending. — cost if wrong: none.
- Ruling 9: Reddit input must include `includeMediaLinks: true` (else upVotes/numberOfComments absent), `skipCommunity: true`, `skipUserPosts: true`, and `maxPostCount: perSubreddit` in addition to plan's startUrls/maxItems/skipComments; subreddit taken from parsedCommunityName; externalId = parsedId ?? id — cost if wrong: re-record fixture.
- Ruling 10: retry-safe progress — startJob resets progress=0 (and sets total, running, started_at); on ingest/sync retry all posts with first_job_id = jobId are re-enqueued; analyzePost increments exactly once per invocation even when the analysis for (post, model) already exists (no duplicate insert); Task 8 sets analyze_post singletonKey = `${jobId}:${postId}` — cost if wrong: a re-run analysis costs one extra Gemini call.
- Ruling 11: post metrics on conflict = coalesce(new, old) (latest known value), snapshots keep raw nulls; found profile only resets not_found→active, never un-pauses — cost if wrong: hidden-likes change shows stale likes until visible again.
- Ruling 12 (revised): hook_framework = legacy mad-lib template (X/Y/Z placeholders, max 3, post language); hook_structure = legacy category list; framework.md 3-step formula is prompt guidance only.
- Ruling 13: DownloadError covers all 4xx except 408/429 (definitive); 5xx/408/429/network are transient — cost if wrong: a few extra/fewer retries.
- Ruling 12 (REVISED after reading legacy analyze-video.ts): hook_framework = legacy semantics — reusable mad-lib template with only X/Y/Z placeholders (max 3, prefer 2), in the post's language; hook_structure = one of the legacy categories (Secret Reveal|Educational|Contrarian|Question|Raw Shock|Experimentation|Comparison). framework.md's 3-step formula is guidance text in the prompt, not a field value. Reason: Task 9 compares hook_framework with legacy, and the mad-lib feeds idea generation. — cost if wrong: re-prompt + reanalyze.
- Ruling 14: enqueue* (and dailySync/dailyReddit) insert the job row and pg-boss send in ONE privileged transaction (pg-boss `send` with a `db` adapter executing on the same postgres.js tx, or equivalent); daily loops isolate failures per account/company (log and continue) — no orphan queued jobs, one bad company doesn't stop the others — cost if wrong: none.
- Ruling 15: analyze_post queue uses pg-boss policy 'exclusive' (singletonKey dedupe needs it in pg-boss 12) — cost if wrong: none.
- Ruling 16: addAccount kind 'own' on an existing 'reference' handle promotes it to own (when the company has no own) and ingests, symmetric with rival — cost if wrong: trivial revert.
- Ruling 17: createQueues applies config to existing queues (updateQueue) so retry/deadLetter/policy changes take effect on deploy — cost if wrong: none.
- Task 9: NOT RUN — Ruling 8 (needs real keys/spend/Gabriel decision). Step 5 (CLAUDE.md docs) folded into final fix wave.
- Ruling 18: retries use retryDelay 60s + retryBackoff + retryDelayMax 15min per queue; spec "tenta até 3 vezes" is binding → 3 attempts total (JOB_RETRY_LIMIT = 2 retries) — cost if wrong: one fewer attempt.
- Ruling 19: Apify call gets a timeout below the queue expiry (Apify queues expireInSeconds 30min, actor call timeout 25min); analyze_post expireInSeconds 15min with heartbeat — cost if wrong: very large profiles may time out (raise later).
- Ruling 20: env-driven pool sizes DB_POOL_MAX (default 5) and BOSS_POOL_MAX (default 4); DATABASE_URL must be session pooler (5432) or direct; drop the 6543/prepare:false hint for api/workers — cost if wrong: tune numbers.
- Ruling 21: Gemini inline decision by total encoded request size (sum raw × 4/3 under a conservative limit per current docs), else Files API — cost if wrong: more uploads than needed.
- Ruling 22: syncAccountNow enqueues a full ingest when account.last_synced_at is null (recovers failed initial enqueue) — cost if wrong: none.
- Ruling 23: DOWNLOAD_MAX_BYTES env-configurable, default 200 MB; createJobsPort moves to @repo/jobs (MCP reuse); apps/api gets `start` script; CLAUDE.md gets Task 9 Step 5 docs — cost if wrong: none.

## Pendências
- **Task 9 da coleta (smoke test real)** não rodou: precisa de `APIFY_TOKEN`,
  `GEMINI_API_KEY`, gasto real e a decisão do Gabriel sobre Gemini × Whisper.
- **Fixtures do Apify são sintéticas** (campos conferidos no schema oficial do
  actor). Regravar com `record-fixtures.ts` quando houver token.
- Migrations ainda não foram para a nuvem (`supabase db push` é com o Gabriel);
  confirmar lá que `create role app_user` funciona.

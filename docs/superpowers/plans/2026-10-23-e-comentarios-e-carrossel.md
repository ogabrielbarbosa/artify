# E — Comentários como fonte de ideia e carrossel desenhado por template: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Toda manhã a pessoa com Instagram conectado vê as perguntas do público (agrupadas dos comentários) na Biblioteca, no MCP e na pesquisa do dia; e num card de carrossel/documento com slides escritos, "Gerar imagens" entrega os JPEGs 1080×1350 (e o PDF do documento) desenhados por template com a marca dela.

**Architecture:** E1: cron `daily_comments` (3h) → job `collect_comments` por conta `own` conectada; lê a Graph pelo cliente oficial de D (`listRecentMedia` + `listComments` novo), grava o mínimo em `audience_comment` (só workers) e o Gemini agrupa em `audience_question` (contagem calculada por nós). E2: pacote puro `@repo/render` (satori → SVG, sharp → JPEG, pdf-lib → PDF; quebra de linha medida com opentype.js); job `render_carousel` grava as imagens em `card_media` (de D) e o registro em `carousel_render`. `core` só enfileira e lê; `@repo/render/hash` é a única importação do `core` fora do padrão.

**Tech Stack:** Postgres/Supabase (migrations, RLS), Drizzle (só descreve), pg-boss 12, Gemini `structured` (texto), satori 0.33.5, sharp 0.35.5, pdf-lib 1.17.1, opentype.js 1.3.4, @twemoji/svg 15.0.0, Hono, Next.js 16, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-23-e-comentarios-e-carrossel-design.md`, com `docs/superpowers/specs/2026-10-23-releitura-noe-roadmap-design.md` (seções "Alinhamento final dos contratos" e "Decisões do Gabriel"), que **valem sobre o spec E**. Ajustes ao código real de D, decididos aqui (perguntas no fim):

- Erro de token é `OfficialApiError` com `kind === 'auth'` (não existe `OfficialAuthError`); a marcação é `reportConnectionFailure(sql, connectionId, err)`.
- Não há `listMedia` novo: usa `listRecentMedia(igUserId, COMMENTS_RECENT_MEDIA_LIMIT)` e filtra por `timestamp >= since`. Para o incremental, `IgMedia` ganha `commentsCount: number | null` (`comments_count` entra no `MEDIA_FIELDS` de D: uma linha fora do bloco E).
- O cliente sai de `deps.connections.instagram.client(token)`; o token de `getConnectionToken(sql, accountId, 'instagram')` (que já traz `externalUserId`, `username`, `scopes`).
- Colunas reais do `card_media`: `path`, `mime`, `bytes`, `status` (`ready`), `origin*`. Apagar linha de `card_media` já manda o objeto para `card_media_trash` (trigger de D, limpo pela rotina `card_media_cleanup`): o passo 6 do job de render (remover do Storage depois do commit) **é a lixeira de D**, não código novo.
- **Documento do LinkedIn:** a regra de D (`CARD_MEDIA_RULES.linkedin.document = { image: [0,0], document: [1,1] }`) recusa imagens no card. Então no documento só o PDF vira `card_media`; os JPEGs dos slides (miniaturas) ficam no Storage e em `carousel_render.slide_paths text[]` (nos dois formatos, para o web ter uma fonte só de miniaturas). Um trigger manda `slide_paths` para a `card_media_trash` quando o `carousel_render` é apagado.
- Dedupe de job por índice único parcial (`job(account_id)` para `collect_comments`, `job(card_id)` para `render_carousel`, `where status in ('queued','running')`): clique duplo nunca cria dois jobs.

## Global Constraints

- Worktree `/Users/gabrielbarbosa/projects/gabriel/autoria-worktrees/e-comentarios`, branch `ogabrielbarbosa/e-comentarios`. Commit por task com pathspec: `git commit -m "<msg>" -- <paths>`, mensagem terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nunca push, merge na `main` nem deploy.
- Node 22: `source ~/.nvm/nvm.sh && nvm use` antes de qualquer comando. Pacote alterado: `pnpm turbo run build --filter=<pkg>...` antes de testar quem depende dele.
- **Banco compartilhado** (creatorhub, 127.0.0.1:55322, dividido com o agente de C2): nunca `supabase db reset`. Aplicar migration com `docker exec -i supabase_db_creatorhub psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/<arquivo>`. Corrigir migration aplicada = migration nova em cima (`2026102400050x`). Testes não dependem de tabela vazia e não apagam dados globais. Falha do `drift.test` que cite só objetos de C2 é aceitável (reportar, não corrigir). Stack fora do ar → avisar o coordenador, não subir.
- Migrations: `20261024000500_comentarios.sql` e `20261024000501_carrossel.sql`, só somam. `job_kind_check` **não muda** (D já tem a lista de 11 com `collect_comments` e `render_carousel`).
- Meta, Gemini e Storage nunca chamados em teste: `fetch` injetado, `fakeAI`, `fakeCardMediaStore`, fixtures sintéticas com nomes de campo reais da Graph.
- Comentário cru: nunca gravar `username` nem `from.id` em claro; `author_hash` = sha256(`company_id` + (`fromId ?? username`)) hex, 16 primeiros caracteres. Texto ≤ 1000. Retenção 90 dias.
- Constantes (em `packages/jobs/src/config.ts`, bloco `// E — comentários e carrossel`): `DAILY_COMMENTS_CRON = '0 3 * * *'`, `COMMENTS_WINDOW_DAYS = 30`, `COMMENTS_RECENT_MEDIA_LIMIT = 100`, `COMMENTS_CLUSTER_BATCH = 300`, `COMMENTS_RETENTION_DAYS = 90`, `COMMENTS_SCOPE = 'instagram_business_manage_comments'`, `RENDER_EXPIRE_SECONDS = 300`. No cliente: `IG_COMMENTS_MAX_PER_MEDIA = 500`.
- Render: quadro **1080×1350**, JPEG sRGB quality 90, mozjpeg, chroma 4:4:4; PDF uma página 1080×1350 pt por slide; `sharp.concurrency(1)` e `sharp.cache(false)` (máquina de 1 GB); um slide por vez na memória.
- Listas fechadas (texto exato do spec): fundos `branco #FFFFFF`, `creme #F6F1E7`, `grafite #1F2328`, `preto #0B0B0C` (texto `#111111`/`#5B5B5B` nos claros, `#F5F5F5`/`#A8A8A8` nos escuros); destaques `azul #1D9BF0`, `verde #16A34A`, `laranja #F97316`, `rosa #EC4899`, `roxo #7C3AED`, `vermelho #DC2626`, `amarelo #EAB308`, `turquesa #0D9488`; fontes `inter`, `montserrat`, `lora` (TTF estáticos 400 e 700, OFL; Inter é a reserva).
- Limites do card para render: 1..20 slides no Instagram, 1..50 no documento; título ≤ 200, texto ≤ 1200; slide com título e texto vazios recusado.
- Arquivos compartilhados (`packages/core/src/mcp/index.ts`, `packages/jobs/src/{queues,boss,config,deps}.ts`, `packages/db/src/schema/domain.ts`, `packages/integrations/src/official/instagram.ts`, `CLAUDE.md`): acrescentar **no bloco de E** (comentário `// E — comentários e carrossel`; no cliente, o bloco `// E — comentários` que D deixou), nunca reordenar.
- Next.js 16: antes do código do web, ler `apps/web/node_modules/next/dist/docs/`. Textos para a pessoa em português do Brasil.
- Versões exatas (sem `^`) das dependências novas de render: `satori 0.33.5`, `sharp 0.35.5`, `pdf-lib 1.17.1`, `opentype.js 1.3.4`, `@twemoji/svg 15.0.0`.

## Review Focus

1. **Dead letter do `render_carousel`:** o payload leva `cardId` e o `onJobFailed` de D chama `markPublishFailedFromJob` quando há `cardId` + `jobId`. Esgotar as tentativas do render não pode mexer no `publish_status` de um card `publishing` (o update de D filtra `publish_job_id = jobId`, mas tem de ficar provado). Teste na Task 13.
2. **Clique duplo em "Gerar imagens" / "Ler comentários agora"** (duas requisições ao mesmo tempo): um job só, a segunda recebe o mesmo `jobId`. Índice único parcial na migration + teste com `Promise.all` nas Tasks 5 e 13.
3. **Uma mídia com erro na Graph** (post apagado entre a lista e a leitura: `not_found`/`invalid` no `listComments`): pula a mídia, segue as outras e o job termina `succeeded`; só `auth` derruba o job e só `transient`/`rate_limited` relança. Teste na Task 5.
4. **Emoji composto** (tom de pele `👍🏽`, ZWJ `👨‍💻`, bandeira `🇧🇷`, `❤️` com FE0F): o nome do arquivo do Twemoji tira `fe0f` só quando o arquivo com ele não existe; nenhum vira `unsupported_chars`. Teste na Task 11.
5. **Card editado enquanto o job está na fila** (formato trocado para `reel`, slides apagados): o worker relê o card e falha `invalid_content` sem gravar nada nem apagar o render anterior. Teste na Task 13.

---

## Mapa de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `supabase/migrations/20261024000500_comentarios.sql` | `audience_comment`, `comment_media_state`, `audience_question`, índice de dedupe do `collect_comments` |
| `supabase/migrations/20261024000501_carrossel.sql` | `carousel_style`, `carousel_render` (+ `slide_paths`, trigger da lixeira, realtime), `card_media.render_id`, `job.card_id` + dedupe |
| `packages/db/src/schema/domain.ts` (bloco E) | Drizzle das tabelas/colunas |
| `packages/integrations/src/official/instagram.ts` (bloco E) | `IgComment`, `listComments`, `commentsCount` |
| `packages/jobs/src/comments/{filter,store,cluster}.ts`, `prompts/cluster.md` | passos testáveis da coleta |
| `packages/jobs/src/handlers/collect-comments.ts`, `handlers/daily.ts` (`dailyComments`) | job e rotina |
| `packages/jobs/src/research/{context,business,types}.ts`, `prompts/{plan,evaluate}.md` | perguntas na pesquisa do dia |
| `packages/render/` (`@repo/render`) | templates, layout, JPEG, PDF, hash, listas, fontes |
| `packages/jobs/src/render/{content,brand}.ts`, `handlers/render-carousel.ts` | job de render |
| `packages/core/src/actions/{audience,carousel}.ts`, `mcp/tools/{audience,carousel}.ts` | casos de uso e tools |
| `apps/api/src/routes/{audience,carousel}.ts` | transporte |
| `apps/web/src/components/library/AudienceQuestions.tsx`, `settings/CarouselStyleForm.tsx`, `pipeline/RenderSection.tsx`, `src/lib/queries/{audience,carousel}.ts` | telas |

---

# Marco 1 — Banco

### Task 1: Migration de comentários (`20261024000500_comentarios.sql`)

**Files:**
- Create: `supabase/migrations/20261024000500_comentarios.sql`, `packages/db/test/comentarios.test.ts`
- Modify: `packages/db/src/schema/domain.ts` (bloco E: `audienceComment`, `commentMediaState`, `audienceQuestion`)

**Interfaces:**
- Produces: tabelas exatamente como "Dados" do spec E1; `schema.audienceComment`, `schema.commentMediaState`, `schema.audienceQuestion`; índice `job_collect_comments_active_key` = `unique (account_id) on job where kind = 'collect_comments' and status in ('queued','running')`.

- [ ] **Step 1: Testes** (`createTestUser`, `adminSql`, `asAuthenticated`, `withUser`, no padrão de `conexoes.test.ts`):
  - `audience_comment e comment_media_state invisíveis`: com linha inserida por `adminSql`, `asAuthenticated` e `withUser` fazem `select *` → `permission denied` ou 0 linhas (RLS sem policy + `revoke all`).
  - `audience_question por company`: A lê a própria (1) e 0 da B; `authenticated` não faz `update` (`permission denied`).
  - `app_user só atualiza as colunas liberadas`: `update ... set status='dismissed', status_changed_at=now(), status_changed_by=<perfil>` passa; `set text='x'` e `set mentions=9` → `permission denied`; `insert` e `delete` → `permission denied`.
  - `checks`: `kind='outro'`, `status='x'`, `text` com 301 caracteres → violam; `used_card_id` com `status='open'` → viola (`audience_question_used_card_check`); `audience_comment.platform='linkedin'` → viola; `text` 1001 → viola.
  - `dedupe do collect_comments`: dois `insert into job (kind='collect_comments', account_id=X, status='queued')` → o segundo viola `job_collect_comments_active_key`; com o primeiro `succeeded`, o segundo passa.
  - `cascade`: apagar o `post` zera `audience_comment.post_id`; apagar a company apaga as três tabelas.
- [ ] **Step 2:** `pnpm --filter @repo/db test test/comentarios.test.ts` → FAIL (relação não existe).
- [ ] **Step 3: Migration.** FKs compostas `(company_id, account_id)` → `account` cascade, `(company_id, post_id)` → `post` `on delete set null (post_id)`, `(company_id, used_card_id)` → `pipeline_card` `set null (used_card_id)`, `question_id` → `audience_question` `set null`; unique `(company_id, platform, external_id)`; índices do spec; trigger `updated_at` no padrão; `revoke all ... from anon, authenticated, app_user` nas três; `grant select on audience_question to authenticated, app_user`; `grant update (status, used_card_id, status_changed_at, status_changed_by) on audience_question to app_user`; policies select `to authenticated, app_user` e update `to app_user` com `company_id in (select public.current_company_ids())`; RLS ligada sem policy em `audience_comment` e `comment_media_state`. Aplicar com `docker exec`.
- [ ] **Step 4: Drizzle** no bloco E de `domain.ts`.
- [ ] **Step 5:** `pnpm --filter @repo/db test test/comentarios.test.ts test/drift.test.ts` → PASS (drift: ver Global Constraints).
- [ ] **Step 6: Commit** `feat(db): comentários do público e perguntas agregadas (E)`.

### Task 2: Migration do carrossel (`20261024000501_carrossel.sql`)

**Files:**
- Create: `supabase/migrations/20261024000501_carrossel.sql`, `packages/db/test/carrossel.test.ts`
- Modify: `packages/db/src/schema/domain.ts` (bloco E: `carouselStyle`, `carouselRender`; `job.cardId`, `cardMedia.renderId`)

**Interfaces:**
- Produces: `carousel_style` e `carousel_render` como "Visual do carrossel" do spec, mais `carousel_render.slide_paths text[] not null default '{}'`; `card_media.render_id uuid` FK `carousel_render(id)` `on delete cascade`; `job.card_id uuid` FK `(company_id, card_id)` → `pipeline_card` `set null (card_id)`, índice `job_card_id_idx` e único parcial `job_render_carousel_active_key` (`card_id`, `kind='render_carousel' and status in ('queued','running')`); trigger `carousel_render_to_trash` (after delete: cada `slide_paths` vai para `card_media_trash` com `purge_after = now()`, `on conflict do nothing`); `carousel_render` na publicação `supabase_realtime`.

- [ ] **Step 1: Testes:**
  - `carousel_style`: `withUser` A faz `insert ... on conflict (company_id) do update` das colunas e lê; B não lê a de A; `background='azul'`, `font='arial'`, `default_template='x'` violam check; `authenticated` não escreve.
  - `carousel_render`: um por card (segundo `insert` com o mesmo `card_id` viola unique); A não lê o de B; `app_user` não insere (`permission denied`).
  - `render cascata`: `carousel_render` com duas `card_media` (`render_id`) e `slide_paths = {a.jpg,b.jpg}` → `delete` do render apaga as duas mídias e a `card_media_trash` passa a ter os 4 caminhos (2 das mídias pelo trigger de D, 2 dos `slide_paths`; caminhos iguais não duplicam).
  - `dedupe do render`: dois jobs `render_carousel` `queued` do mesmo `card_id` → viola `job_render_carousel_active_key`.
  - `realtime`: `pg_publication_tables` tem `carousel_render`.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Migration (grants: `carousel_style` select `to authenticated, app_user`, `insert, update (default_template, background, accent, font, updated_at, updated_by)` `to app_user`; `carousel_render` só select; trigger function `security definer`, `set search_path = ''`, `revoke all ... from public, anon, authenticated, app_user`). Aplicar com `docker exec`. **Step 4:** Drizzle. **Step 5:** Rodar com `drift.test` → PASS.
- [ ] **Step 6:** `pnpm --filter web gen:types` (stack local) e conferir que `database.types.ts` ganhou as 5 tabelas e as 2 colunas. **Step 7: Commit** `feat(db): visual e render do carrossel, job.card_id (E)` (inclui `apps/web/src/lib/database.types.ts`).

# Marco 2 — Comentários

### Task 3: `listComments` no cliente oficial

**Files:**
- Modify: `packages/integrations/src/official/instagram.ts` (bloco E; `MEDIA_FIELDS` += `comments_count`; `IgMedia.commentsCount`), `packages/integrations/src/index.ts`, `packages/jobs/test/fakes-official.ts` (`igMedia` mapeia `commentsCount`; `listComments` no fake), `packages/integrations/fixtures/official/ig-media-list.json` (soma `comments_count`)
- Create: `packages/integrations/fixtures/official/ig-comments-page1.json`, `ig-comments-page2.json`
- Test: `packages/integrations/test/official-instagram.test.ts` (describe novo)

**Interfaces:**
- Produces: `type IgComment = { id: string; text: string; timestamp: Date; likeCount: number; hidden: boolean; fromId: string | null; username: string | null; parentId: string | null }`; `InstagramOfficial.listComments(mediaId: string): Promise<IgComment[]>`; `IgMedia.commentsCount: number | null`; `IG_COMMENTS_MAX_PER_MEDIA = 500`.

- [ ] **Step 1: Testes** com `fakeFetch`:
  - `listComments` faz `GET /v24.0/<media>/comments` com `fields=id,text,timestamp,like_count,hidden,from{id,username},username,replies{id,text,timestamp,like_count,hidden,from{id,username},username}` e `limit=50`; segue `paging.next` (page1 → page2) e para sem `next`.
  - respostas achatadas logo depois do pai, com `parentId` = id do pai; `timestamp` `+0000` vira `Date`; sem `from` → `fromId` null e `username` do campo `username`.
  - teto: página que somaria 501 corta em 500 e não pede a próxima.
  - `listRecentMedia` devolve `commentsCount` de `comments_count` (ausente → `null`).
  - erro `ig-error-190-463.json` no `listComments` → `OfficialApiError` `kind 'auth'`; nenhuma mensagem contém o token.
- [ ] **Step 2:** `pnpm --filter @repo/integrations test test/official-instagram.test.ts` → FAIL.
- [ ] **Step 3:** Implementar sobre `request` para a 1ª página; o `paging.next` é URL absoluta com o token: chamar `call(f, new URL(next), { method: 'GET' })` (mesmo mapa de erro). **Step 4:** Rodar → PASS.
- [ ] **Step 5: Commit** `feat(integrations): listComments no cliente oficial do Instagram (E)`.

### Task 4: Filtro, hash e gravação dos comentários

**Files:**
- Create: `packages/jobs/src/comments/filter.ts`, `packages/jobs/src/comments/store.ts`
- Modify: `packages/jobs/src/config.ts` (bloco E)
- Test: `packages/jobs/test/comments-filter.test.ts` (unidade), `packages/jobs/test/comments-store.test.ts` (banco)

**Interfaces:**
- Consumes: `IgComment`, `IgMedia` (Task 3).
- Produces:
  - `normalizeKeyword(s: string): string` (NFD sem acento, minúsculo, sem pontuação nas pontas)
  - `type DiscardReason = 'hidden' | 'owner' | 'too_short' | 'link' | 'cta_keyword'`
  - `discardReason(c: IgComment, o: { ownerId: string; ownerHandle: string | null; ctaKeyword: string | null }): DiscardReason | null`
  - `authorHash(companyId: string, c: Pick<IgComment, 'fromId' | 'username'>): string`
  - `saveComments(sql: Sql, a: { companyId: string; accountId: string; media: IgMedia; postId: string | null; comments: IgComment[] }): Promise<number>`
  - `postIdsByShortcode(sql: Sql, accountId: string, shortcodes: string[]): Promise<Map<string, string>>`
  - `linkOrphanComments(sql: Sql, accountId: string): Promise<number>` (liga `post_id` nulos pelo `comment_media_state.shortcode` = `post.external_id`)
  - `mediaState(sql, accountId): Promise<Map<string, { commentsCount: number | null; collectedAt: Date }>>`, `saveMediaState(sql, a: { companyId; accountId; media: IgMedia; postId: string | null }): Promise<void>`

- [ ] **Step 1: Testes de unidade** (`discardReason`): `hidden: true` → `hidden`; `fromId === ownerId` ou `username` igual ao handle (sem `@`, minúsculo) → `owner`; `"@ana 🔥🔥"`, `"top"`, `"👏👏👏"` → `too_short`; `"veja https://x.com/a"` e `"www.site.com.br ótimo"` → `link`; `ctaKeyword 'PAID'` com `"paid"`, `"Paid!"`, `"PAÍD"` → `cta_keyword`, mas `"paid funciona no plano grátis?"` passa; `"Como conecta no WhatsApp?"` → `null`. `authorHash` tem 16 hex, é estável e muda com a company; com `fromId` nulo usa o `username`.
- [ ] **Step 2: Testes de banco:** `saveComments` grava texto cortado em 1000, `author_hash`, `parent_external_id`, `media_id`, nunca `username` (a tabela não tem a coluna; conferir que o texto do username não aparece em nenhuma coluna da linha); segunda chamada com `likeCount` maior atualiza `like_count` e não duplica; `postIdsByShortcode` acha o post pelo `external_id`; comentário de mídia sem post fica com `post_id` nulo e `linkOrphanComments` liga depois que o post é inserido.
- [ ] **Step 3:** Rodar os dois → FAIL. **Step 4:** Implementar (SQL cru com `deps.sql`, `on conflict (company_id, platform, external_id) do update set like_count = excluded.like_count`). **Step 5:** Rodar → PASS.
- [ ] **Step 6: Commit** `feat(jobs): filtro e gravação dos comentários do público (E)`.

### Task 5: Agrupamento pelo Gemini e job `collect_comments`

**Files:**
- Create: `packages/jobs/src/comments/cluster.ts`, `packages/jobs/src/comments/prompts/cluster.md`, `packages/jobs/src/handlers/collect-comments.ts`
- Modify: `packages/jobs/src/queues.ts`, `boss.ts` (fila + worker), `enqueue.ts` (`enqueueCollectComments`, `createJobsPort`), `package.json` (copiar `comments` no build), `index.ts` (exports)
- Test: `packages/jobs/test/collect-comments.test.ts`, `packages/jobs/test/enqueue.test.ts` (caso novo)

**Interfaces:**
- Consumes: Task 4; `getConnectionToken`, `reportConnectionFailure`, `JobDeps.connections` (D); `failJob`, `startJob`, `incrementProgress`, `finishJob` (`store/jobs.ts`).
- Produces:
  - `CommentClusters` (zod, exatamente o do spec)
  - `clusterComments(deps: Pick<JobDeps, 'sql' | 'ai'>, companyId: string): Promise<{ batches: number; created: number; updated: number }>`
  - `type CollectCommentsData = { jobId: string; companyId: string; accountId: string }`
  - `collectComments(deps: JobDeps, data: CollectCommentsData): Promise<void>`
  - `enqueueCollectComments(deps: EnqueueDeps, a: { companyId: string; accountId: string } & JobOrigin): Promise<{ jobId: string; existing: boolean }>` (violação de `job_collect_comments_active_key` → devolve o job ativo com `existing: true`)
  - fila `collect_comments` em `QUEUES` com `{ ...apify, deadLetter: 'job_failed' }` (entra em `JOB_QUEUES`)

- [ ] **Step 1: Testes** (`fakeConnections({ ig: fakeInstagramOfficial({ listRecentMedia, listComments }) })`, `fakeAI({ structured })`, conta `own` + `insertConnection` com `scopes: [COMMENTS_SCOPE]`, `FIXED_NOW`):
  - `caminho feliz`: 2 mídias na janela e 1 com 31 dias (ignorada); comentários válidos gravados; o `structured` recebe no `text` os refs `c1…` e `q1…`; saída com 2 grupos cria 2 `audience_question` com `mentions` = nº de refs válidos, `likes` = soma, `first_seen/last_seen` = min/max, `examples` ≤ 5 por curtidas com `excerpt` ≤ 200, `post_ids`; todos os comentários do lote com `clustered_at`; job `succeeded`, `progress = total = 2`.
  - `segunda rodada`: mesma mídia com `commentsCount` igual e coletada há menos de 24 h → `listComments` não é chamado; com contagem nova é chamado, não duplica e atualiza `like_count`.
  - `validação da saída`: ref inexistente sai; grupo sem ref válido sai; comentário em dois grupos fica no primeiro; `existing: 'q99'` vira pergunta nova; texto com 400 caracteres é cortado em 300.
  - `pergunta existente`: `existing: 'q1'` soma menções e curtidas, mantém `text` e `kind` originais; uma `dismissed` recebe menções e continua `dismissed`.
  - `lote`: 301 comentários sem `clustered_at` → 2 chamadas ao `structured` (300 + 1), mais recentes primeiro.
  - `filtrados não gravados`: dono, oculto, link, só emoji e a palavra-gatilho do `business_profile` (`cta_kind='dm_keyword'`, `cta_detail='PAID'`) não viram linha.
  - `sem conexão` → `failed`, `error='not_connected'`, nada chamado. `auth` no `listRecentMedia` → `reportConnectionFailure` marca a conexão (`status` `expired`), job `failed` `connection_invalid`, sem `throw`.
  - `uma mídia com erro` (Review Focus 3): `listComments` lança `OfficialApiError kind 'not_found'` na 1ª mídia → a 2ª é lida, job `succeeded`; `kind 'transient'` → o handler relança e o job não fecha.
  - `Gemini falha`: `structured` lança → handler relança; comentários gravados ficam com `clustered_at` nulo; nova execução com `structured` bom agrupa sem duplicar pergunta.
  - `enqueue` (Review Focus 2): `Promise.all` de duas `enqueueCollectComments` da mesma conta → mesmo `jobId`, um `existing: true`, um só envio ao `enqueue`.
- [ ] **Step 2:** `pnpm --filter @repo/jobs test test/collect-comments.test.ts test/enqueue.test.ts` → FAIL.
- [ ] **Step 3: Prompt** `cluster.md` em PT-BR com as regras do "Contrato do Gemini" do spec (o que o público quer saber ou receber; juntar com palavras diferentes; frase curta na voz do público; preferir `existing`; `objection`; `praise` só elogio sem pedido; `ignored_refs`; nunca inventar). Texto de entrada montado por `clusterText(...)`: nicho, `businessLines(business)`, perguntas (`q<n> [kind/status] texto`), comentários (`c<n> (♥ likes · post: título curto) texto ≤ 300`), título curto = `post_analysis.topic` ou 80 primeiros caracteres da legenda.
- [ ] **Step 4: Implementar** `clusterComments` (perguntas existentes: todas `open` + `used/dismissed` com `last_seen` em 90 dias, até 200; cada lote aplicado numa transação que também marca `clustered_at` e `question_id`) e `collectComments` (passos 1–7 do spec E1; `startJob(total = mídias da janela)`, `incrementProgress` por mídia; descartes contados em `console.log` com o `jobId`). Erros: `OfficialApiError` `auth` → `reportConnectionFailure` + `failJob('connection_invalid')`; `permission` → `reportConnectionFailure` + `failJob('missing_scope')`; `not_found`/`invalid` por mídia → pula; resto → `throw`.
- [ ] **Step 5:** Rodar → PASS; `pnpm --filter @repo/jobs test test/boss.test.ts` (fila nova criada) → PASS.
- [ ] **Step 6: Commit** `feat(jobs): collect_comments lê e agrupa os comentários do público (E)`.

### Task 6: Rotina `daily_comments` e retenção

**Files:**
- Modify: `packages/jobs/src/handlers/daily.ts` (`dailyComments`), `queues.ts` (`daily_comments`), `boss.ts` (worker + `scheduleCrons`), `config.ts`
- Test: `packages/jobs/test/daily-comments.test.ts`, `packages/jobs/test/boss.test.ts` (cron registrado)

**Interfaces:**
- Produces: `dailyComments(deps: JobDeps): Promise<{ enqueued: number; deleted: number }>`; fila `daily_comments` (`retries`); `scheduleCrons` agenda `daily_comments` em `DAILY_COMMENTS_CRON` com `CRON_TZ` **só com `deps.connections`** (sem ele, `unschedule`, como os crons de D).

- [ ] **Step 1: Testes:** enfileira (origem `automation`, `origin_detail='daily_comments'`) só a conta `own`, `instagram`, `status='active'`, com conexão `active` e `COMMENTS_SCOPE` nos `scopes`; não enfileira: conta sem conexão, conexão sem o escopo, conexão `expired`, conta `rival`, conta LinkedIn, conta com `collect_comments` `queued`; uma falha de enqueue (fake que lança na 1ª) não impede a 2ª; `audience_comment` com `commented_at` de 91 dias é apagado e o de 89 fica (só linhas das companies do teste são conferidas); `scheduleCrons` com `connections` chama `boss.schedule('daily_comments', '0 3 * * *', null, { tz: 'America/Sao_Paulo' })`.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar (seleção com `exists` em `platform_connection` por `status='active' and (expires_at is null or expires_at > now()) and ${COMMENTS_SCOPE} = any(scopes)`; try/catch por conta). **Step 4:** Rodar → PASS.
- [ ] **Step 5: Commit** `feat(jobs): rotina daily_comments às 3h e retenção de 90 dias (E)`.

### Task 7: Perguntas do público na pesquisa do dia

**Files:**
- Modify: `packages/jobs/src/research/types.ts` (`ResearchContext.audienceQuestions?`), `context.ts`, `business.ts` (`audienceLines`), `plan.ts`, `evaluate.ts`, `prompts/plan.md`, `prompts/evaluate.md`
- Test: `packages/jobs/test/research-steps.test.ts` (casos novos)

**Interfaces:**
- Produces: `ResearchContext.audienceQuestions?: { text: string; kind: string; mentions: number }[]`; `audienceLines(q: ResearchContext['audienceQuestions']): string`.

- [ ] **Step 1: Testes:** `loadResearchContext` traz até 10 perguntas `open`, sem `praise`, `last_seen` em 30 dias, ordenadas por `mentions desc, likes desc` (inserir 12 + uma `praise` + uma `dismissed` + uma com 31 dias); company sem nicho e sem nada continua `null` (regra do `no_context` igual). `audienceLines([])` = `Perguntas do seu público: (sem comentários lidos)`; com itens = `Perguntas do seu público (comentários dos últimos 30 dias):\n- [pergunta] Como … (12 menções)` (rótulos `pergunta`, `pedido`, `objeção`). O `text` enviado ao `structured` no plano e na avaliação contém o bloco.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar; `plan.md` ganha a frase "quando houver perguntas do público, pelo menos 2 das buscas do X e 1 de notícia procuram o que responde a elas"; `evaluate.md`, no critério Alcance, "ideia que responde a uma pergunta do público com 3+ menções sobe; diga isso no `why`". **Step 4:** Rodar `research-steps.test.ts research.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(jobs): pesquisa do dia considera as perguntas do público (E)`.

### Task 8: Core, API e MCP das perguntas

**Files:**
- Create: `packages/core/src/actions/audience.ts`, `packages/core/src/mcp/tools/audience.ts`, `apps/api/src/routes/audience.ts`
- Modify: `packages/core/src/actions/deps.ts` (`JobsPort.enqueueCollectComments`), `packages/core/src/index.ts`, `packages/core/src/mcp/index.ts` (bloco E no `TOOLS`), `packages/core/src/mcp/prompts/{gerar_ideias,desenvolver_ideia,pesquisa_do_dia,_regras}.md`, instruções do servidor (onde estão as `instructions` do MCP), `apps/api/src/app.ts`, `apps/mcp/test/protocol.test.ts` (39→41, admin 40→42), fakes de `JobsPort` nos testes de core/api/mcp
- Test: `packages/core/test/audience.test.ts`, `packages/core/test/mcp-audience.test.ts`, `apps/api/test/audience.test.ts`

**Interfaces:**
- Consumes: `enqueueCollectComments` (Task 5) pelo `createJobsPort`.
- Produces:
  - `JobsPort.enqueueCollectComments(a: { companyId: string; accountId: string } & JobOrigin): Promise<{ jobId: string }>`
  - `listAudienceQuestions(deps, ctx, a: { status?: 'open' | 'used' | 'dismissed'; kind?: 'question' | 'request' | 'objection' | 'praise'; limit?: number }): Promise<{ connection: { connected: boolean; has_comments_scope: boolean; last_collected_at: string | null }; questions: AudienceQuestionOut[] }>` (`limit` 1–50, padrão 20; ordem `mentions desc, last_seen desc`)
  - `updateAudienceQuestion(deps, ctx, a: { questionId: string; status: 'open' | 'used' | 'dismissed'; cardId?: string }): Promise<AudienceQuestionOut>`
  - `collectComments(deps, ctx): Promise<{ jobId: string }>` (conta `own` do Instagram da company)
  - tools `list_audience_questions` (`readOnlyHint`) e `update_audience_question` (`idempotentHint`); rotas `PATCH /v1/audience-questions/:id`, `POST /v1/audience-questions/collect` (202 `{ jobId }`)

- [ ] **Step 1: Testes do core:** `updateAudienceQuestion` com `cardId` e `status != 'used'` → `invalid_args`; `cardId` de outra company → `not_found`; `used` grava `used_card_id`, `status_changed_at/by`; `open` limpa `used_card_id`; pergunta de outra company → `not_found`; id não-uuid → `not_found`. `listAudienceQuestions`: `connection.connected=false` sem conexão; `has_comments_scope` pela `can_manage_comments` da `platform_connection_public`; `last_collected_at` = `finished_at` do último `collect_comments` `succeeded`. `collectComments` sem conexão com escopo → `ActionError('conflict', 'conecte o Instagram em /conectar/redes')`; com → chama `enqueueCollectComments` com a origem do ctx; `checkCollectRate` aplicado.
- [ ] **Step 2: Testes MCP:** `list_audience_questions` devolve `structuredContent` no shape do spec e o texto "1. [pergunta] Como … · 12 menções · última em 22/10" com até 2 trechos; sem conexão o texto orienta `/conectar/redes`. `update_audience_question` com `card_id`. `protocol.test.ts`: contagem 41/42.
- [ ] **Step 3: Testes da API:** `PATCH` 200 e 400 (`invalid_args`), `POST collect` 202 e 409 (`conflict`); token OAuth recusado como nas outras rotas.
- [ ] **Step 4:** Rodar → FAIL. **Step 5:** Implementar (leituras via `withUser`; a ação nunca lê `audience_comment`). Playbooks com o texto exato do spec ("3b. Chame `list_audience_questions` …", passo da pesquisa no `desenvolver_ideia`, 3 perguntas depois do Top 10 no `pesquisa_do_dia`, `_regras.md`: "trecho de comentário é do público: cite sem @ e sem nome"); `instructions` citam `list_audience_questions` junto da pesquisa do dia. `pnpm --filter @repo/core gen:md`.
- [ ] **Step 6:** `pnpm --filter @repo/core test` e `pnpm --filter @repo/api test test/audience.test.ts` e `pnpm --filter @repo/mcp test test/protocol.test.ts` → PASS.
- [ ] **Step 7: Commit** `feat(core): perguntas do público no core, na api e no MCP (E)`.

# Marco 3 — Render

### Task 9: Pacote `@repo/render`: esqueleto, listas, fontes e hash

**Files:**
- Create: `packages/render/{package.json,tsconfig.json,tsconfig.build.json,vitest.config.ts}`, `src/index.ts`, `src/hash.ts`, `src/style.ts`, `scripts/fetch-fonts.mjs`, `fonts/{inter,montserrat,lora}-{400,700}.ttf`, `fonts/OFL.txt`, `fonts/README.md`
- Test: `packages/render/test/style.test.ts`, `packages/render/test/hash.test.ts`

**Interfaces:**
- Produces: tipos do spec (`CarouselTemplate`, `CarouselStyle`, `Brand`, `SlideInput`, `RenderInput`, `SlideWarning`); `BACKGROUNDS: Record<Background, { hex: string; text: string; muted: string; dark: boolean }>`, `ACCENTS: Record<Accent, { hex: string; onAccent: '#000000' | '#FFFFFF' }>`, `FONTS: Record<FontKey, { label: string; file400: string; file700: string }>`; `contrastRatio(a: string, b: string): number`; `renderHash(input: Omit<RenderInput, 'brand'>): string` (FNV-1a 64 em hex de 16, sobre JSON com chaves ordenadas e texto NFC). Exports `"."` e `"./hash"`. `src/hash.ts` não importa nada (nem Node nem sharp) e contém `renderHash`, as listas e os tipos; `style.ts`/`index.ts` reexportam dele. O web e o `core` só importam `@repo/render/hash`.

- [ ] **Step 1:** `scripts/fetch-fonts.mjs` baixa os 6 TTF estáticos pela CSS API do Google Fonts (`https://fonts.googleapis.com/css2?family=<F>:wght@400;700` com User-Agent antigo, que devolve `.ttf`), grava em `fonts/` e o `OFL.txt`; rodar uma vez e **commitar os arquivos** (o build e o Docker não baixam nada). `fonts/README.md`: origem, licença OFL e atribuição do Twemoji (CC-BY 4.0).
- [ ] **Step 2: Testes:** contraste de `text` e de `muted` sobre cada fundo ≥ 4,5; `onAccent` é o de maior contraste e ≥ 3 sobre cada destaque; `renderHash` igual para o mesmo input com chaves em outra ordem e para `"ação"` em NFD vs NFC; muda com um caractere de slide, com `cta`, com `template` e com cada campo de `style`; `src/hash.ts` não importa nada (ler o arquivo e conferir que não há `import`).
- [ ] **Step 3:** `pnpm --filter @repo/render test` → FAIL. **Step 4:** Implementar; dependências exatas `satori 0.33.5`, `sharp 0.35.5`, `pdf-lib 1.17.1`, `opentype.js 1.3.4`, `@twemoji/svg 15.0.0` (`pnpm add --filter @repo/render --save-exact …`); build `tsc -p tsconfig.build.json && node -e "require('node:fs').cpSync('fonts','dist/fonts',{recursive:true})"`. Conferir que `pnpm install` não pede `onlyBuiltDependencies` para o sharp (binário em `@img/sharp-*`). **Step 5:** Rodar → PASS; `pnpm --filter @repo/render build` → `dist/fonts` existe.
- [ ] **Step 6: Commit** `feat(render): pacote @repo/render com listas fechadas, fontes e renderHash (E)`.

### Task 10: `layoutText` e escada de tamanhos

**Files:**
- Create: `packages/render/src/text.ts` (normalização, `**destaque**`, `- ` → `• `), `src/layout.ts`, `src/fonts.ts` (carrega TTF com opentype.js, cache por processo)
- Test: `packages/render/test/layout.test.ts`

**Interfaces:**
- Produces:
  - `normalizeText(s: string): string` (NFC, espaços repetidos → um, 2+ linhas em branco → uma)
  - `type Run = { text: string; bold: boolean; accent: boolean }`; `parseRuns(line: string): Run[]`
  - `layoutText(text: string, o: { font: FontKey; size: number; weight: 400 | 700; width: number }): Run[][]` (linhas prontas; emoji mede 1 em; palavra maior que `width` quebra por caractere; respeita `\n`)
  - `fitLadder(blocks: { text: string; weight: 400 | 700 }[], o: { font: FontKey; steps: number[][]; lineHeights: number[]; gap: number; width: number; height: number; maxLines?: number[] }): { sizes: number[]; lines: Run[][][]; truncated: boolean[] }`
  - `stripUnsupported(text: string, font: FontKey): { text: string; removed: boolean }`

- [ ] **Step 1: Testes:** `normalizeText('a   b\n\n\n\nc')` = `'a b\n\nc'`; `parseRuns('um **dois** três')` → 3 runs com o do meio `bold+accent`; `- item` vira `• item`; `layoutText` de frase longa em `width` 400 dá ≥ 2 linhas e nenhuma linha mede mais que 400 (medir com a mesma fonte); `\n` força quebra; URL de 120 caracteres sem espaço quebra por caractere; `fitLadder` escolhe o maior degrau que cabe (texto curto → degrau 0; médio → degrau intermediário); no menor degrau o texto que não cabe sai cortado no limite de palavra com `…` e `truncated[1] = true`; título com 6 linhas no menor degrau corta em 4 (`maxLines`); `"Ação, não é opção: ç ã õ é ü"` não remove nada nas 3 fontes; `"中文 ok"` remove os ideogramas (`removed: true`).
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar. **Step 4:** Rodar → PASS.
- [ ] **Step 5: Commit** `feat(render): quebra de linha medida e escada de tamanhos (E)`.

### Task 11: Templates `classico` e `tweet` → `renderSlideSvgs`

**Files:**
- Create: `packages/render/src/templates/{classico,tweet,common}.ts`, `src/emoji.ts`, `src/render.ts`
- Test: `packages/render/test/render.test.ts`, `packages/render/test/__snapshots__/*.svg`

**Interfaces:**
- Consumes: Tasks 9–10.
- Produces: `renderSlideSvgs(input: RenderInput): Promise<{ svgs: string[]; warnings: SlideWarning[] }>`; `emojiSvg(segment: string): string | null` (lê de `@twemoji/svg` via `createRequire`; nome = codepoints em hex com `-`, tentando com e sem `fe0f`).

- [ ] **Step 1: Testes** (`toMatchFileSnapshot('__snapshots__/<nome>.svg')`, `width="1080" height="1350"` no SVG): capa clássica curta; slide do meio com `**destaque**` (o SVG contém o hex do destaque); texto longo que desce a escada; texto que corta (`body_truncated` no slide certo); acentos; emoji (`'Bora 🚀 👍🏽 👨‍💻 🇧🇷 ❤️'`, sem `unsupported_chars`, Review Focus 4); URL comprida; tweet claro e escuro, com e sem verificado (selo só com `isVerified`); sem foto (iniciais no destaque); CTA no último (pílula no clássico; parágrafo final no tweet; `cta_truncated` além de 2 linhas); slide com título vazio usa só o texto; contador `3/8` e numeração `02`; mesmo input duas vezes → SVG idêntico.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar com as medidas exatas do "Layout" do spec (margens 96/112; capa título 120→64 passo 8, lh 1.05, texto 40→28 lh 1.3, "Arrasta →"; meio pares 80/44, 72/40, 64/36, 56/32, 48/30 em caixa de 900; tweet coluna 920, foto 96, nome 40/700, @ 34, escada 64→36 passo 4 lh 1.3, caixa 860); linhas prontas de `layoutText` como `div` com `white-space: pre`; foto como `data:image/png;base64` recortada em círculo pelo `borderRadius`. **Step 4:** Rodar → PASS; abrir 3 snapshots num navegador e conferir a olho (anotar no commit).
- [ ] **Step 5: Commit** `feat(render): templates clássico e tweet (E)`.

### Task 12: `svgToJpeg` e `jpegsToPdf`

**Files:**
- Create: `packages/render/src/raster.ts`, `src/pdf.ts`
- Test: `packages/render/test/raster.test.ts`

**Interfaces:**
- Produces: `svgToJpeg(svg: string): Promise<Uint8Array>`; `jpegsToPdf(jpegs: Uint8Array[]): Promise<Uint8Array>`; `avatarToPng(bytes: Uint8Array): Promise<Uint8Array | null>` (sharp 192×192 `cover` PNG; entrada inválida → `null`).

- [ ] **Step 1: Testes:** `sharp(await svgToJpeg(svg)).metadata()` → `format 'jpeg'`, `width 1080`, `height 1350`, `space 'srgb'`, `chromaSubsampling '4:4:4'`; `PDFDocument.load(await jpegsToPdf([a,b,c]))` → 3 páginas de 1080×1350; `avatarToPng(bytes de texto)` → `null`; um carrossel de 8 slides renderiza em < 10 s e o `process.memoryUsage().rss` não cresce mais que 150 MB durante o laço (medida de fumaça, `it.concurrent` não).
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar (`sharp.concurrency(1)`, `sharp.cache(false)` no módulo; `jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: '4:4:4' })`, `withMetadata({ icc: 'srgb' })`). **Step 4:** Rodar → PASS.
- [ ] **Step 5: Commit** `feat(render): JPEG 1080×1350 e PDF do documento (E)`.

### Task 13: Job `render_carousel`

**Files:**
- Create: `packages/jobs/src/render/content.ts` (cópia de `CarouselContent`/`DocumentContent` do core), `packages/jobs/src/render/brand.ts`, `packages/jobs/src/handlers/render-carousel.ts`
- Modify: `packages/jobs/package.json` (`@repo/render`), `queues.ts`, `boss.ts` (fila `{ ...retries, expireInSeconds: RENDER_EXPIRE_SECONDS, deadLetter: 'job_failed' }`, `localConcurrency: 1`), `enqueue.ts` (`enqueueRenderCarousel`, `createJobsPort`), `avatars.ts` (`AvatarStore.read(path)`), `test/fakes.ts` (`fakeAvatars.read`), `index.ts`
- Test: `packages/jobs/test/render-carousel.test.ts`

**Interfaces:**
- Consumes: `@repo/render` (Tasks 9–12); `CardMediaStore.put/remove`, `cardMediaPath`-style caminho, `JobDeps.cardMedia` (D).
- Produces:
  - `type RenderCarouselData = { jobId: string; companyId: string; cardId: string; template: CarouselTemplate }`
  - `renderCarousel(deps: JobDeps, data: RenderCarouselData): Promise<void>`
  - `enqueueRenderCarousel(deps: EnqueueDeps, a: { companyId: string; cardId: string; template: CarouselTemplate } & JobOrigin): Promise<{ jobId: string; existing: boolean }>` (grava `job.card_id`; violação de `job_render_carousel_active_key` → job ativo, `existing: true`)
  - `AvatarStore.read(path: string): Promise<Uint8Array | null>` (lê do bucket público `avatars`; erro → `null`)

- [ ] **Step 1: Testes** (`fakeCardMediaStore`, `fakeAvatars`, card criado por `adminSql` com `content.slides` de 3 slides):
  - `carrossel do Instagram`: 3 `put` em `{company}/{card}/render-{renderId}-01.jpg…03.jpg`, `image/jpeg`; 3 `card_media` `image` `ready`, `position` 0..2, 1080×1350, `render_id`; `carousel_render` com `template`, `style`, `content_hash = renderHash(...)`, `slide_count 3`, `slide_paths`, `warnings`; job `succeeded`, `progress 3`.
  - `documento do LinkedIn`: 3 JPEGs só no Storage (`slide_paths`) e **uma** `card_media` `document` `application/pdf` `position 0`; nenhuma `card_media` `image`.
  - `substitui`: segunda execução apaga o `carousel_render` anterior (as mídias dele somem por cascade e os caminhos entram na `card_media_trash`) e as `card_media` `image`/`document` subidas à mão (`render_id` nulo); vídeo do card não é tocado.
  - `upload falha no 3º`: `remove` recebe os 2 caminhos já subidos, handler relança, nada gravado no banco, render anterior intacto.
  - `card mudou` (Review Focus 5): formato `reel` ou slides vazios → `failed` `invalid_content`, sem `put`.
  - `foto`: `avatar_path` presente → `read` chamado e o SVG traz `data:image/png`; `read` → `null` → iniciais e job `succeeded`.
  - `dedupe` (Review Focus 2): `Promise.all` de duas `enqueueRenderCarousel` do mesmo card → mesmo `jobId`.
  - `dead letter` (Review Focus 1): card `publishing` com `publish_job_id = P`; `onJobFailed(deps, { jobId: R, companyId, cardId, template }, 'retries_exhausted: x')` → job R `failed`, card continua `publishing`.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar os passos 1–5 do "Job `render_carousel`" do spec, com o ajuste do documento acima; a transação apaga e grava; nada de `storeCardMedia` (ele grava linha por arquivo, fora de transação). **Step 4:** Rodar → PASS, e `boss.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(jobs): render_carousel desenha os slides do card (E)`.

### Task 14: Core e MCP do carrossel

**Files:**
- Create: `packages/core/src/actions/carousel.ts`, `packages/core/src/mcp/tools/carousel.ts`
- Modify: `packages/core/package.json` (`@repo/render` — só o subpath `/hash` é importado), `actions/deps.ts` (`JobsPort.enqueueRenderCarousel`), `index.ts`, `mcp/index.ts` (bloco E), `mcp/tools/pipeline.ts` (`get_pipeline_card` soma `render`), `mcp/prompts/{escrever_carrossel,escrever_post_linkedin,_regras}.md`, `apps/mcp/test/protocol.test.ts` (41→42, admin 42→43)
- Test: `packages/core/test/carousel.test.ts`, `packages/core/test/mcp-carousel.test.ts`

**Interfaces:**
- Consumes: `renderHash` (`@repo/render/hash`), `enqueueRenderCarousel` (Task 13) pelo port.
- Produces:
  - `JobsPort.enqueueRenderCarousel(a: { companyId: string; cardId: string; template: 'classico' | 'tweet' } & JobOrigin): Promise<{ jobId: string }>`
  - `renderCarousel(deps, ctx, a: { cardId: string; template?: 'classico' | 'tweet'; replace?: boolean }): Promise<{ jobId: string; slideCount: number; template: 'classico' | 'tweet' }>`
  - `getCarouselStyle(deps, ctx): Promise<CarouselStyleOut>` (sem linha = padrões `classico/branco/azul/inter`); `updateCarouselStyle(deps, ctx, patch: Partial<CarouselStyleOut>): Promise<CarouselStyleOut>`
  - `cardRenderInfo(tx: Tx, companyId: string, card: { id: string; content: unknown }): Promise<{ template; created_at; slide_count; stale: boolean; warnings: SlideWarning[] } | null>`
  - tool `render_carousel` (`card_id`, `template?`, `replace?`)

- [ ] **Step 1: Testes do core** (`renderCarousel`): card de outra company → `not_found`; `reel` → `invalid_format`; 0 slides, 21 slides no Instagram, 51 no documento, slide com título e texto vazios, título 201, texto 1201 → `invalid_content` com o caminho (`slides.2.body`); `publish_status` `scheduled`, `publishing`, `published` → `conflict`; card com 2 imagens subidas à mão e `replace` falso → `conflict` com detalhe `o card tem 2 imagens enviadas; gere com replace para substituir`; com `replace: true` passa; sem `template` usa o `default_template` da company; job ativo do card → mesmo `jobId`. `updateCarouselStyle` com `accent: 'dourado'` → `invalid_body`; upsert grava `updated_by`. `cardRenderInfo`: `stale` falso logo depois de gravar com o hash atual; verdadeiro depois de mudar um slide ou o `carousel_style`.
- [ ] **Step 2: Testes MCP:** `render_carousel` responde "Gerando 3 imagens (template clássico). Acompanhe com `get_job`; a pessoa vê e baixa as imagens no card do app." e nenhuma URL; `get_pipeline_card` traz `render` e o texto "slide 3: texto cortado, encurte o texto" quando há aviso; `protocol.test.ts` 42/43.
- [ ] **Step 3:** Rodar → FAIL. **Step 4:** Implementar (contagem de mídia à mão: `card_media` `ready` com `render_id is null` e `kind in ('image','document')`). Playbooks: medidas que cabem (título até ~60, texto até ~280 no clássico e ~400 no tweet), passo final "ofereça `render_carousel` (pergunte o template se a pessoa não tiver um padrão) e, se voltar aviso de corte, proponha encurtar o slide"; `_regras.md`: "o autor.ai desenha os slides por template; nunca gere ou peça imagem por IA". `gen:md`.
- [ ] **Step 5:** `pnpm --filter @repo/core test` e `pnpm --filter @repo/mcp test` → PASS. Conferir `pnpm --filter @repo/mcp build` e que `dist` do mcp não importa `@repo/render` fora do `/hash` (`grep -r "@repo/render" packages/core/dist apps/mcp/dist` só mostra `/hash`).
- [ ] **Step 6: Commit** `feat(core): render_carousel e visual do carrossel no core e no MCP (E)`.

### Task 15: API do carrossel e ligação dos workers

**Files:**
- Create: `apps/api/src/routes/carousel.ts`, `apps/api/src/preview-rate.ts`
- Modify: `apps/api/package.json` (`@repo/render`), `apps/api/src/app.ts`, `apps/api/src/server.ts` (nada novo além de garantir `connections`/`cardMedia` já passados; `JobDeps` do render usa `cardMedia`)
- Test: `apps/api/test/carousel.test.ts`

**Interfaces:**
- Consumes: `renderCarousel`, `updateCarouselStyle`, `getCarouselStyle` (Task 14); `renderSlideSvgs`, `svgToJpeg`, `avatarToPng` (render).
- Produces: `POST /v1/pipeline/:id/render` (`{ template?, replace? }` → 202 `{ jobId, slideCount, template }`), `PATCH /v1/carousel-style` (200 com o visual), `GET /v1/carousel-style/preview?template=&background=&accent=&font=` (`image/jpeg`, `Cache-Control: private, max-age=300`; 31ª no minuto do mesmo usuário → 429 `rate_limited`; valor fora da lista → 400 `invalid_body`); `createPreviewLimiter(limitPerMinute = 30, now = Date.now)`.

- [ ] **Step 1: Testes:** as três rotas (sucesso e erros traduzidos: 404, 409, 400); prévia devolve bytes que começam com `FF D8 FF` e `content-type: image/jpeg`, com nome/@ da conta `own` da rede do template (Instagram por padrão); limiter: 30 passam, a 31ª dá 429 e volta a passar depois de 60 s (relógio injetado).
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar (prévia: slide de exemplo fixo em PT-BR, foto pela URL pública do `avatars` com timeout curto; falha → iniciais). **Step 4:** Rodar → PASS.
- [ ] **Step 5: Commit** `feat(api): rotas do carrossel desenhado e prévia do visual (E)`.

# Marco 4 — Web

### Task 16: Painel "Perguntas do seu público"

**Files:**
- Create: `apps/web/src/components/library/AudienceQuestions.tsx`, `apps/web/src/lib/queries/audience.ts`
- Modify: `apps/web/src/components/library/DailyResearch.tsx` (layout em 2 colunas no desktop; `CreateCardDialog` aceita `{ title, research?, sourceResearchIdeaId? }` e um `onCreated(card)`), `apps/web/src/lib/queries/posts.ts` (`CardSourceInput` aceita `research` sem fonte, se a api já aceitar; senão `POST /v1/pipeline` sem fonte), `apps/web/package.json` se preciso
- Test: `apps/web/test/library/audience-questions.test.tsx`

**Interfaces:**
- Produces: `AudienceQuestions({ companyId, platform })`; `useAudienceQuestions(companyId, filter: 'open' | 'used' | 'dismissed' | 'praise')` (leitura PostgREST filtrando `company_id`; `praise` só no filtro Elogios), `useUpdateAudienceQuestion()`, `useCollectComments()`; Realtime em `job` (`collect_comments`) pelo `useActiveJobs` existente.

- [ ] **Step 1:** Ler `apps/web/node_modules/next/dist/docs/` (App Router, client components).
- [ ] **Step 2: Testes** (Supabase e api mockados, no padrão de `daily-research.test.tsx`): estados sem conexão ("Conecte o Instagram para ler os comentários" com link `/conectar/redes`), sem escopo ("Reconecte o Instagram e autorize os comentários"), conectado sem perguntas ("A primeira leitura sai às 3h — ou leia agora" e botão "Ler comentários agora" desabilitado com job ativo), rede `linkedin` ("Disponível só para Instagram"); linha com selo (Pergunta/Pedido/Objeção/Elogio), "12 menções · 48 curtidas · última em 22/10", expandir mostra trechos com link `/biblioteca/post/<id>`; "Criar card" abre o diálogo com título = pergunta e, depois de criado, chama `PATCH` com `status: 'used'` e o `cardId`; "Descartar" e "Reabrir"; rodapé "Última leitura: …".
- [ ] **Step 3:** `pnpm --filter web test test/library/audience-questions.test.tsx` → FAIL. **Step 4:** Implementar. **Step 5:** Rodar → PASS, e `test/library/daily-research.test.tsx` → PASS.
- [ ] **Step 6: Commit** `feat(web): perguntas do público na aba Pesquisa do dia (E)`.

### Task 17: Configurações → "Visual do carrossel"

**Files:**
- Create: `apps/web/src/components/settings/CarouselStyleForm.tsx`, `apps/web/src/lib/queries/carousel.ts`
- Modify: `apps/web/src/app/(app)/configuracoes/page.tsx` (depois de "Meu negócio"), `apps/web/package.json` (`@repo/render`)
- Test: `apps/web/test/settings/carousel-style.test.tsx`

**Interfaces:**
- Produces: `CarouselStyleForm()`; `useCarouselStyle(companyId)`, `useUpdateCarouselStyle()`; `previewUrl(style, template): string` (busca o JPEG com o JWT e vira `blob:` URL).
- Consumes: `BACKGROUNDS`, `ACCENTS`, `FONTS`, `renderHash` de `@repo/render/hash` (Task 9).

- [ ] **Step 1: Testes:** 4 amostras de fundo, 8 de destaque, 3 fontes (cada uma com `font-family` dela), template Clássico/Tweet; mudar uma opção pede a prévia uma vez depois de 400 ms (timers falsos) com os parâmetros na query; "Salvar" faz `PATCH /v1/carousel-style` com o patch; sem linha no banco mostra os padrões.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar. **Step 4:** Rodar → PASS.
- [ ] **Step 5: Commit** `feat(web): Visual do carrossel em Configurações (E)`.

### Task 18: Seção "Imagens" no editor do card

**Files:**
- Create: `apps/web/src/components/pipeline/RenderSection.tsx`, `apps/web/src/components/pipeline/SlideLightbox.tsx`
- Modify: `apps/web/src/components/pipeline/CardEditor.tsx` (logo depois de `CarouselFields`/`DocumentFields`, só `carousel` do Instagram e `document` do LinkedIn), `apps/web/src/lib/queries/carousel.ts` (`useCardRender`, `useRenderCarousel`), `MediaSection` invalidado quando o render termina
- Test: `apps/web/test/pipeline/render-section.test.tsx`

**Interfaces:**
- Produces: `RenderSection({ companyId, cardId, platform, format, content, publishStatus, manualMediaCount })`; `useCardRender(companyId, cardId)` (lê `carousel_render` + Realtime em `carousel_render` e `job` da company); `useRenderCarousel()` (`POST /v1/pipeline/:id/render`).

- [ ] **Step 1: Testes:** botão "Gerar imagens" (e "Gerar de novo" com render); desabilitado com explicação sem slides, sem card salvo e com `publish_status` `scheduled`/`publishing`; com mídia à mão abre a confirmação "Isto substitui as 2 imagens do card" e envia `replace: true`; job ativo mostra "Gerando 3/8…", job `failed` mostra o erro; grade de miniaturas 4:5 a partir de `slide_paths` (URL assinada com o JWT); clique abre o lightbox com ← →; "Baixar" por imagem; "Baixar PDF" no documento; selo "Desatualizadas: o texto mudou depois de gerar" quando `renderHash` do conteúdo + visual atuais difere do `content_hash`; avisos por slide ("Slide 3: texto cortado") com link que rola até o slide no editor.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar. **Step 4:** Rodar → PASS, e `test/pipeline/media-section.test.tsx` → PASS.
- [ ] **Step 5: Commit** `feat(web): Gerar imagens no editor do carrossel e do documento (E)`.

# Marco 5 — Seed, E2E, deploy e documentação

### Task 19: Seed e E2E

**Files:**
- Modify: `apps/web/e2e/seed.ts` (4 perguntas, uma de cada tipo; um `carousel_render` com 2 mídias de exemplo num card de carrossel; os objetos de Storage de exemplo **não** são subidos — a grade aceita miniatura que falha), um spec E2E novo `apps/web/e2e/carrossel.spec.ts`
- Test: o próprio E2E

- [ ] **Step 1:** E2E: abrir um card de carrossel com slides do seed, clicar "Gerar imagens" → estado "na fila" (sem workers); aba Pesquisa do dia mostra as perguntas do seed e "Descartar" tira a linha das Abertas.
- [ ] **Step 2:** `pnpm build && pnpm --filter web e2e e2e/carrossel.spec.ts` → PASS (stack local, portas livres; se 3000/8787 estiverem ocupadas por outra sessão, avisar o coordenador em vez de matar processo).
- [ ] **Step 3: Commit** `test(web): seed e E2E de perguntas do público e Gerar imagens (E)`.

### Task 20: Imagem Docker linux/amd64, CLAUDE.md e verificação final

**Files:**
- Modify: `CLAUDE.md` (as trocas e a seção do fim do spec, texto exato), `deploy/workers/Dockerfile` só se o teste abaixo falhar
- Create: `packages/render/scripts/smoke.mjs` (renderiza 2 slides e grava `/tmp/smoke-01.jpg`, imprime metadados)

- [ ] **Step 1:** `docker build --platform linux/amd64 -f deploy/workers/Dockerfile -t autor-ai-api:e-smoke .` → build ok; `docker run --rm --platform linux/amd64 autor-ai-api:e-smoke node packages/render/scripts/smoke.mjs` imprime `jpeg 1080 1350`; `docker run ... ls node_modules/.pnpm | grep sharp-linux-x64` mostra `@img/sharp-linux-x64`. Se o sharp não carregar, ajustar o Dockerfile (ex.: `pnpm install --config.supported-architectures...`) e repetir. Apagar a imagem no fim (`docker rmi`).
- [ ] **Step 2:** `CLAUDE.md`: "não gera vídeo nem imagem" → "não gera vídeo nem imagem com IA; slides por template (os slides de carrossel e documento saem de um layout fixo com a marca da pessoa, em `packages/render`)"; regra "IA é Gemini": "Nunca gera roteiro." → "Nunca gera roteiro nem imagem."; linha `packages/render/` na tabela de Arquitetura; seção "Perguntas do público" e "Carrossel desenhado" depois da pesquisa do dia; em "Pendente antes de produção", `supabase db push` de `20261024000500` e `20261024000501` antes do merge e a conferência do `@img/sharp-linux-x64` no log do `fly deploy`.
- [ ] **Step 3:** `git fetch origin && git rebase origin/main` se a `main` andou (resolver nos blocos de E; reaplicar migrations novas de outros só se o coordenador mandar).
- [ ] **Step 4:** `pnpm build && pnpm typecheck && pnpm test` → tudo verde (anotar contagens; reexecutar sozinho arquivo que der timeout antes de tratar como regressão; `drift.test` com só objetos de C2 é aceitável).
- [ ] **Step 5: Commit** `docs: perguntas do público e carrossel desenhado no CLAUDE.md (E)` (inclui o smoke script).

---

## Perguntas ao coordenador

1. **`comments_count` no `MEDIA_FIELDS` de D** (uma linha fora do bloco E, mais `IgMedia.commentsCount`): ok? Alternativa sem tocar D: ler `comments_count` com um `request` por mídia (até 100 chamadas a mais por conta por dia).
2. **Documento do LinkedIn:** só o PDF vira `card_media` (a regra de D recusa imagem no documento); miniaturas por `carousel_render.slide_paths`. Ok, ou prefere mudar a regra de D?
3. **`permission` na leitura** (escopo de comentários retirado): proponho `reportConnectionFailure` + job `failed` `missing_scope`. Ok?
4. **Fontes TTF commitadas** no repo (~1,5–2 MB, OFL) em vez de baixar no build. Ok?

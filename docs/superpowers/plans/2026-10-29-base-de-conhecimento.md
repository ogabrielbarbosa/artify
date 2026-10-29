# Base de conhecimento — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a pessoa guarda artigos, PDFs e páginas (por link ou enviando o PDF) numa base por company, lida uma vez, e o assistente busca e lê pelo MCP.

**Architecture:** tabela `knowledge_item` + bucket privado `knowledge-files`. O `core` cria o item (como `app_user`) e enfileira `collect_knowledge` pelo `JobsPort`; o worker baixa (com proteção contra SSRF), guarda o arquivo, extrai o texto (`unpdf` / HTML), pede metadados ao Gemini e grava o embedding. Busca por `search_knowledge` (SQL, `security invoker`). Apagar joga o arquivo numa lixeira que a rotina `card_media_cleanup` esvazia.

**Tech Stack:** Supabase (Postgres, pgvector, Storage), Drizzle, pg-boss, Gemini (`ai.structured`, `ai.embed`), `unpdf`, Hono, Next.js 16, vitest.

**Spec:** `docs/superpowers/specs/2026-10-29-base-de-conhecimento-design.md`

## Global Constraints

- Node 22, pnpm 10; testes na stack local (`pnpm exec supabase start`), nunca na nuvem.
- Rede externa e Gemini nunca são chamados em teste: fakes e fixtures.
- `core` não importa `@repo/integrations` nem `@repo/jobs`; só `packages/jobs` escreve com conexão privilegiada.
- Policies: select `to authenticated, app_user`; escrita `to app_user`; usam `public.current_profile_id()` / `current_company_ids()`.
- Teto do arquivo: **50 MB** (`KNOWLEDGE_MAX_BYTES = 50 * 1024 * 1024`). Download: timeout **60 s**, no máximo **5** redirects.
- `content` até **1 000 000** caracteres (acima corta e `content_truncated = true`); `abstract` gerado ≤ **1 500**; PDF com menos de **200** caracteres de texto → `no_text = true`.
- HTML para o Gemini: os primeiros **30 000** caracteres. Leitura pelo MCP: fatia padrão **20 000**, máximo **50 000**.
- Códigos de `error`: `login_required`, `not_found`, `too_large`, `unsupported_type`, `download_failed`, `duplicate`, `extract_failed`, `blocked_url`.
- Upload sem conclusão há mais de **24 h** é apagado pela rotina de limpeza.
- Textos de interface em pt-BR; nomes de tool em inglês `snake_case`.

## Review Focus

1. **SSRF:** link para `localhost`, `127.0.0.1`, `10.x`, `169.254.169.254`, IPv6 local ou um host público que redireciona para um desses → `failed`/`blocked_url`, sem requisição ao IP interno (teste no Task 2).
2. **Link que expira ou pede login:** URL assinada vencida (403 com XML da S3/CloudFront) e página de login HTML 200 → `login_required` com a dica do "Enviar PDF", nunca um item `ready` com o texto da página de login (testes no Task 2 e Task 3).
3. **Arquivo enorme sem `content-length`:** o download aborta ao passar de 50 MB lendo o stream, sem carregar tudo em memória (teste no Task 2).
4. **Mesmo PDF duas vezes** (outra URL assinada do mesmo arquivo) → o segundo fica `failed`/`duplicate` com `duplicate_of_id`, e o objeto novo é apagado (teste no Task 3).
5. **Gemini falha ou devolve lixo** depois do download: item `failed`/`extract_failed`; job fecha `failed`; o arquivo guardado continua apagável (teste no Task 3).

---

### Task 1: Banco (migration, Drizzle e testes de tenancy)

**Files:**
- Create: `supabase/migrations/20261029000100_base_de_conhecimento.sql`
- Modify: `packages/db/src/schema/domain.ts` (`jobKinds` ganha `'collect_knowledge'`; tabelas `knowledgeItem`, `knowledgeFileTrash`)
- Test: `packages/db/test/knowledge.test.ts`

**Interfaces:**
- Produces: `schema.knowledgeItem` (colunas em camelCase das da spec), `schema.knowledgeFileTrash` (`path`, `purgeAfter`); SQL `public.search_knowledge(p_company uuid, p_embedding extensions.vector, p_limit int) returns table(item_id uuid, similarity float8)`; constraint `job_kind_check` com `collect_knowledge`; bucket `knowledge-files`.

Conteúdo da migration (decisões que o teste confere):
- `knowledge_item` com as colunas da spec. Checks: `input in ('url','upload')`; `status in ('processing','ready','failed')`; `kind in ('pdf','html')`; `input = 'upload' or url is not null`. FK `company_id → company on delete cascade`, `job_id → job on delete set null`, `duplicate_of_id → knowledge_item on delete set null`, `created_by → profile on delete set null`.
- Índices: `(company_id, created_at desc)`; único parcial `(company_id, content_sha256) where status = 'ready'`; HNSW `embedding vector_cosine_ops` (mesmo molde do `post_analysis`).
- Grants: `revoke all … from anon, authenticated, app_user`; `grant select to authenticated, app_user`; `grant insert (id, company_id, input, url, file_path, origin, origin_detail, created_by), delete to app_user`. Nada de `update` para `app_user`.
- RLS: select por `company_id = any(current_company_ids())` `to authenticated, app_user`; insert `with check` (mesma condição, `status = 'processing'`, `created_by = current_profile_id()`) `to app_user`; delete mesma condição `to app_user`.
- `knowledge_file_trash (path text primary key, purge_after timestamptz not null default now() + interval '2 hours')`, RLS ligada sem policies. Trigger `after delete on knowledge_item` (`security definer`, `search_path = ''`) insere `old.file_path` quando não nulo (`on conflict do update set purge_after = greatest(...)`).
- `search_knowledge` `security invoker`, `stable`: `where company_id = p_company and status = 'ready' and embedding is not null order by embedding <=> p_embedding limit p_limit`, `similarity = 1 - distância`. `revoke all … from public, anon`; `grant execute to authenticated, app_user`.
- `job_kind_check` recriado com todos os kinds atuais + `collect_knowledge` (copie a lista da última migration que o recriou).
- Bucket: `insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('knowledge-files', 'knowledge-files', false, 52428800, array['application/pdf','text/html'])` (molde do `carousel-photos` na `20261026000100`).

- [ ] **Step 1: Escrever o teste falhando** `packages/db/test/knowledge.test.ts` (molde de `packages/db/test/tenancy.test.ts`):
  - `app_user` da company A insere item `input='url'` e lê; o usuário da company B não vê (`select` vazio) e não apaga (0 linhas).
  - `app_user` não consegue `update knowledge_item set status='ready'` (erro 42501).
  - Insert com `status = 'ready'` pelo `app_user` falha (policy).
  - Dois itens `ready` com o mesmo `content_sha256` na mesma company (via `adminSql`) → erro de unicidade; em companies diferentes → ok.
  - Apagar item com `file_path` insere a linha em `knowledge_file_trash`.
  - `search_knowledge` como usuário de A não devolve item de B, e ordena por similaridade (dois vetores: `[1,0,…]` e `[0,1,…]`).
  - `insert into job (kind) values ('collect_knowledge')` via `adminSql` passa.
- [ ] **Step 2:** `pnpm exec supabase db reset && pnpm --filter @repo/db test test/knowledge.test.ts` → FAIL (tabela não existe).
- [ ] **Step 3:** Escrever a migration e o Drizzle.
- [ ] **Step 4:** `pnpm exec supabase db reset && pnpm --filter @repo/db test test/knowledge.test.ts` → PASS; `pnpm --filter @repo/db test` e `pnpm --filter web gen:types` (atualiza `apps/web/src/lib/database.types.ts`).
- [ ] **Step 5: Commit** `feat(db): knowledge_item, lixeira de arquivos e search_knowledge`.

### Task 2: Integrações (download seguro e extração)

**Files:**
- Create: `packages/integrations/src/documents/download.ts`, `packages/integrations/src/documents/pdf.ts`, `packages/integrations/src/documents/html.ts`, `packages/integrations/src/documents/index.ts`
- Modify: `packages/integrations/src/index.ts` (exporta `documents`), `packages/integrations/package.json` (dep `unpdf`)
- Create fixtures: `packages/integrations/fixtures/documents/artigo.pdf` (PDF pequeno com texto, gerado com `pdf-lib` num script ou copiado de um artigo aberto), `scanned.pdf` (só imagem), `scielo-artigo.html` (página de artigo com metas `citation_*`), `cafe-login.html` (formulário com `type="password"`), `s3-expired.xml`
- Test: `packages/integrations/test/documents.test.ts`

**Interfaces:**
- Produces:
  - `type DownloadedDocument = { kind: 'pdf' | 'html'; bytes: Uint8Array; mime: 'application/pdf' | 'text/html'; finalUrl: string }`
  - `class DocumentError extends Error { code: 'login_required' | 'not_found' | 'too_large' | 'unsupported_type' | 'download_failed' | 'blocked_url' }`
  - `downloadDocument(url: string, o?: { maxBytes?: number; timeoutMs?: number; fetch?: typeof fetch; lookup?: (host: string) => Promise<string[]> }): Promise<DownloadedDocument>`
  - `extractPdfText(bytes: Uint8Array): Promise<{ text: string; pages: number }>`
  - `extractHtml(html: string, url: string): { title: string | null; text: string; meta: Record<string, string[]>; looksLikeLogin: boolean }`
  - `isPrivateAddress(ip: string): boolean`

Regras do `downloadDocument`:
- Só `http:`/`https:`; para cada salto, resolve o host (`lookup`, padrão `dns.promises.lookup(host, { all: true })`) e recusa se **qualquer** endereço é privado (`isPrivateAddress`: 127/8, 10/8, 172.16/12, 192.168/16, 169.254/16, 100.64/10, 0/8, `::1`, `fc00::/7`, `fe80::/10`, IPv4 mapeado em IPv6) → `blocked_url`.
- `redirect: 'manual'`, segue `location` até 5 vezes, revalidando cada salto.
- 401/403 → `login_required`; 404/410 → `not_found`; outro não-2xx → `download_failed`; timeout → `download_failed`.
- Lê o corpo em stream e aborta ao passar de `maxBytes` → `too_large` (também se `content-length` já passa).
- Tipo: começa com `%PDF-` ou `content-type` PDF → `pdf`; `text/html` (ou `<html`/`<!doctype html` no início) → `html`; outro → `unsupported_type`.
- HTML com `extractHtml(...).looksLikeLogin` → `login_required`.

`extractHtml`: remove `script, style, noscript, nav, header, footer, aside, form` com regex (sem dependência nova); `title` de `citation_title` → `og:title` → `<title>`; `meta` junta `citation_*`, `og:*`, `description`, `dc.*` (nome em minúsculas → lista de valores, decodificando entidades); texto de `<article>` ou `<main>`, senão `<body>`, com espaços colapsados e quebras de parágrafo preservadas. `looksLikeLogin` = existe `<input … type="password"` **ou** o título bate em `/\b(log ?in|sign ?in|entrar|acesso cafe|shibboleth)\b/i` e o texto tem menos de 2 000 caracteres.

- [ ] **Step 1: Testes falhando** `documents.test.ts` (fetch e lookup falsos):
  - `downloadDocument('http://localhost/x')` e `('http://169.254.169.254/latest')` → `blocked_url`, e o fetch falso **não** é chamado.
  - Host público que responde 302 para `http://10.0.0.5/` → `blocked_url` no segundo salto.
  - 403 com `s3-expired.xml` → `login_required`; 404 → `not_found`.
  - Corpo de 51 MB em stream sem `content-length` (`maxBytes` padrão) → `too_large`; com `maxBytes: 1000` e 2 000 bytes → `too_large`.
  - `artigo.pdf` → `kind: 'pdf'`; `scielo-artigo.html` → `kind: 'html'`; `cafe-login.html` (200) → `login_required`; `image/png` → `unsupported_type`.
  - `extractPdfText(artigo.pdf)` contém uma frase conhecida do fixture; `extractPdfText(scanned.pdf).text.length < 200`.
  - `extractHtml(scielo-artigo.html)` devolve o `citation_title`, `meta.citation_author` com 2+ autores, texto sem conteúdo de `<script>`.
  - `isPrivateAddress('::ffff:127.0.0.1') === true`, `isPrivateAddress('8.8.8.8') === false`.
- [ ] **Step 2:** `pnpm --filter @repo/integrations test test/documents.test.ts` → FAIL.
- [ ] **Step 3:** `pnpm --filter @repo/integrations add unpdf` e implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm --filter @repo/integrations typecheck`.
- [ ] **Step 5: Commit** `feat(integrations): download seguro de documentos e extração de PDF/HTML`.

### Task 3: Worker `collect_knowledge`, enqueue e limpeza

**Files:**
- Create: `packages/jobs/src/handlers/collect-knowledge.ts`, `packages/jobs/src/knowledge/prompts/metadata.md` (prompt), `packages/jobs/src/knowledge/metadata.ts` (schema Zod + chamada)
- Modify: `packages/jobs/src/queues.ts` (`collect_knowledge`), `packages/jobs/src/boss.ts` (`JOB_QUEUES` + `boss.work`, `localConcurrency: 2`; na rotina `card_media_cleanup` chama também `cleanupKnowledgeFiles`), `packages/jobs/src/deps.ts` (`knowledgeFiles?: CardMediaStore`; `documents?: DocumentsPort` para injetar o download nos testes), `packages/jobs/src/enqueue.ts` (`enqueueCollectKnowledge` + `createJobsPort`), `packages/jobs/src/config.ts` (constantes da Global Constraints), `packages/jobs/src/index.ts` (exports)
- Create: `packages/jobs/src/handlers/knowledge-cleanup.ts`
- Test: `packages/jobs/test/collect-knowledge.test.ts`, `packages/jobs/test/knowledge-cleanup.test.ts`

**Interfaces:**
- Consumes: `downloadDocument`, `extractPdfText`, `extractHtml`, `DocumentError` (Task 2); `schema.knowledgeItem` (Task 1); `ai.structured`, `ai.embed`.
- Produces:
  - `type CollectKnowledgeData = { companyId: string; jobId: string; itemId: string }`
  - `enqueueCollectKnowledge(deps: EnqueueDeps, a: { companyId: string; itemId: string } & JobOrigin): Promise<{ jobId: string }>`: na mesma transação insere o `job`, faz `update knowledge_item set job_id = … where id = itemId and company_id = companyId and status = 'processing'` (0 linhas → lança) e envia.
  - `createJobsPort(...)` ganha `enqueueCollectKnowledge`.
  - `collectKnowledge(deps: JobDeps, data: CollectKnowledgeData): Promise<void>`
  - `cleanupKnowledgeFiles(deps: Pick<JobDeps, 'sql' | 'knowledgeFiles' | 'now'>, scope?: { companyIds?: string[] }): Promise<{ removed: number; staleUploads: number }>`
  - `type DocumentsPort = { download: typeof downloadDocument; pdfText: typeof extractPdfText; html: typeof extractHtml }` (padrão: as reais).

Fluxo do `collectKnowledge` (único ponto que não é óbvio pela spec):
1. `isCanceled` → sai. Lê o item; se não está `processing`, sai (retry depois de concluído).
2. `markJobRunning`.
3. Bytes: `input='url'` → `documents.download(url, { maxBytes: KNOWLEDGE_MAX_BYTES })`, depois `knowledgeFiles.put(<company>/<id>.<pdf|html>, bytes, mime)` e grava `file_path`, `file_bytes`; `input='upload'` → lê de `knowledgeFiles.open(file_path)`, confere `%PDF-` (senão `unsupported_type`).
4. `sha256`; existe outro `ready` com o mesmo hash na company → item `failed`/`duplicate` com `duplicate_of_id`, `knowledgeFiles.remove([file_path])`, `file_path = null`, `failJob(jobId, 'duplicate')`, sai.
5. Texto: PDF → `pdfText`; `< 200` caracteres → `no_text = true`. HTML → `html(...)`.
6. Metadados: `extractMetadata(ai, input)` em `knowledge/metadata.ts` → `ai.structured` com o schema `{ title: string, authors: string[], year: int|null, venue: string|null, doi: string|null, abstract: string|null }`; PDF vai como `media: [{ path: <tmp>, mimeType: 'application/pdf' }]` (grava em `deps.tmpDir` e apaga no `finally`); HTML vai como texto (metas + 30 000 caracteres). `abstract` cortado em 1 500.
7. `embedding = ai.embed(title + '\n\n' + (abstract ?? text.slice(0, 1500)))`.
8. Grava `ready`, `kind`, metadados, `content` (cortado em 1 000 000, `content_chars`, `content_truncated`), `content_sha256`, `embedding`, `processed_at`; `finishJob`. Se a unique parcial estourar (corrida), trata como duplicata (passo 4).
9. `DocumentError` → item `failed` com `error = code`, `failJob(jobId, code)`, **sem lançar** (definitivo). Outro erro no passo 6–7 → item `failed`/`extract_failed`, `failJob`, sem lançar. Erro de Storage → lança (retry do pg-boss).

`cleanupKnowledgeFiles`: esvazia `knowledge_file_trash` com `purge_after <= now()` em lotes de 100 (molde de `cleanupCardMedia`) e apaga itens `input='upload'`, `status='processing'`, `job_id is null`, com mais de 24 h (o trigger joga o arquivo na lixeira).

- [ ] **Step 1: Testes falhando** `collect-knowledge.test.ts` (stack local, `DocumentsPort`, `ai` e `knowledgeFiles` falsos; molde de `test/analyze-url.test.ts` e `test/fakes.ts`):
  - PDF por link → item `ready`, `kind 'pdf'`, título/autores do fake de IA, `content` com o texto, `embedding` não nulo, objeto gravado em `<company>/<id>.pdf`, job `succeeded`.
  - HTML por link → `kind 'html'`, objeto `.html`.
  - Download lança `DocumentError('login_required')` → item `failed`/`login_required`, job `failed`, nada no Storage, a função **não** lança.
  - Mesmo PDF numa segunda URL → segundo item `failed`/`duplicate`, `duplicate_of_id` = primeiro, objeto do segundo removido.
  - PDF sem texto → `ready`, `no_text = true`.
  - `ai.structured` lança → `failed`/`extract_failed`, job `failed`.
  - Upload: item `input='upload'` com o objeto já no Storage falso → `ready`; objeto que não é PDF → `failed`/`unsupported_type`.
  - Job cancelado antes → item continua `processing`, nada gravado.
  - `enqueueCollectKnowledge` grava `job_id` no item e uma linha `job` `collect_knowledge` com a origem.
  - `knowledge-cleanup.test.ts`: lixeira vencida é removida do Storage falso e da tabela; upload abandonado de 25 h é apagado, o de 1 h não.
- [ ] **Step 2:** `pnpm --filter @repo/jobs test test/collect-knowledge.test.ts test/knowledge-cleanup.test.ts` → FAIL.
- [ ] **Step 3:** Implementar e registrar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm --filter @repo/jobs test test/boss.test.ts test/enqueue.test.ts test/cancel.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(jobs): collect_knowledge lê o link ou o PDF uma vez e guarda na base`.

### Task 4: Core (ações da base)

**Files:**
- Create: `packages/core/src/actions/knowledge.ts`
- Modify: `packages/core/src/actions/deps.ts` (`JobsPort.enqueueCollectKnowledge`; `KnowledgeFilesPort = CardMediaPort & { createDownloadUrl(path: string, ttlSeconds: number): Promise<string> }`; `ActionDeps.knowledgeFiles?: KnowledgeFilesPort`), `packages/core/src/actions/jobs.ts` (`CANCELABLE_JOB_KINDS` + `collect_knowledge`), `packages/jobs/src/cancel.ts` (a fila do kind entra no cancelamento, como as outras), `packages/core/src/index.ts` (exports)
- Test: `packages/core/test/knowledge.test.ts`

**Interfaces:**
- Consumes: `JobsPort.enqueueCollectKnowledge` (Task 3); `search_knowledge` (Task 1).
- Produces (todas `(deps: ActionDeps, ctx: RequestContext, a)`):
  - `addKnowledgeLink(a: { url: string }): Promise<{ item: KnowledgeListItem; jobId: string }>`: `url` aparada, `new URL` válida, `http`/`https`, até 4 000 caracteres, senão `invalid_url`.
  - `createKnowledgeUpload(a: { filename: string; bytes: number }): Promise<{ item: KnowledgeListItem; uploadUrl: string }>`: `bytes` 1..50 MB e `filename` termina em `.pdf` (senão `invalid_args`); sem `knowledgeFiles` → `not_configured`; `file_path = <company>/<id>.pdf`; falha ao assinar → apaga a linha (molde de `createCarouselPhoto`).
  - `completeKnowledgeUpload(a: { id: string }): Promise<{ jobId: string }>`: item `input='upload'`, `processing` e sem `job_id` (senão `not_found` / `conflict`); `stat` ausente → `not_found`; `mime !== 'application/pdf'` ou acima de 50 MB → apaga item e objeto, `invalid_content`.
  - `listKnowledge(a: { status?: 'processing'|'ready'|'failed'; limit?: number; offset?: number }): Promise<{ items: KnowledgeListItem[]; total: number }>` (limite padrão 50, máx. 200; ordem `created_at desc`).
  - `getKnowledgeItem(a: { id: string; offset?: number; limit?: number }): Promise<KnowledgeListItem & { content: string | null; offset: number; next_offset: number | null; content_chars: number | null; content_truncated: boolean }>`
  - `searchKnowledge(a: { query: string; limit?: number }): Promise<(KnowledgeListItem & { similarity: number })[]>`: sem `deps.ai` → `not_configured`; `query` vazia → `invalid_body`; limite padrão 8, máx. 20; confere 1 536 dimensões (molde de `searchPosts`).
  - `deleteKnowledgeItem(a: { id: string }): Promise<void>` (o trigger do Task 1 cuida do arquivo).
  - `knowledgeFileUrl(a: { id: string }): Promise<{ url: string }>`: assinada por 600 s; sem arquivo → `not_found`; sem port → `not_configured`.
  - `type KnowledgeListItem = { id; input; url; status; error; duplicate_of_id; kind; title; authors; year; venue; doi; abstract; no_text; file_bytes; created_at; processed_at }` (snake_case, `created_at`/`processed_at` em ISO de SP via `toSaoPauloIso`).

- [ ] **Step 1: Testes falhando** `packages/core/test/knowledge.test.ts` (molde de `carousel-photos.test.ts`, `jobs` falso que registra chamadas e grava `job_id` via `adminSql`):
  - `addKnowledgeLink` com `ftp://x` / `não é url` → `invalid_url`; com URL válida cria item `processing`, `origin 'web'`, chama `enqueueCollectKnowledge` com `itemId`.
  - `createKnowledgeUpload` com 60 MB → `invalid_args`; `foo.docx` → `invalid_args`; sem port → `not_configured`; ok devolve `uploadUrl` com `<company>/<id>.pdf`.
  - `completeKnowledgeUpload` sem objeto → `not_found`; objeto `image/png` → `invalid_content` e item apagado; ok → enfileira; segunda chamada → `conflict`.
  - `listKnowledge` de outra company não vê; `getKnowledgeItem` fatia `content` (offset 0, limit 10 → 10 caracteres e `next_offset: 10`; último pedaço → `next_offset: null`; limit 99 999 → limitado a 50 000).
  - `searchKnowledge` sem `ai` → `not_configured`; com `ai` falso devolve o item `ready` mais parecido primeiro e ignora `processing`.
  - `deleteKnowledgeItem` de outra company → `not_found`.
- [ ] **Step 2:** `pnpm --filter @repo/core test test/knowledge.test.ts` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm --filter @repo/core typecheck`.
- [ ] **Step 5: Commit** `feat(core): ações da base de conhecimento`.

### Task 5: MCP (tools, workspace e playbooks)

**Files:**
- Create: `packages/core/src/mcp/tools/knowledge.ts`
- Modify: `packages/core/src/mcp/index.ts` (`TOOLS`), `packages/core/src/actions/workspace.ts` + a tool `get_workspace` (`knowledge: { ready: number; processing: number }`), `packages/core/src/mcp/prompts/_regras.md` (regra geral de uso da base), `gerar_ideias.md`, `desenvolver_ideia.md`, `escrever_roteiro_reel.md`, `escrever_carrossel.md`, `escrever_post_linkedin.md`; regenerar `markdown.generated.ts` (o script que já o gera; veja o `package.json` do core)
- Test: `packages/core/test/mcp/knowledge.test.ts`

**Interfaces:**
- Consumes: ações do Task 4.
- Produces: tools `add_knowledge_link` (`collects: true`), `list_knowledge` (read-only), `search_knowledge` (read-only), `get_knowledge_item` (read-only; entrada `id`, `offset?`, `limit?`), `delete_knowledge_item` (`destructiveHint: true`; descrição pede confirmar com a pessoa). Saídas em snake_case com `KnowledgeListItem`.

Texto que entra nos playbooks (passo logo depois de "0. Leia o perfil"), exato:

> **Base de conhecimento.** Se `get_workspace.knowledge.ready` > 0, rode `search_knowledge` com o tema. Quando um item servir, leia o trecho com `get_knowledge_item` e cite o estudo pelo título e ano. Nunca invente número, estudo ou citação que não esteja no texto.

Na descrição do `add_knowledge_link`: "Guarda um artigo, PDF ou página na base da pessoa, lendo uma vez. Link que pede login (CAPES/CAFe, editora) falha com `login_required`: peça para a pessoa baixar o PDF e usar Enviar PDF no app."

- [ ] **Step 1: Testes falhando** `packages/core/test/mcp/knowledge.test.ts` (com `makeCaller` de `helpers.ts`): cada tool valida a saída; `add_knowledge_link` enfileira; `search_knowledge` sem ai → erro `not_configured` com `isError`; `get_knowledge_item` de outra company → `not_found`; `get_workspace` traz `knowledge.ready`.
- [ ] **Step 2:** `pnpm --filter @repo/core test test/mcp/knowledge.test.ts` → FAIL.
- [ ] **Step 3:** Implementar, editar os prompts e regenerar o markdown.
- [ ] **Step 4:** `pnpm --filter @repo/core test` → PASS (inclui o teste que confere a lista de tools e os playbooks).
- [ ] **Step 5: Commit** `feat(mcp): tools da base de conhecimento e playbooks consultam a base`.

### Task 6: API e ligação no servidor

**Files:**
- Create: `apps/api/src/routes/knowledge.ts`
- Modify: `apps/api/src/app.ts` (`AppDeps.knowledgeFiles?`, entra no `ActionDeps`, `app.route('/v1', knowledgeRoutes(actions))`), `apps/api/src/server.ts` (`createCardMediaStore({ …, bucket: 'knowledge-files' })` quando há service role; passa como `knowledgeFiles` no app e no `JobDeps`), `apps/mcp/src/*` onde o `JobsPort` é montado (nada a mudar além do tipo, conferir com o typecheck)
- Test: `apps/api/test/knowledge.test.ts`

**Interfaces:**
- Consumes: ações do Task 4; `createJobsPort` do Task 3.
- Produces: `POST /v1/knowledge` `{ url }` → 201 `{ item, jobId }`; `POST /v1/knowledge/upload` `{ filename, bytes }` → 201 `{ item, uploadUrl }`; `POST /v1/knowledge/:id/complete` → 200 `{ jobId }`; `DELETE /v1/knowledge/:id` → 204; `GET /v1/knowledge/:id/file` → 200 `{ url }`.

- [ ] **Step 1: Teste falhando** (molde dos testes de rota existentes em `apps/api/test/`): corpo inválido → 400 `invalid_body`; `POST /v1/knowledge` com URL → 201; upload sem port → 503 `not_configured`; delete de outra company → 404.
- [ ] **Step 2:** `pnpm --filter @repo/api test test/knowledge.test.ts` → FAIL.
- [ ] **Step 3:** Implementar rotas e ligações.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm typecheck` → sem erros.
- [ ] **Step 5: Commit** `feat(api): rotas da base de conhecimento e bucket knowledge-files`.

### Task 7: Web (seção na aba Inspiração)

**Files:**
- Create: `apps/web/src/components/connections/KnowledgeSection.tsx`, `apps/web/src/lib/queries/knowledge.ts`
- Modify: `apps/web/src/app/(app)/conexoes/inspiracao/page.tsx` (renderiza `<KnowledgeSection activeJobs={jobs} />` abaixo da `RivalsSection`)
- Test: `apps/web/src/components/connections/KnowledgeSection.test.tsx`

**Interfaces:**
- Consumes: rotas do Task 6; `knowledge_item` pelo Supabase (lista filtrada por `company_id`, sem `content`/`embedding`).
- Produces: `useKnowledge(companyId)`, `useAddKnowledgeLink()`, `useUploadKnowledgePdf()` (POST upload → PUT com progresso, reaproveitando o helper de PUT de `lib/queries/card-media.ts` → complete), `useDeleteKnowledge()`, `openKnowledgeFile(id)`.

Copys (exatas):
- Título da seção: "Base de conhecimento"; subtítulo: "Artigos, PDFs e páginas para usar na criação. Cada link é lido uma vez e fica guardado."
- Campo: placeholder "Cole o link do artigo, PDF ou página"; botões "Adicionar" e "Enviar PDF".
- Estados: "Lendo…", "Falhou: " + motivo. Motivos: `login_required` "o link pede login. Baixe o PDF e use Enviar PDF."; `not_found` "o link não abre mais."; `too_large` "o arquivo passa de 50 MB."; `unsupported_type` "o link não é um PDF nem uma página."; `download_failed` "não deu para baixar agora. Tente de novo."; `duplicate` "este arquivo já está na base."; `extract_failed` "não deu para ler o conteúdo."; `blocked_url` "esse endereço não é permitido."
- `no_text`: selo "Sem texto (PDF escaneado)".
- Ações: "Abrir" (arquivo guardado), "Link original", "Apagar" com confirmação inline "Apagar da base? Não dá para desfazer."
- Vazio: "Nada na base ainda. Cole o link de um artigo do Google Scholar, SciELO ou CAPES."

Layout: lista em cartões (já funciona no celular), campo com `max-md:text-body-lg`, botões com `coarse:` ≥ 40 px. Atualiza com `useRefreshOnJobChanges` (já na página) invalidando também a query da base.

- [ ] **Step 1: Teste falhando** (vitest, Supabase e api mockados como os vizinhos): renderiza vazio; item `processing` mostra "Lendo…"; item `failed`/`login_required` mostra a dica; `ready` mostra título, "autores · ano · revista" e "Abrir"; colar URL e clicar Adicionar chama `POST /v1/knowledge`.
- [ ] **Step 2:** `pnpm --filter web test KnowledgeSection` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm --filter web typecheck`.
- [ ] **Step 5: Commit** `feat(web): base de conhecimento na aba Inspiração`.

### Task 8: Documentação e verificação final

**Files:**
- Modify: `CLAUDE.md` (seção "Base de conhecimento" curta: tabela, bucket, job, tools, rotas; e "Pendente antes de produção (base de conhecimento)": `db push` da `20261029000100`, `fly deploy --remote-only`, merge em `main`, teste manual com um PDF do Scholar e um artigo SciELO), `.env.example` (nada novo; confirmar).

- [ ] **Step 1:** Escrever a documentação.
- [ ] **Step 2:** `pnpm typecheck && pnpm test` (stack local de pé) → tudo verde; `pnpm build` → ok.
- [ ] **Step 3: Commit** `docs: base de conhecimento no CLAUDE.md`.

# Base de conhecimento — design

Data: 2026-10-29. Decisões do Gabriel nesta conversa.

## O que é

Em **Conexões → Inspiração**, além dos Perfis, entra a seção **Base de conhecimento**: a pessoa
guarda artigos, PDFs e páginas que quer usar na criação de conteúdo. Ela acha o material onde quiser
(Google Scholar, SciELO, Portal de Periódicos da CAPES, blog) e traz para o autor.ai por **link** ou
**enviando o PDF**. Cada item é lido **uma vez** e fica guardado: arquivo, metadados e texto inteiro.

O assistente da pessoa usa a base **pelo MCP** (busca por significado e leitura do texto); os playbooks
de criação passam a consultá-la.

### Fora do escopo (decidido)

- Tema/busca acompanhada, coleta recorrente, "buscar de novo", sincronização: **não existe**. Um
  link = um item, lido uma vez.
- Entrar na pesquisa do dia: não.
- Tela de detalhe com "Virar ideia": não (a lista mostra o item; o uso é pelo MCP).
- Trechos com embedding (chunking): não. Um embedding por item (título + resumo).
- OCR de PDF escaneado: não (fica `ready` sem texto, com aviso).

## Por que guardar o arquivo

Links de PDF de Scholar/Academia costumam ser URLs assinadas que expiram em horas (ex.: CloudFront com
`Expires=`). O download tem de acontecer **logo depois de colar**, e o conteúdo fica com a gente.
Link que exige login (CAFe/CAPES, editoras) devolve uma página de login: o item falha com
`login_required` e a pessoa usa "Enviar PDF".

## Dados

Migration `supabase/migrations/20261029000100_base_de_conhecimento.sql`.

### `knowledge_item` (tenancy por `company_id` + RLS)

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | uuid pk | |
| `company_id` | uuid not null → company on delete cascade | |
| `input` | text not null check in (`url`,`upload`) | como entrou |
| `url` | text null | link original (obrigatório se `input = url`; pode expirar) |
| `status` | text not null default `processing` check in (`processing`,`ready`,`failed`) | |
| `error` | text null | código: `login_required`, `not_found`, `too_large`, `unsupported_type`, `download_failed`, `duplicate`, `extract_failed`, `blocked_url` (endereço interno/privado) |
| `duplicate_of_id` | uuid null → knowledge_item on delete set null | com `error = duplicate` |
| `kind` | text null check in (`pdf`,`html`) | sabido depois do download |
| `title` | text null | |
| `authors` | text[] not null default `{}` | |
| `year` | int null | |
| `venue` | text null | revista, evento ou site |
| `doi` | text null | |
| `abstract` | text null | resumo do próprio artigo; se não houver, resumo do Gemini (≤ 1 500) |
| `content` | text null | texto inteiro extraído (até 1 000 000 caracteres; acima, corta e `content_truncated = true`) |
| `content_chars` | int null | tamanho original do texto |
| `content_truncated` | bool not null default false | |
| `no_text` | bool not null default false | PDF sem camada de texto (escaneado) |
| `file_path` | text null | `<company>/<id>.pdf` ou `.html` no bucket `knowledge-files` |
| `file_bytes` | bigint null | |
| `content_sha256` | text null | hash do arquivo; único por company entre os `ready` |
| `embedding` | vector(1536) null | de `title + abstract` |
| `job_id` | uuid null → job | |
| `origin`, `origin_detail`, `created_by` | como as outras tabelas | |
| `created_at`, `processed_at` | timestamptz | |

- Índice único parcial `(company_id, content_sha256) where status = 'ready'`.
- Índice HNSW no `embedding` (como `post_analysis`).
- RLS: select `to authenticated, app_user` por `current_company_ids()`; `app_user` só **insert**
  (colunas de entrada: `company_id`, `input`, `url`, `origin*`, `created_by`) e **delete**. Todo o
  resto é escrito só pelo worker (conexão privilegiada de `packages/jobs`).
- Função `search_knowledge(company, embedding, limit)` `security invoker`, no molde de `search_posts`.
- `job.kind` ganha `collect_knowledge`.

### Bucket `knowledge-files`

Privado, 50 MB, `application/pdf` e `text/html`. Upload do navegador por URL assinada (só PDF); o
worker escreve com a service role. Apagar o item joga o arquivo na lixeira `knowledge_file_trash`
(trigger, como a `card_media_trash`), que a rotina `card_media_cleanup` das 3h30 esvazia: o MCP não
tem service role, então ninguém fora dos workers apaga objeto.

## Fluxo

1. **Colar link:** `addKnowledgeLink` (core) valida a URL (http/https, sem IP privado/localhost),
   insere `knowledge_item` (`input = url`, `processing`) e chama `JobsPort.enqueueCollectKnowledge`.
2. **Enviar PDF:** `POST /v1/knowledge/upload` → core cria o item (`input = upload`, `processing`) e
   devolve URL assinada de upload para `<company>/<id>.pdf`; o navegador faz `PUT`; `POST
   /v1/knowledge/:id/complete` enfileira o mesmo job. Upload não concluído em 24 h: a rotina
   `card_media_cleanup` apaga o item `processing` sem job (o arquivo vai para a lixeira).
3. **Worker `collect_knowledge`** (`packages/jobs/src/handlers/collect-knowledge.ts`), exclusivo por item:
   - `input = url`: recusa host que resolve para endereço privado/interno, em cada redirect (`blocked_url`);
     baixa com timeout de 60 s e teto de 50 MB (`too_large`), segue redirects.
     `content-type` PDF (ou bytes `%PDF-`) → `pdf`; HTML → `html`; outro → `unsupported_type`.
     HTML com cara de login (formulário de senha, título "login"/"sign in"/"CAFe", ou 401/403) →
     `login_required`. 404/410 → `not_found`.
   - `input = upload`: lê o objeto do bucket.
   - Calcula `content_sha256`; se já existe `ready` igual na company → `failed`/`duplicate` com
     `duplicate_of_id` e apaga o objeto novo.
   - **PDF:** texto com `unpdf` (em `packages/integrations`, `extractPdfText`); menos de 200 caracteres
     → `no_text = true`. Metadados: `ai.structured` com o PDF (até 18 MB inline, acima pelo File API
     que o client já usa) pedindo `title`, `authors`, `year`, `venue`, `doi`, `abstract`.
   - **HTML:** `extractHtml` (sem dependência nova: tira `script/style/nav/header/footer/aside`,
     lê `<title>`, `og:*`, `citation_*` e `meta description`, texto do `<article>`/`<main>` ou do
     `<body>`). Metadados: `ai.structured` com os primeiros 30 000 caracteres do texto + as metas.
   - `embedding = ai.embed(title + "\n\n" + abstract)`.
   - Grava tudo, `status = ready`, `processed_at`. Erro inesperado → `extract_failed`.
   - Custos: já entram pelo `runWithUsageContext` do `each()`; Coletas mostra o job e permite cancelar
     (`collect_knowledge` entra na lista do `cancelJob`).

## Core e transportes

`packages/core/src/actions/knowledge.ts`:
- `addKnowledgeLink({ url })` → `{ item, jobId }`
- `createKnowledgeUpload({ filename, bytes })` → `{ item, uploadUrl }` (só PDF, ≤ 50 MB)
- `completeKnowledgeUpload({ id })` → `{ jobId }`
- `listKnowledge({ status?, limit, offset })` → itens sem `content`/`embedding`
- `getKnowledgeItem({ id, offset?, limit? })` → item + fatia do `content` (padrão 20 000 caracteres,
  máx. 50 000) com `next_offset`
- `searchKnowledge({ query, limit })` → embedding pelo `ai.embed` do transporte (como `searchPosts`;
  sem Gemini → `not_configured`)
- `deleteKnowledgeItem({ id })`

**API** (`apps/api/src/routes/knowledge.ts`): `POST /v1/knowledge` `{ url }`, `POST /v1/knowledge/upload`,
`POST /v1/knowledge/:id/complete`, `DELETE /v1/knowledge/:id`, `GET /v1/knowledge/:id/file` (URL
assinada de leitura, 10 min). O web lê a lista direto do Supabase.

**MCP** (`packages/core/src/mcp/tools/knowledge.ts`): `add_knowledge_link`, `list_knowledge`,
`search_knowledge`, `get_knowledge_item`, `delete_knowledge_item` (confirmar com a pessoa). Upload de
arquivo não existe no MCP. `get_workspace` ganha `knowledge: { ready, processing }`. Os playbooks
`gerar_ideias`, `desenvolver_ideia`, `escrever_roteiro_reel`, `escrever_carrossel` e
`escrever_post_linkedin` ganham um passo: "se a base tem itens, rode `search_knowledge` com o tema e
cite dados/estudos com título e ano; nunca invente número que não está no texto".

## Web

`/conexoes/inspiracao` ganha, abaixo da `RivalsSection`, a `KnowledgeSection`
(`apps/web/src/components/connections/KnowledgeSection.tsx`):
- Campo "Cole o link do artigo, PDF ou página" + **Adicionar**, e **Enviar PDF** (input de arquivo).
- Lista: título (ou o link enquanto `processing`), autores · ano · revista, ícone PDF/página, estado
  (lendo… / pronto / falhou com o motivo em português, e em `login_required` a dica "baixe o PDF e use
  Enviar PDF"), **Abrir** (arquivo guardado pela URL assinada; o link original como secundário),
  **Apagar** com confirmação inline. Resumo expansível.
- Atualiza ao vivo pelos jobs ativos (mesmo `useRefreshOnJobChanges`).
- Celular: cartões, alvos ≥ 40 px, campo 16 px.

## Testes

- `packages/db`: RLS (outra company não vê; `app_user` não escreve colunas do worker), unicidade do hash.
- `packages/integrations`: `extractPdfText` com PDF de fixture; `extractHtml` com HTML de fixture
  (artigo SciELO salvo e página de login CAFe).
- `packages/jobs`: handler com fetch e Gemini falsos: PDF ok, HTML ok, login, 404, too_large,
  duplicata, PDF sem texto, upload.
- `packages/core`: ações e tools MCP (protocolo e isolamento).
- `apps/api`: rotas.
- `apps/web`: vitest da `KnowledgeSection` (estados).
- Gemini e a rede externa nunca são chamados em teste.

## Deploy

1. `supabase db push` da migration (só soma).
2. `fly deploy --remote-only` (worker novo).
3. Merge em `main` (Vercel: web e MCP).

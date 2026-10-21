# Pesquisa do dia (trend topics automático)

Data: 2026-10-20 · Status: aprovado em conversa, aguardando revisão do spec

## Por quê

O fluxo de subreddits do MVP (a pessoa cadastra subreddits, o app guarda o top
do dia cru e a geração de ideias fica só no MCP) não é o que o Gabriel usa. O
que funciona é a skill legada `daily-content-researcher`
(`../gabriel-ai/workspace/systems/content-engine/skills/daily-content-researcher.md`):
todo dia ela coleta **X, Reddit, notícias e GitHub Trending**, **lê e avalia**
cada item contra critérios de conteúdo (arquétipo viral, TAM, demo, hook,
frescor, unicidade), entrega um **Top 10 de temas que valem vídeo** com
"por que é um vídeo" e "ângulo sugerido", e guarda um log diário que serve de
entregável e de dedupe ("sem repetir o que saiu nos últimos 2 dias").

O app passa a fazer exatamente isso, sozinho, todo dia, e mostra o resultado na
Biblioteca. Dali a pessoa cria o card como quiser (no app ou pelo MCP).

## Decisões (do Gabriel, 2026-10-20)

- **As 4 fontes da skill:** X (Apify Tweet Scraper V2), Reddit (Apify, actor
  atual), notícias da web (Gemini com Google Search) e GitHub Trending (fetch).
- **Sem configuração.** Termos de busca e subreddits são derivados pelo Gemini,
  todo dia, do nicho da company (`company.niche`), da bio/categoria da conta
  própria e dos temas dos posts analisados.
- **Subreddits deixam de ser cadastrados.** Saem a gestão de subreddits
  (Conexões, onboarding), a aba Reddit crua da Biblioteca, o "Reddit hoje" do
  dashboard, as rotas e tools de subreddit. `subreddit` e `reddit_post` ficam
  no banco, só leitura, sem ninguém escrevendo (cards antigos com fonte Reddit
  continuam exibindo a fonte). Nada é apagado neste corte.
- **Saída = aba "Pesquisa do dia" na Biblioteca**, com o Top 10 de cada dia e
  navegação pelos dias anteriores; "Criar card" leva a ideia ao pipeline.
- **Revoga duas decisões do MVP:** (1) "feed automático de ideias" estava fora
  do MVP; agora existe. (2) "IA é Gemini só para analisar posts": o Gemini
  passa a ser usado também na pesquisa diária (planejar buscas, pesquisar
  notícias com Google Search, avaliar e ranquear). Continua sem gerar roteiro:
  ideia desenvolvida e roteiro seguem no MCP, no modelo da pessoa.

## Fluxo

### Agendamento

- Novo cron `DAILY_RESEARCH_CRON = '0 4 * * *'` (`America/Sao_Paulo`), no mesmo
  horário do `dailySync` (leitura dos posts). Substitui `DAILY_REDDIT_CRON` e a
  fila `daily_reddit`, que saem.
- Handler `dailyResearch`: seleciona (conexão de serviço) as companies que têm
  `niche` não vazio **ou** uma conta `own` ativa, e para cada uma chama
  `enqueueResearch(companyId, { origin: 'automation', originDetail:
  'daily_research' })`, com try/catch por company (padrão do `dailyReddit`).
- Novo `job.kind = 'research_day'` (migration atualiza `job_kind_check`).
  O `job` é a fonte de status ("na fila", "rodando", "falhou") como nos outros.
- **Pesquisar agora:** `POST /v1/research/run` (web) e tool
  `run_daily_research` (MCP) chamam a ação `runDailyResearch` do `core`, que
  enfileira pelo `JobsPort` (`enqueueResearch`). Se já houver um
  `research_day` `queued`/`running` da company, devolve esse job em vez de
  criar outro.

### Handler `researchDay` (`packages/jobs/src/handlers/research.ts`)

Passos, na ordem da skill. Cada passo é uma função própria em
`packages/jobs/src/research/` para teste isolado.

1. **Contexto** (`loadResearchContext`): `company.niche`, `display_name`, `bio`
   e `category` das contas `own`, até 30 `post_analysis.topic` /
   `topic_summary` mais recentes dos posts próprios, e os títulos das ideias
   (`research_idea`) dos **últimos 2 dias** (dia de São Paulo) para dedupe.
   Sem nicho, sem bio e sem posts analisados → job `failed` com
   `error = 'no_context'` (não gasta Apify).
2. **Plano** (`planResearch`, Gemini `structured`, texto só): devolve
   - `subreddits`: 4–6 nomes (sem `r/`, minúsculos; normalizados com a mesma
     regra do `core`), comunidades onde usuários reais discutem ferramentas e
     produtos, nada acadêmico;
   - `x_queries`: 10–14 buscas, cada uma com `archetype` (1–8) e `query`
     (sintaxe de busca do X, com aspas/OR), misturando PT e EN;
   - `web_queries`: 3 buscas de notícia do nicho com a data de hoje;
   - `language_note`: texto curto.
   Prompt em `research/prompts/plan.md`, com os 8 arquétipos e os exemplos de
   termos da skill (os de IA viram exemplo do formato, não termos fixos).
3. **Coleta** (`collectSources`), as 4 em paralelo (`Promise.allSettled`), cada
   uma devolvendo `ResearchItemInput[]` ou erro:
   - **X:** `deps.trends.searchTweets({ queries, since: ontem, until: hoje })`
     → actor Tweet Scraper V2 (`apidojo/tweet-scraper`, id
     `61RPP7dywgiy0JPD0`), `searchTerms`, `maxItems: 30` por busca,
     `sort: 'Top'`, `start`/`end`, `includeSearchTerms: true`; normaliza texto,
     URL, autor, likes/retweets/replies/bookmarks/views, data.
     O input exato é conferido com `fetch-actor-details` antes de gravar a
     fixture.
   - **Reddit:** `deps.reddit.fetchTop(subreddits, 15)` (já existe; `/top/?t=day`).
   - **Notícias:** `deps.ai.searchWeb(query)` (uma por busca) → Gemini com a tool
     `googleSearch`; cada item vem de `groundingMetadata.groundingChunks`
     (`web.uri`, `web.title`) e o resumo do segmento suportado. **URL só da
     metadata de grounding**, nunca do texto do modelo. O `uri` de grounding é
     um redirect (`vertexaisearch.cloud.google.com/grounding-api-redirect/…`):
     resolve com `fetch(redirect: 'manual')` e usa o `Location`; falhou, fica o
     redirect.
   - **GitHub:** `deps.trends.fetchGithubTrending(['', 'python', 'typescript'])`
     → `fetch` de `https://github.com/trending[/<lang>]?since=daily`, parse do
     HTML (`article.Box-row`): repo, descrição, linguagem, estrelas hoje,
     estrelas totais, URL. Dedup por repo entre as 3 páginas.
   - Fonte que falha: grava `{ count: 0, error: <mensagem curta> }` nas stats e
     segue. **Todas falharam** (zero itens) → job `failed`, `error =
     'all_sources_failed'`.
   - Os itens ficam em memória; nada é gravado antes do passo 5 (um retry do
     pg-boss não duplica run nem itens).
4. **Avaliação** (`evaluateResearch`, Gemini `structured`): entra o contexto,
   a lista de temas dos últimos 2 dias e os itens (cada um com um `ref`
   curto, `x3`, `r12`, `w1`, `g7`; texto cortado em ~600 caracteres; métricas).
   Prompt `research/prompts/evaluate.md`, port em PT-BR do Step 3 da skill:
   arquétipo primeiro (sem arquétipo → pula), depois TAM, demo, hook,
   frescor, unicidade; decisão `make`/`maybe`/`skip`; regras críticas (não
   inventar, ler o conteúdo, sem dump). Saída:
   - `ideas` (até 10, ordenadas): `title`, `archetypes` (1–8, 1 ou 2),
     `decision` (`make`|`maybe`), `why` (por que é um vídeo), `angle` (ângulo
     sugerido), `refs` (≥1 `ref` de item);
   - `also_noted`: `title`, `refs`, `skip_reason`;
   - `skipped_repeats`: inteiro.
   Ideias com `refs` que não existem são descartadas (log); `refs` inválidos
   numa ideia com algum válido são removidos. Zero ideias válidas com itens
   coletados → run `succeeded` com 0 ideias (a tela diz "nada que valha vídeo
   hoje").
5. **Gravação:** `research_run` (com stats, plano, contagens, `also_noted`,
   modelo), `research_item` e `research_idea` (rank 1..n, `item_ids`) numa
   transação só; job `succeeded`.

Erros de Gemini no plano ou na avaliação → `throw` (retry do pg-boss, como a
análise de post); a última tentativa marca o job `failed`.

## Dados (migration `20261020000001_pesquisa_do_dia.sql`, `packages/db`)

### `research_run`

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | `uuid` pk | |
| `company_id` | `uuid` | not null, FK company, cascade |
| `job_id` | `uuid` | FK job, `on delete set null` |
| `run_date` | `date` | not null; dia em `America/Sao_Paulo` do início |
| `plan` | `jsonb` | not null; subreddits, x_queries, web_queries |
| `source_stats` | `jsonb` | not null; `{ x: {count, error?}, reddit: …, web: …, github: … }` |
| `evaluated_count` | `integer` | not null |
| `skipped_repeats` | `integer` | not null default 0 |
| `also_noted` | `jsonb` | not null default `'[]'`; `[{ title, item_ids, skip_reason }]` |
| `model` | `text` | not null |
| `origin`, `origin_detail`, `created_by` | | como nas outras tabelas criadas |
| `created_at` | `timestamptz` | not null default now() |

Índice `(company_id, run_date desc, created_at desc)`. Mais de uma run por dia
é permitida (Pesquisar agora); a tela usa a mais recente do dia.

### `research_item`

`id`, `company_id`, `run_id` (FK cascade), `source` (enum
`public.research_source` = `x|reddit|web|github`), `url` not null, `title`,
`body`, `author`, `metrics jsonb` default `'{}'`, `published_at timestamptz`,
`created_at`. Índice `(run_id)`.

### `research_idea`

`id`, `company_id`, `run_id` (FK cascade), `rank smallint` (1–10, único por
run), `title` not null, `archetypes smallint[]` not null, `decision text`
check `make|maybe`, `why` not null, `angle` not null, `item_ids uuid[]` not
null, `created_at`. Índice `(company_id, created_at desc)`.

### `pipeline_card`

- `source_research_idea_id uuid` FK `research_idea` `on delete set null`,
  índice.
- `card_source` ganha `'research'`. O check "no máximo uma fonte" passa a
  incluir a coluna nova. `createPipelineCard(s)` aceita
  `sourceResearchIdeaId`, confere que a ideia é da company e deriva
  `source_type = 'research'`.

### RLS e grants

- As 3 tabelas com `company_id` e RLS por `current_company_ids()`: select
  `to authenticated, app_user`; **sem** insert/update/delete para
  `app_user`/`authenticated` (só workers escrevem, conexão de serviço).
- `grant insert (source_research_idea_id)` ao `app_user` em `pipeline_card`
  (seguindo o padrão das outras colunas de fonte).
- Realtime: `research_run` na publicação `supabase_realtime` para a tela
  atualizar quando a run termina (o `job` já está).

## Integração (`packages/integrations/src/trends/`)

- `createTrendsSource(apifyToken, { fetch?, runActor? })` →
  `{ searchTweets, fetchGithubTrending }`. `runActor` e `fetch` injetáveis
  para teste, como no Reddit.
- O `AI` do Gemini ganha `searchWeb(query)` (`models.generateContent` com
  `tools: [{ googleSearch: {} }]`, modelo `GEMINI_MODEL_ANALYSIS`).
- Fixtures novas (sintéticas, nomes de campo reais): `tweets-search.json`,
  `github-trending.html`, `gemini-grounding.json`. Reddit reaproveita
  `reddit-top.json`. `scripts/record-fixtures.ts` ganha gravação de tweets e
  do HTML do GitHub.
- `JobDeps` ganha `trends`; com `ENABLE_WORKERS=true` é montado a partir de
  `APIFY_TOKEN` e `GEMINI_*` (sem env nova).

## Core e transportes

- `packages/core/src/actions/research.ts`: `runDailyResearch(ctx, deps)`.
- `packages/core/src/queries/research.ts` (ou onde as consultas vivem hoje):
  `getDailyResearch(ctx, { date? })` → run mais recente do dia (padrão: hoje
  em SP; se hoje ainda não tem, devolve a última disponível e diz a data),
  com ideias e, para cada ideia, os itens (fonte, url, título, métricas), as
  stats e o `also_noted`; mais `previous_date`/`next_date` para navegação.
- **API:** `POST /v1/research/run` (202 com o job). Saem `POST /subreddits`,
  `DELETE /subreddits/:id`, `PATCH /subreddits/:id`, `POST /reddit/sync`.
  `POST /v1/pipeline` aceita `sourceResearchIdeaId`.
- **MCP:** tools `get_daily_research` (`date` opcional, `YYYY-MM-DD`) e
  `run_daily_research`; `create_pipeline_card(s)` aceita
  `source_research_idea_id`; `get_pipeline_card` mostra a ideia de origem.
  Saem `list_reddit_posts`, `add_subreddit`, `remove_subreddit`,
  `sync_reddit`; `get_workspace` deixa de listar subreddits. O prompt
  `pesquisa_do_dia` é reescrito: chama `get_daily_research`, apresenta o
  Top 10 como a skill (Step 4) e oferece criar cards com
  `source_research_idea_id` (Step 6/7); `gerar_ideias` passa a citar a
  pesquisa do dia como fonte em vez do Reddit.
- Saem também `enqueueRedditSync`, o handler `syncReddit`/`dailyReddit` e a
  fila `sync_reddit`/`daily_reddit` (o `fetchTop` do Reddit fica, usado pela
  pesquisa). `job.kind = 'sync_reddit'` continua aceito no check (jobs
  antigos existem).

## Web (`apps/web`)

- **Biblioteca:** aba nova `pesquisa` "Pesquisa do dia", **primeira e padrão**
  (`?aba=pesquisa`; `lib/library-url.ts`). Sai a aba `reddit`
  (`?aba=reddit` antigo cai na `pesquisa`).
  - Cabeçalho: data com ← → (dias com run), "Fontes: X 80 · Reddit 31 ·
    GitHub 35 · Notícias 10 → 10 ideias · 2 repetidas filtradas"; fonte com
    erro aparece como "X: falhou". Botão "Pesquisar agora" (desabilitado e
    "Pesquisando…" com job `queued`/`running`; erro do job mostrado).
  - Lista das ideias: número, título, selos de arquétipo (nomes em PT da
    skill), selo MAKE/MAYBE ("Fazer"/"Talvez"), "Por que é um vídeo",
    "Ângulo sugerido", fontes como links externos (ícone por fonte + métrica
    principal), botão "Criar card" (mesmo fluxo de plataforma/formato do
    "Criar card" atual; título = título da ideia; o editor do card mostra a
    ideia de origem com porquê, ângulo e links) → `/pipeline?card=…`.
  - "Também notado" recolhido, com motivo.
  - Estados: sem nicho/contexto ("Preencha o nicho em Configurações"),
    nenhuma run ainda ("A primeira pesquisa sai amanhã às 4h — ou pesquise
    agora"), run com 0 ideias.
  - Realtime em `research_run` e `job` da company.
- **Dashboard:** "Reddit hoje" vira "Pesquisa do dia": top 3 ideias de hoje
  com link para a aba.
- **Conexões:** sai `SubredditsSection`. **Onboarding:** sai
  `StepSubreddits` (o passo some da sequência).
- **Pipeline:** filtro/rótulo de fonte ganha "Pesquisa do dia"; o editor
  mostra a ideia de origem (título, ângulo, links).
- `pnpm --filter web gen:types` depois da migration.

## Testes

- `packages/integrations`: normalização de tweets, parse do HTML do GitHub,
  extração de grounding (URLs só da metadata), tudo com fixtures.
- `packages/jobs`: `researchDay` com `fakeTrends` + `fakeReddit` + `fakeAI`
  (plano e avaliação por fixture): caminho feliz (run, itens, 10 ideias com
  `item_ids` certos); uma fonte falha (stats com erro, segue); todas falham
  (`failed`); sem contexto (`failed`, Apify não chamado); dedupe (os títulos
  dos 2 dias anteriores entram no prompt); `refs` inválidos descartados;
  `dailyResearch` enfileira só companies com contexto; cron registrado.
- `packages/db`: RLS das 3 tabelas (company A não vê B; `app_user` não
  escreve), check de fonte única no card.
- `packages/core`: `runDailyResearch` (dedup de job ativo), `getDailyResearch`
  (dia, fallback, navegação), `createPipelineCard` com ideia de outra company
  → erro; tools MCP novas e removidas.
- `apps/api`: rota nova e rotas removidas (404).
- `apps/web`: vitest da aba (estados, criar card) e E2E do "Pesquisar agora"
  ficando "na fila" (sem workers) e da aba com uma run do seed.
- Seed (`apps/web/e2e/seed.ts`): uma run de ontem e uma de hoje com ideias e
  itens; tira os subreddits.

## Custo (estimativa, não confirmada com preços atuais)

Por company/dia: ~420 tweets (14 × 30) + ~90 posts de Reddit + 3–4 chamadas
Gemini (uma com Google Search) ≈ US$0,20–0,30 (tweets a US$0,0004 cada, ~US$0,17) → ~US$6–9/mês, no lugar dos
~US$6/mês do Reddit cru.

## Fora deste corte

- Apagar `subreddit`/`reddit_post` do banco.
- Configurar fontes, termos, horário ou idioma.
- Gerar roteiro ou ideia desenvolvida no backend.

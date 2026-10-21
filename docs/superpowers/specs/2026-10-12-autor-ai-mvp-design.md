# autor.ai — MVP: design

**Data:** 2026-10-12 (revisado em 2026-10-14: MCP no lugar do chat interno; Gemini no lugar de OpenAI)
**Status:** em revisão

> **Nota (2026-10-20):** o [spec da pesquisa do dia](2026-10-20-pesquisa-do-dia-design.md)
> revoga daqui o "feed automático de ideias fora do MVP" e o cadastro de
> subreddits (o Reddit passa a ser pesquisado todo dia, sem cadastro), e amplia
> o uso do Gemini (também pesquisa e avalia ideias). Onde este documento
> divergir dele, vale o spec novo.

## 1. Objetivo

O autor.ai organiza a criação de conteúdo de um criador. O backend coleta e
analisa três fontes de ideia — **os próprios posts**, **os posts dos rivais** e
**o que está em alta no Reddit**. A pessoa trabalha com esses dados por **dois
canais equivalentes**:

- **App web:** cria, edita, apaga e visualiza tudo — contas, subreddits, posts,
  pipeline, configurações — com dashboards e a biblioteca de posts.
- **Servidor MCP:** conectado ao modelo que a pessoa já usa (ChatGPT, Claude,
  Cursor…), faz as mesmas ações em conversa e é onde as ideias e os roteiros são
  gerados.

Os dois canais chamam os mesmos casos de uso no backend; o que um faz, o outro
enxerga na hora.

**O autor.ai não tem chat próprio nem gera texto com IA para o usuário.** Quem
pensa e escreve é o modelo da pessoa. O autor.ai entrega os dados, as ações e os
frameworks do Gabriel (como prompts do MCP). A IA do nosso lado (Gemini) só
analisa os posts coletados.

O Gabriel vende mentoria e implementação por cima do SaaS (1 mês de suporte por
WhatsApp + ~2 calls). Por isso ele precisa entrar na conta de qualquer cliente.

O autor.ai começa do zero. O projeto `../gabriel-ai` serve só de referência
(schema, outlier por mediana, análise de vídeo, tools do MCP); nenhum código ou
estrutura é herdado por padrão.

### Dentro do MVP

- Um criador, uma marca, **só Instagram**, formatos **Reel e carrossel**.
- Conta própria conectada **pelo @** (scraping via Apify).
- Rivais, contas de referência e subreddits.
- Coleta inicial + medição diária + Reddit diário + análise de post avulso por link.
- Análise por Gemini de cada post (vídeo inteiro ou slides).
- Servidor MCP com OAuth (Supabase Auth), tools de leitura e de ação, e prompts
  portados do content-engine.
- App web completo (criar, editar, apagar e visualizar): Dashboard, Conexões,
  Biblioteca, Pipeline, Configurações, Admin, mais as telas de login,
  consentimento OAuth e apps conectados.
- Registro de origem (`web`, `mcp`, `automation`, `api`) em tudo que é criado.

### Fora do MVP

Chat dentro do app, OAuth da Meta (Graph API), publicar no Instagram,
gerar vídeo ou imagem, organizações acima de company, convite de membros pela
UI, cobrança e cotas, API keys para a API pública, feed automático de ideias,
sugestão de rivais por IA no onboarding.

## 2. Como a pessoa usa

1. Cria a conta no app e informa o @ do Instagram. A ingestão começa.
2. Adiciona rivais e subreddits (no app ou pedindo ao próprio ChatGPT).
3. Em "Conectar seu assistente", copia a URL do MCP e adiciona no ChatGPT ou no
   Claude. O cliente abre o login do autor.ai e a tela de consentimento.
4. No ChatGPT: "quais Reels dos meus rivais performaram acima da média este mês?
   Me dá 5 ideias e coloca as melhores na pipeline". O modelo chama as tools,
   pensa e grava os cards.
5. No app, a pessoa acompanha métricas, navega pela Biblioteca e organiza a
   Pipeline.

## 3. Telas (app web)

### O que cada canal faz

| Entidade | App web | MCP |
|---|---|---|
| Company (nome, nicho) | ver, editar | ver |
| Conta própria / rivais | adicionar, remover, sincronizar, ver status e progresso | `add_account`, `remove_account`, `sync_account`, `list_accounts`, `get_account_overview` |
| Post avulso por link | analisar link | `analyze_post_url` |
| Posts e análises | ver, filtrar, reanalisar, apagar | `list_posts`, `get_post`, `search_posts`, `top_outliers`, `reanalyze_post`, `delete_post` |
| Subreddits | adicionar, remover, ativar/pausar | `add_subreddit`, `remove_subreddit` |
| Posts do Reddit | ver, filtrar | `list_reddit_posts` |
| Pipeline | criar, editar conteúdo, mover entre colunas, reordenar, ligar ao post publicado, apagar | `create_pipeline_card`, `update_pipeline_card`, `delete_pipeline_card`, `list_pipeline`, `get_pipeline_card` |
| Jobs | ver progresso ao vivo (Realtime) | `get_job` |
| Métricas | dashboards e gráficos | `posting_time_performance`, `get_account_overview` |
| Apps conectados | ver, revogar | — |

Gerar ideias e escrever roteiros com IA acontece só no MCP (modelo da pessoa).
No app, a pessoa escreve e edita os cards à mão.


### Onboarding

1. Criar conta → cria `profile`, `company` e `company_user` (owner).
2. Informar o @ do Instagram → a ingestão começa em segundo plano.
3. Adicionar rivais e subreddits manualmente (pode pular).
4. Concluir → vai para o Dashboard, com o progresso da ingestão visível.

Na etapa 2, um botão "Conectar com Instagram (em breve)" aparece desabilitado,
para indicar o caminho do OAuth da Meta.

### Telas principais

| Tela | Conteúdo |
|---|---|
| **Dashboard** | Seguidores ao longo do tempo; views, curtidas e comentários por período; top posts e outliers recentes; desempenho por dia da semana e horário de publicação |
| **Conexões** | Conta própria, rivais e referências: adicionar, remover, sincronizar, status, progresso e erro. Subreddits: adicionar, remover, ativar/pausar |
| **Biblioteca** | Abas **Meus posts / Rivais / Referências / Reddit**. Lista filtrável e ordenável (views, outlier, data). Campo "analisar link". Detalhe do post: métricas, curva de snapshots, score de outlier, transcrição ou slides, análise completa; ações reanalisar, apagar e "criar card a partir deste post" |
| **Pipeline** | Kanban `Ideia → Roteiro → Pronto para gravar → Publicado`, com criar, editar, arrastar, reordenar e apagar. Card de Reel: hook falado, hook na tela, batidas, CTA, instruções de gravação. Card de carrossel: editor slide a slide. Mostra a origem do card (ex.: "criado pelo ChatGPT"). Em "Publicado", o card se liga a um post real |
| **Configurações** | Nome e nicho da company, dados do perfil |
| **Conectar seu assistente** | URL do MCP, passo a passo para ChatGPT e Claude, lista de apps conectados com opção de revogar |
| **Admin** (só superadmin) | Lista de companies, "entrar como", log de acessos |

### Telas do OAuth (necessárias para o MCP)

| Tela | Conteúdo |
|---|---|
| **Login** | E-mail e senha (Supabase Auth). Usada pelo app e pelo fluxo OAuth |
| **Consentimento** | "<Cliente> quer acessar sua conta do autor.ai", com o que ele poderá fazer, e os botões Permitir / Negar |

## 4. Arquitetura

Monorepo **pnpm workspaces + Turborepo**, TypeScript em tudo. Os nomes de pacote
são neutros (`@repo/*`) para que o nome do produto possa mudar sem refactor.

```
apps/
  web/           Next.js (App Router) + Supabase Auth + Realtime: painel e telas do OAuth
  api/           Hono, servidor contínuo: rotas /v1 para o web, workers da fila
  mcp/           servidor MCP (Streamable HTTP), recurso protegido por OAuth
packages/
  db/            schema Drizzle e client; dono único do schema
  core/          casos de uso (ações e consultas) e definição das tools e prompts do MCP
  jobs/          jobs do pg-boss, análise e agendamentos
  integrations/  clientes Apify (Instagram, Reddit) e Gemini (análise, embeddings)
  config/        tsconfig base
supabase/        migrations, seed, config da CLI
```

### Fronteiras

- **Leitura no app:** o `web` lê direto do Supabase com o JWT do usuário,
  protegido pela RLS.
- **Ações:** o `web` chama o `api`; o modelo da pessoa chama o `mcp`. Os dois
  apenas autenticam, montam o contexto e chamam o **mesmo caso de uso** em
  `packages/core`. Nenhuma regra de negócio vive dentro de um transporte. Toda
  ação existe nos dois canais, salvo as exceções da tabela da seção 3.
- **Acesso ao banco:** o `core` recebe o contexto da requisição e acessa o banco
  **como o usuário** (`role=authenticated` com as claims do JWT, por transação),
  então a RLS vale para o `api` e para o `mcp`. Só o `packages/jobs` (workers e
  as funções `enqueue*` que criam a linha de `job`) escreve com conexão
  privilegiada, para gravar dados coletados.
- **Schema:** o Drizzle descreve o schema; a Supabase CLI aplica as migrations
  numeradas em `supabase/migrations/`, que são a fonte da verdade.
- **API:** o próprio `apps/api`, versionada em `/v1`. No MVP ela atende só o
  frontend, autenticado por JWT.

### Contexto da requisição e origem

```ts
type RequestContext = {
  userId: string
  companyId: string
  isPlatformAdmin: boolean
  actingAsAdmin: boolean
  origin: 'web' | 'mcp' | 'automation' | 'api'
  originDetail: string | null   // ex.: 'ChatGPT', 'Claude', 'daily_sync'
}
```

- O `api` monta o contexto com `origin = 'web'`.
- O `mcp` monta com `origin = 'mcp'` e `originDetail` = nome que o cliente
  informa no `initialize` do MCP (ou o `client_id` do token, se não houver nome).
  É confiável para métrica, não para segurança.
- Os workers usam `origin = 'automation'` e `originDetail` = código da rotina
  (`daily_sync`, `daily_reddit`).
- Toda linha criada em `account`, `subreddit`, `pipeline_card` e `job` grava
  `origin`, `origin_detail` e `created_by`.

### Deploy

- `web` no Vercel.
- `api` e `mcp` no Railway (dois serviços, mesmo repo).
- Supabase na nuvem, com o servidor OAuth 2.1 e o registro dinâmico de clientes
  ligados.
- Local: `supabase start` (Docker).

### IA

- **Gemini para tudo:** análise de Reel (vídeo inteiro, áudio e imagem numa
  chamada), análise de carrossel (imagens dos slides) e embeddings (1536
  dimensões).
- Não há OpenAI, Mastra nem ffmpeg no projeto.
- Os nomes dos modelos ficam em variáveis de ambiente, lidas em
  `packages/integrations`.

## 5. Modelo de dados

> **Multiplataforma (LinkedIn):** o modelo e os fluxos desta seção foram estendidos por [`2026-10-16-multiplataforma-linkedin-design.md`](2026-10-16-multiplataforma-linkedin-design.md) (`creator`, `platform_data`, `pipeline_card.platform`, score por rede, `PlatformSource` por rede). Em caso de conflito, vale aquela spec.

Toda tabela de domínio tem `company_id NOT NULL`, RLS ligada e policies que usam
`current_company_ids()`. Essa função `security definer` devolve as companies do
usuário, ou todas se `profile.is_platform_admin`. O papel `anon` não tem acesso
a nada. Como o superadmin enxerga tudo, toda query de app filtra explicitamente
por `company_id`: a RLS é um teto, não um filtro.

### Origem (colunas comuns)

`origin` (enum `web` / `mcp` / `automation` / `api`), `origin_detail text`,
`created_by uuid → profile` (nulo em automação). Presentes em `account`,
`subreddit`, `pipeline_card` e `job`.

### Tenancy

| Tabela | Colunas-chave |
|---|---|
| `profile` | `id` (= `auth.users.id`), `email`, `name`, `is_platform_admin` |
| `company` | `id`, `name`, `niche` |
| `company_user` | `company_id`, `profile_id`, `role` (owner/admin/member) |
| `admin_access_log` | `admin_profile_id`, `company_id`, `action`, `created_at` |

No futuro, "organização" entra como camada acima de `company`, sem mudar as
tabelas de dados.

### Contas e métricas

| Tabela | Colunas-chave |
|---|---|
| `account` | `kind` (`own` / `rival` / `reference`), `platform` (só `instagram` no MVP), `handle`, `external_id`, `display_name`, `avatar_path` (Storage; ver perfil da conta), `status` (active/not_found/paused), `last_synced_at`, colunas de origem. Única por (`company_id`, `platform`, `handle`); no máximo uma `own` por company |
| `account_snapshot` | `account_id`, `captured_at timestamptz`, `followers`, `following`, `post_count` (perfil da conta: ver [spec do perfil](2026-10-16-perfil-da-conta-design.md)) |

Conta `reference` existe para guardar posts analisados avulsos. Ela **não entra
na medição diária** nem na ingestão dos 50 posts.

### Posts

| Tabela | Colunas-chave |
|---|---|
| `post` | `account_id`, `external_id`, `format` (reel/carousel/image), `url`, `thumbnail_url`, `caption`, `posted_at`, `duration_seconds`, `is_pinned`, métricas mais recentes (`views`, `likes`, `comments`, `shares`, todas anuláveis), `metrics_updated_at`, `analysis_status` (pending/done/failed), `analysis_error`, `first_job_id → job`. Único por (`company_id`, `platform`, `external_id`) |
| `post_snapshot` | `post_id`, `captured_at timestamptz`, `views`, `likes`, `comments`, `shares`. Só cresce |
| `post_analysis` | `post_id`, `model`, `transcript`, `slides jsonb`, `spoken_hook`, `hook_framework`, `hook_structure`, `text_hook`, `visual_hook_graphic`, `visual_hook_movement`, `visual_hook_layout`, `visual_format`, `audio_hook_structure`, `audio_hook_specifics`, `topic`, `topic_summary`, `content_structure`, `cta`, `embedding vector(1536)`. Único por (`post_id`, `model`) |

A origem de um post sai do job que o trouxe (`first_job_id`).

A view `post_with_score` (`security_invoker`) calcula o outlier: views do post
dividido pela mediana das views dos 20 posts anteriores da mesma conta. Com
menos de 5 posts anteriores, o score é nulo ("sem base"). Faixas: ≥5 viral,
≥2 hit, ≥1.5 acima da média, ≥0.5 média, abaixo disso abaixo da média.

### Reddit

| Tabela | Colunas-chave |
|---|---|
| `subreddit` | `name`, `is_active`, colunas de origem |
| `reddit_post` | `subreddit_id`, `external_id`, `title`, `body`, `score`, `num_comments`, `url`, `posted_at`. Único por (`company_id`, `external_id`) |

### Pipeline

| Coluna de `pipeline_card` | Detalhe |
|---|---|
| `status` | `idea` / `script` / `ready` / `published` |
| `format` | `reel` / `carousel` |
| `title` | — |
| `source_type` | `own` / `rival` / `reference` / `reddit` / `free` |
| `source_post_id`, `source_reddit_post_id` | de onde veio a ideia, quando houver |
| `content jsonb` | Reel: `{ spoken_hook, on_screen_hook, beats[], cta, recording_notes }`. Carrossel: `{ slides: [{ title, body }], cta }` |
| `published_post_id` | liga o card ao post real |
| `position` | ordem dentro da coluna |
| colunas de origem | quem criou: app, MCP (e qual cliente) ou automação |

O formato de `content` é validado por um schema Zod em `packages/core`.

### Operação

| Tabela | Colunas-chave |
|---|---|
| `job` | `kind` (`ingest_account` / `sync_account` / `analyze_url` / `sync_reddit` / `sync_profile`, este último descrito na [spec do perfil](2026-10-16-perfil-da-conta-design.md)), `status` (queued/running/succeeded/failed), `progress`, `total`, `error`, `account_id`, `started_at`, `finished_at`, colunas de origem |
| `mcp_audit_log` | `profile_id`, `client_id`, `client_name`, `tool`, `created_at` |

A fila é o pg-boss, que vive no seu próprio schema. A tabela `job` existe para o
app acompanhar o progresso pelo Realtime e para o MCP responder `get_job`.

## 6. Fluxos de coleta

> **Multiplataforma (LinkedIn):** o modelo e os fluxos desta seção foram estendidos por [`2026-10-16-multiplataforma-linkedin-design.md`](2026-10-16-multiplataforma-linkedin-design.md) (`creator`, `platform_data`, `pipeline_card.platform`, score por rede, `PlatformSource` por rede). Em caso de conflito, vale aquela spec.

> Coleta do perfil (bio, foto, verificado) e job `sync_profile`: ver [perfil da conta](2026-10-16-perfil-da-conta-design.md).

### Ingestão de conta (própria ou rival)

1. A ação `addAccount` (chamada pelo `api` ou pelo `mcp`) cria a `account` e um
   `job` do tipo `ingest_account`, e enfileira.
2. O worker chama o Apify `apify/instagram-scraper` (perfil + últimos **50**
   posts). Grava `account_snapshot`, faz upsert de `post` (com `first_job_id`) e
   grava o primeiro `post_snapshot` de cada post.
3. Para cada post novo, enfileira um `analyze_post` (ver Análise).
4. `job.progress` sobe a cada post analisado; o job termina quando todos
   terminam, com sucesso ou falha.

### Post avulso por link

1. A ação `analyzePostUrl(url)` normaliza o link (`/p/` ou `/reel/`), cria um
   `job` do tipo `analyze_url` e enfileira.
2. O worker busca aquele post no Apify (`directUrls: [url]`, 1 resultado). Acha
   ou cria a conta do autor do post: se ela já existe na company (própria, rival
   ou referência), usa; senão, cria como `reference`.
3. Faz upsert do post e enfileira `analyze_post` com o `job` como pai (`total = 1`).

### Análise de post

- **Reel:** baixa o vídeo para um diretório temporário e envia o **vídeo
  inteiro** ao Gemini, com a legenda, numa única chamada com saída estruturada.
  Ela devolve transcrição e todos os campos de `post_analysis`. O arquivo é
  apagado em seguida.
- **Carrossel e imagem única:** envia as imagens dos slides ao Gemini, que
  devolve o texto e o papel de cada slide, mais tema, resumo, estrutura e CTA.
- Gera o embedding (Gemini, 1536 dimensões) de `topic_summary` + hook e grava
  `post_analysis` com o nome do modelo.
- Os prompts são portados de `../gabriel-ai/apps/api/src/flows/analyze-video.ts`
  e de `../gabriel-ai/workspace/systems/content-engine/reference/framework.md`.

O link do vídeo do Apify expira, então a análise roda logo depois da coleta.
Nenhuma mídia fica guardada.

### Sincronização diária

Agendada no pg-boss às 4h (America/Sao_Paulo), com origem
`automation / daily_sync`.

1. Enfileira um `sync_account` para cada `account` com `status = active` e
   `kind` em (`own`, `rival`).
2. O worker busca os posts recentes no Apify. Grava `account_snapshot` e um
   `post_snapshot` para cada post publicado nos **últimos 30 dias**. Posts mais
   antigos não são mais medidos.
3. Posts novos ganham `analyze_post`. Se um post novo da conta própria aparece e
   há cards em `ready`, o app sugere a ligação.

### Reddit diário

Às 4h30, com origem `automation / daily_reddit`. Para cada company com
subreddits ativos, roda o Apify `trudax/reddit-scraper-lite` em `/top/?t=day`
(**10** posts por subreddit, uma execução por company) e faz upsert em
`reddit_post`. Não há análise por IA.

### Falhas

- Cada job tenta até 3 vezes, com backoff exponencial. Depois disso,
  `job.status = failed` com o erro.
- Download de vídeo negado (link expirado) é falha definitiva: o post fica
  `analysis_status = failed` e o job pai segue.
- Perfil privado ou inexistente: a conta vira `status = not_found` e sai da
  sincronização, sem retry.
- Os números (50 posts, 30 dias, 10 por subreddit, horários) ficam em
  configuração.

## 7. MCP

> Detalhe completo (contratos das tools, prompts, erros, testes): `2026-10-14-mcp-design.md`.

### Autenticação

- O Supabase Auth atua como **servidor OAuth 2.1** (PKCE obrigatório) com
  **registro dinâmico de clientes** ligado. É o que ChatGPT, Claude.ai, Claude
  Code e Cursor usam para conectar.
- O `apps/mcp` é o recurso protegido: publica
  `/.well-known/oauth-protected-resource` apontando para o Supabase Auth e
  responde 401 com `WWW-Authenticate` quando falta token.
- O token recebido é um JWT do Supabase (com `client_id`). O `mcp` o valida como
  o `api` valida qualquer JWT e acessa o banco como o usuário, sob RLS.
- O `web` implementa a tela de consentimento usando os endpoints de aprovação e
  negação do Supabase, e a lista de apps conectados com revogação.
- Company: as tools usam a única company da pessoa; se ela tiver mais de uma
  (ou for superadmin), aceitam `company_id` opcional. Superadmin agindo numa
  company alheia grava `admin_access_log`.
- Cada chamada de tool grava `mcp_audit_log`.

### Tools

Definidas em `packages/core`, com schema Zod de entrada e saída. Cada tool chama
um caso de uso do `core`; o `mcp` só registra.

| Tool | Tipo | Faz |
|---|---|---|
| `list_accounts` | leitura | Conta própria, rivais e referências, com status e última sincronização |
| `get_account_overview` | leitura | Seguidores e crescimento no período |
| `list_posts` | leitura | Filtro por conta, tipo de conta, formato e período; ordena por views, outlier ou data |
| `get_post` | leitura | Post completo: métricas, curva de snapshots e análise |
| `search_posts` | leitura | Busca por semelhança (embedding da pergunta via Gemini) |
| `top_outliers` | leitura | Melhores posts acima da mediana, próprios ou de rivais, num período |
| `posting_time_performance` | leitura | Desempenho por dia da semana e horário de publicação |
| `list_reddit_posts` | leitura | Posts recentes, filtráveis por subreddit e score |
| `list_pipeline`, `get_pipeline_card` | leitura | Lê a pipeline |
| `add_account` | ação | Adiciona conta própria ou rival e dispara a ingestão; devolve `jobId` |
| `remove_account` | ação | Remove uma conta e seus posts |
| `sync_account` | ação | Força a sincronização de uma conta; devolve `jobId` |
| `analyze_post_url` | ação | Coleta e analisa um post avulso por link; devolve `jobId` |
| `reanalyze_post` | ação | Roda a análise de novo num post (com o modelo atual); devolve `jobId` |
| `delete_post` | ação | Apaga um post e sua análise |
| `get_job` | leitura | Status e progresso de um job; aceita `wait_seconds` (até 60) e espera terminar antes de responder |
| `add_subreddit`, `remove_subreddit` | ação | Gerencia subreddits |
| `create_pipeline_card` | ação | Cria um card a partir de uma ideia, com a origem da ideia |
| `update_pipeline_card` | ação | Escreve ou revisa o conteúdo e muda o status |
| `delete_pipeline_card` | ação | Remove um card |

### Prompts e recursos

As skills do content-engine viram **prompts do MCP**: comandos prontos que
aparecem no cliente da pessoa e orientam o modelo dela a usar as tools certas
com os frameworks do Gabriel.

| Prompt | Vem de | Orienta o modelo a |
|---|---|---|
| `gerar_ideias` | `content-ideator` | Ler outliers próprios e de rivais e o Reddit, propor ideias e criar cards |
| `escrever_roteiro_reel` | `content-scripter` | Escrever o roteiro de um card de Reel com a fórmula de hook e a regra das 3 batidas |
| `escrever_carrossel` | `content-scripter` (adaptado) | Escrever um carrossel slide a slide |
| `analisar_meu_conteudo` | `content-analyst` | Diagnosticar o que funciona nos próprios posts |
| `analisar_rivais` | `competitor-analyst` | Comparar rivais com a conta própria e achar lacunas |
| `pesquisa_do_dia` | `daily-content-researcher` | Cruzar o Reddit do dia com o nicho e sugerir pautas |
| `descobrir_rivais` | — | Sugerir rivais do nicho e cadastrá-los com `add_account` |

Os frameworks de `content-engine/reference/` (hooks, roteiro, psicologia) são
expostos como **recursos** do MCP e embutidos nos prompts que precisam deles.

## 8. Testes

- **Isolamento:** um usuário da company A não lê nem escreve nada da B; o
  superadmin lê, e o acesso fica registrado. Roda contra o Supabase local.
- **Casos de uso e tools:** cada um testado contra o banco local com tenants
  criados pelo próprio teste.
- **Workers:** Apify e Gemini são substituídos por fakes com fixtures gravadas.
  Cobre ingestão, sincronização, post avulso, Reddit, retry e `not_found`.
- **MCP:** teste de protocolo (listar tools e prompts, chamar tool com token
  válido, 401 sem token) e um teste manual de conexão real com ChatGPT e Claude.
- **Qualidade da análise:** no smoke test da coleta, 10 Reels já analisados no
  gabriel-ai são analisados de novo e comparados lado a lado (transcrição e
  hooks). Se a transcrição do Gemini perder feio, o Whisper volta só para a
  transcrição.

## 9. Ordem de construção

Cada etapa vira um plano separado.

1. **Fundação:** monorepo, Supabase local, schema completo com RLS, superadmin e
   origem, testes de isolamento, cadastro criando `profile` + `company`,
   esqueleto do `apps/api` com autenticação e contexto.
2. **Coleta:** pg-boss, Apify, Gemini, ingestão, sincronização diária, post
   avulso, Reddit, análise, ações de contas e subreddits no `core` com rotas no
   `api`, smoke test com comparação.
3. **Frontend:** app completo desenhado no Pencil — onboarding, Dashboard,
   Conexões, Biblioteca, Pipeline, Configurações, Admin — com as ações que
   faltam no `core` e no `api` (pipeline, reanalisar e apagar post, editar
   company).
4. **MCP:** por último, porque só orquestra os casos de uso que já existem.
   Teste de conexão OAuth com ChatGPT e Claude, `apps/mcp`, tools e prompts,
   telas de consentimento, apps conectados e "Conectar seu assistente".

## 10. Custos e limites

- Preços do Apify (plano Bronze, 2026-10): `apify/instagram-scraper` US$ 0,0023
  por resultado; `trudax/reddit-scraper-lite` US$ 0,0038 por resultado + US$ 0,02
  por execução.
- Estimativa: entrada de uma conta ~US$ 0,12; medição diária ~US$ 2 por conta
  por mês; Reddit ~US$ 6 por company por mês com 5 subreddits; post avulso
  ~US$ 0,002 mais a análise.
- Gemini: uma chamada por post analisado e uma por busca semântica. O custo real
  é medido no smoke test.
- O texto que o modelo da pessoa gera (ideias, roteiros) não custa nada para o
  autor.ai.
- **Sem limite de rivais ou subreddits no MVP.** Os custos são acompanhados e um
  limite entra depois, se precisar.
- O Reddit pode ser descontinuado: fica isolado (jobs, cliente e rotas
  próprios) para sair sem mexer no resto.

## 11. Riscos e pontos em aberto

- **Plano do ChatGPT:** conectores MCP próprios no ChatGPT exigem o "Developer
  Mode", que segundo fontes de terceiros só existe em alguns planos pagos.
  Verificar com o plano que os clientes usam antes de vender. No Claude.ai,
  conectores próprios também dependem do plano.
- **OAuth do Supabase é recente:** o plano do MCP começa com um teste real de
  conexão antes de construir as tools.
- **Jobs longos no MCP:** o modelo precisa acompanhar o job com `get_job`. Se o
  ChatGPT se perder nisso no teste real, reavaliamos (inclusive um chat interno).
- **Custo do Apify:** medido no smoke test da coleta antes de definir preço.
- **Instagram bloquear o scraping:** se o actor parar, a coleta para. Saída para
  a conta própria: OAuth da Meta. Para rivais não há alternativa oficial.
- **Download de vídeo:** a URL expira; a análise precisa rodar logo depois da
  coleta.
- **Tamanho do vídeo no Gemini:** vídeos acima do limite de envio direto vão
  pela API de arquivos do Gemini.

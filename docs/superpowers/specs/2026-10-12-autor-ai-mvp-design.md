# autor.ai — MVP: design

**Data:** 2026-10-12
**Status:** em revisão

## 1. Objetivo

O autor.ai é um SaaS que organiza a criação de conteúdo de um criador. Ele junta
três fontes de ideia — **os próprios posts**, **os posts dos rivais** e **o que
está em alta no Reddit** —, analisa tudo com IA e oferece um agente de chat que
discute esses dados e transforma ideias em roteiros numa pipeline.

O Gabriel vende mentoria e implementação por cima do SaaS (1 mês de suporte por
WhatsApp + ~2 calls). Por isso ele precisa entrar na conta de qualquer cliente.

O autor.ai começa do zero. O projeto `../gabriel-ai` serve só de referência
(schema, outlier por mediana, análise de vídeo, tools do MCP); nenhum código ou
estrutura é herdado por padrão.

### Dentro do MVP

- Um criador, uma marca, **só Instagram**, formatos **Reel e carrossel**.
- Conta própria conectada **pelo @** (scraping via Apify).
- Rivais e subreddits definidos no onboarding.
- Coleta inicial + medição diária + Reddit diário.
- Análise por IA de cada post (transcrição ou slides, hook, tema, estrutura, CTA,
  embedding).
- Dashboard, Conexões, Biblioteca, Chat, Pipeline, Admin.
- Agente de chat (Mastra + OpenAI) com tools sobre os dados da company.
- Servidor MCP expondo as mesmas tools, com token pessoal.

### Fora do MVP

LinkedIn, OAuth da Meta (Graph API), publicar no Instagram, gerar vídeo ou
imagem, organizações acima de company, convite de membros pela UI, cobrança e
cotas, API keys para a API pública, OAuth no MCP, feed automático de ideias.

## 2. Telas

### Onboarding (wizard)

1. Criar conta → cria `profile`, `company` e `company_user` (owner).
2. Informar o @ do Instagram → a ingestão começa em segundo plano.
3. Descrever o nicho em texto livre → a IA sugere 3–5 rivais e 3–5 subreddits;
   a pessoa remove, edita ou adiciona. Cada @ e subreddit sugerido é conferido
   (existe e é público) antes de ser salvo, porque o modelo pode inventar nomes.
4. Concluir → vai para o Dashboard, com o progresso da ingestão visível.

Na etapa 2, um botão "Conectar com Instagram (em breve)" aparece desabilitado,
para indicar o caminho do OAuth.

### Telas principais

| Tela | Conteúdo |
|---|---|
| **Dashboard** | Seguidores ao longo do tempo; views, curtidas e comentários por período; top posts e outliers recentes; desempenho por dia da semana e horário de publicação |
| **Conexões** | Conta própria e rivais: adicionar, remover, status da última sincronização, progresso de ingestão, erro da última falha. Subreddits: adicionar e remover. Tokens do MCP: gerar e revogar |
| **Biblioteca** | Abas **Meus posts / Rivais / Reddit**. Lista filtrável e ordenável (views, outlier, data). Detalhe do post: métricas, curva de snapshots, score de outlier, transcrição (Reel) ou slides (carrossel), análise. Botão **"Discutir com o agente"** |
| **Chat** | Conversa com o agente. Ideias aparecem como cards com o botão **"Mandar para a pipeline"**. Lista de threads |
| **Pipeline** | Kanban `Ideia → Roteiro → Pronto para gravar → Publicado`. Card de Reel: hook falado, hook na tela, batidas, CTA, instruções de gravação. Card de carrossel: editor slide a slide. Botão para o agente escrever ou revisar o roteiro do card. Em "Publicado", o card se liga a um post real |
| **Admin** (só superadmin) | Lista de companies, "entrar como", log de acessos |

## 3. Arquitetura

Monorepo **pnpm workspaces + Turborepo**, TypeScript em tudo. Os nomes de pacote
são neutros (`@repo/*`) para que o nome do produto possa mudar sem refactor.

```
apps/
  web/           Next.js (App Router) + Supabase Auth + Realtime
  api/           Hono, servidor contínuo: rotas /v1, agente com chat em streaming, workers da fila
  mcp/           servidor MCP (Streamable HTTP)
packages/
  db/            schema Drizzle e client; dono único do schema
  core/          regras de domínio e as tools
  agent/         Mastra: agente de chat, prompts, workflows
  jobs/          jobs do pg-boss e agendamentos
  integrations/  clientes Apify (Instagram, Reddit) e OpenAI (transcrição, visão, embeddings, chat)
  config/        tsconfig e eslint base
supabase/        migrations, seed, config da CLI
```

### Fronteiras

- **Leitura:** o `web` lê direto do Supabase com o JWT do usuário, protegido
  pela RLS.
- **Ações:** o `web` chama o `api` para tudo que tem efeito colateral ou envolve
  IA: ingerir, adicionar rival, chat, escrever roteiro.
- **Lógica:** `api` e `mcp` só autenticam e chamam o `core`. Nenhuma tool ou
  regra de negócio vive dentro de um transporte.
- **Acesso ao banco:** o `core` recebe `{ companyId, userId }` e acessa o banco
  **como o usuário** (`role=authenticated` com as claims do JWT, por transação),
  então a RLS vale para o agente e para o MCP. Só o `packages/jobs` (workers e
  as funções `enqueue*` que criam a linha de `job`) escreve com conexão
  privilegiada, para gravar dados coletados.
- **Schema:** o Drizzle descreve o schema; a Supabase CLI aplica as migrations
  numeradas em `supabase/migrations/`, que são a fonte da verdade.
- **API pública:** o próprio `apps/api`, versionada em `/v1`. No MVP ela atende
  o frontend autenticado por JWT.

### Deploy

- `web` no Vercel.
- `api` e `mcp` no Railway (dois serviços, mesmo repo).
- Supabase na nuvem.
- Local: `supabase start` (Docker).

### Stack de IA

- **Mastra** para o agente, a memória e os workflows.
- **OpenAI** para tudo: modelo principal no chat; modelo mini nas análises em
  massa (hook, tema, estrutura, leitura de slides por visão); modelo de
  transcrição da OpenAI para os Reels; embeddings de 1536 dimensões.
- Os nomes exatos dos modelos ficam em configuração (`packages/integrations`),
  não espalhados pelo código.

## 4. Modelo de dados

Toda tabela de domínio tem `company_id NOT NULL`, RLS ligada e policies que usam
`current_company_ids()`. Essa função `security definer` devolve as companies do
usuário, ou todas se `profile.is_platform_admin`. O papel `anon` não tem acesso
a nada.

### Tenancy

| Tabela | Colunas-chave |
|---|---|
| `profile` | `id` (= `auth.users.id`), `name`, `is_platform_admin` |
| `company` | `id`, `name`, `niche` (texto livre do onboarding) |
| `company_user` | `company_id`, `profile_id`, `role` (owner/admin/member) |
| `admin_access_log` | `admin_profile_id`, `company_id`, `action`, `created_at` |

No futuro, "organização" entra como camada acima de `company`, sem mudar as
tabelas de dados.

### Contas e métricas

| Tabela | Colunas-chave |
|---|---|
| `account` | `kind` (own/rival), `platform` (enum; só `instagram` no MVP), `handle`, `external_id`, `display_name`, `avatar_url`, `status` (active/not_found/paused), `last_synced_at`. Única por (`company_id`, `platform`, `handle`) |
| `account_snapshot` | `account_id`, `captured_at timestamptz`, `followers`, `following`, `post_count` |

### Posts

| Tabela | Colunas-chave |
|---|---|
| `post` | `account_id`, `external_id`, `format` (reel/carousel/image), `url`, `thumbnail_url`, `caption`, `posted_at`, `duration_seconds`, `is_pinned`, métricas mais recentes (`views`, `likes`, `comments`, `shares` — todas anuláveis: conta pode esconder curtidas e o Apify nem sempre traz shares), `metrics_updated_at`, `analysis_status` (pending/done/failed), `analysis_error`. Único por (`company_id`, `platform`, `external_id`) |
| `post_snapshot` | `post_id`, `captured_at timestamptz`, `views`, `likes`, `comments`, `shares`. Só cresce; nunca é sobrescrito |
| `post_analysis` | `post_id`, `model`, `transcript` (Reel), `slides jsonb` (carrossel/imagem), `spoken_hook`, `hook_framework`, `hook_structure`, `text_hook`, `visual_hook_graphic`, `visual_hook_movement`, `visual_hook_layout`, `visual_format`, `audio_hook_structure`, `audio_hook_specifics`, `topic`, `topic_summary`, `content_structure`, `cta`, `embedding vector(1536)`. Re-análise cria linha nova. Campos seguem o `analyze-content` do content-engine |

A view `post_with_score` (`security_invoker`) calcula o outlier: views do post
dividido pela mediana das views dos 20 posts anteriores da mesma conta. Com
menos de 5 posts anteriores, o score é nulo ("sem base"). Faixas: ≥5 viral,
≥2 hit, ≥1.5 acima da média.

### Reddit

| Tabela | Colunas-chave |
|---|---|
| `subreddit` | `name`, `is_active` |
| `reddit_post` | `subreddit_id`, `external_id`, `title`, `body`, `score`, `num_comments`, `url`, `posted_at`. Único por (`company_id`, `external_id`) |

### Pipeline

| Coluna de `pipeline_card` | Detalhe |
|---|---|
| `status` | `idea` / `script` / `ready` / `published` |
| `format` | `reel` / `carousel` |
| `title` | — |
| `source_type` | `own` / `rival` / `reddit` / `free` |
| `source_post_id`, `source_reddit_post_id` | origem da ideia, quando houver |
| `content jsonb` | Reel: `{ spoken_hook, on_screen_hook, beats[], cta, recording_notes }`. Carrossel: `{ slides: [{ title, body }], cta }` |
| `published_post_id` | liga o card ao post real |
| `position` | ordem dentro da coluna |

O formato de `content` é validado por um schema Zod em `packages/core`.

### Agente

Threads e mensagens ficam na memória do Mastra, gravada no mesmo Postgres. O
`resourceId` de cada thread é o `companyId`. Não há tabela própria de chat.

### Operação

| Tabela | Colunas-chave |
|---|---|
| `job` | `kind`, `status` (queued/running/succeeded/failed), `progress`, `total`, `error`, `account_id` (opcional), `started_at`, `finished_at` |
| `mcp_token` | `profile_id`, `token_hash`, `name`, `last_used_at`, `revoked_at` |
| `mcp_audit_log` | `token_id`, `tool`, `created_at` |

A fila é o pg-boss, que vive no seu próprio schema. A tabela `job` existe para a
UI acompanhar o progresso pelo Realtime.

## 5. Fluxos de coleta

### Ingestão de conta (própria ou rival)

1. `POST /v1/accounts` cria a `account` e um `job` do tipo `ingest_account`, e
   enfileira.
2. O worker chama o Apify `instagram-scraper` (perfil + últimos **50** posts).
   Grava `account_snapshot`, faz upsert de `post` e grava o primeiro
   `post_snapshot` de cada post.
3. Para cada post, enfileira um `analyze_post` separado:
   - **Reel (análise completa):** baixa o vídeo; transcreve o áudio
     (`audioUrl` do Apify); extrai com ffmpeg 3 frames dos primeiros 3 s e
     1 frame a cada 5 s depois disso, até 10 frames; o modelo mini com visão
     lê transcrição, legenda e frames e devolve os campos de `post_analysis`
     (hook falado, framework e estrutura do hook, hook em texto, hook visual,
     formato visual, hook de áudio, tema, resumo, estrutura, CTA).
   - **Carrossel:** o modelo mini lê as imagens dos slides por visão e extrai
     texto e estrutura de cada slide, além de tema, resumo e CTA.
   - **Imagem única:** tratada como carrossel de um slide.
   - Gera o embedding (de `topic_summary` + hook) e grava `post_analysis`.
4. `job.progress` sobe a cada post analisado.

O vídeo é baixado para um diretório temporário, processado e apagado; só a URL
e a análise ficam guardadas. Como o link do vídeo expira, a análise roda logo
depois da coleta. O `apps/api` roda num container com ffmpeg instalado.

### Sincronização diária

Agendada no pg-boss (por exemplo, 4h no fuso de São Paulo).

1. Enfileira um `sync_account` para cada `account` com `status = active`.
2. O worker busca os posts recentes no Apify. Grava `account_snapshot` e um
   `post_snapshot` para cada post publicado nos **últimos 30 dias**. Posts mais
   antigos não são mais medidos.
3. Posts novos ganham `analyze_post`. Se um post novo da conta própria for
   publicado e houver cards em `ready`, a UI sugere a ligação.

### Reddit diário

Para cada `subreddit` ativo, roda o Apify `trudax/reddit-scraper-lite` em
`/top/?t=day` (**10** posts) e faz upsert em `reddit_post`. Não há análise por IA nessa
etapa: o agente filtra quando a pessoa conversa.

### Falhas

- Cada job tenta até 3 vezes, com backoff exponencial.
- Depois disso, `job.status = failed` e o erro aparece em Conexões.
- Perfil privado ou inexistente: a conta vira `status = not_found` e sai da
  sincronização.
- Os números (50 posts, 30 dias, 10 por subreddit, horário) ficam em
  configuração.

## 6. Agente, tools e MCP

### Tools

Ficam em `packages/core/tools`. Cada uma tem schema Zod de entrada e saída e
recebe `{ companyId, userId }`.

| Tool | Faz |
|---|---|
| `get_account_overview` | Seguidores e crescimento no período, para a conta própria ou um rival |
| `list_posts` | Filtro por conta, origem, formato e período; ordenação por views, outlier ou data |
| `get_post` | Post completo: métricas, curva de snapshots e análise |
| `search_posts` | Busca por semelhança via embedding |
| `top_outliers` | Melhores posts acima da mediana, próprios ou de rivais, num período |
| `posting_time_performance` | Desempenho por dia da semana e horário de publicação |
| `list_reddit_posts` | Posts recentes, filtrável por subreddit e score |
| `list_pipeline`, `get_pipeline_card` | Lê a pipeline |
| `create_pipeline_card` | Cria um card a partir de uma ideia, com a origem |
| `update_pipeline_card` | Escreve ou revisa o conteúdo e muda o status |
| `add_rival` | Adiciona um rival e dispara a ingestão |

Nenhuma tool usa service role.

### Agente de chat

- Fica em `packages/agent` e roda dentro do `apps/api`.
- O prompt de sistema reúne o nicho da company, um resumo da conta e os
  frameworks portados de
  `../gabriel-ai/workspace/systems/content-engine/reference/` (psicologia de
  hook, regra das 3 batidas, estrutura de Reel e de carrossel).
- Ideias saem como bloco estruturado (`{ title, format, angle, source }`). O
  frontend as mostra como card com "Mandar para a pipeline", que chama
  `create_pipeline_card`.
- "Discutir com o agente" na Biblioteca abre um thread novo com o post anexado.
- O chat responde em streaming por `POST /v1/chat`.

### Servidor MCP

- Expõe exatamente as tools do `core`.
- Auth no MVP: token pessoal gerado em Conexões. Só o hash fica no banco, e o
  token vale para uma company. O MCP resolve token → `profile` + `company` e
  chama as tools como esse usuário.
- Cada chamada vai para `mcp_audit_log`.

### Superadmin

Quando o superadmin usa "entrar como", o `web` passa a operar na company
escolhida e grava uma linha em `admin_access_log`. As ações do agente e das tools
feitas nesse modo carregam o `userId` do superadmin.

## 7. Testes

- **Isolamento:** um usuário da company A não lê nem escreve nada da B; o
  superadmin lê, e o acesso fica registrado. Roda contra o Supabase local.
- **Tools:** cada tool é testada contra um banco com seed.
- **Workers:** Apify e OpenAI são substituídos por fixtures gravadas. Cobre
  ingestão, sincronização, Reddit, retry e `not_found`.
- **Agente:** teste de fumaça garantindo que as tools estão registradas com
  schema válido. A qualidade das respostas é avaliada manualmente no MVP.

## 8. Ordem de construção

Cada etapa vira um plano separado. O backend vem primeiro e é provado por testes
e chamadas à API, sem tela. As telas são desenhadas no Pencil (`.pen`) em
paralelo e só viram plano de frontend depois que o design estiver fechado.

1. **Fundação:** monorepo, Supabase local, schema completo com RLS e
   superadmin, testes de isolamento, Supabase Auth com criação de `profile` +
   `company` no cadastro, esqueleto do `apps/api` com autenticação por JWT e
   contexto `{ companyId, userId }`.
2. **Coleta:** pg-boss, clientes Apify e OpenAI, ingestão, sincronização
   diária, Reddit, análise de Reel e carrossel, tabela `job`, rotas de contas e
   subreddits.
3. **Frontend:** a partir das telas desenhadas no Pencil — onboarding,
   Dashboard, Conexões, Biblioteca, Pipeline (CRUD manual, com as rotas da
   pipeline), Admin. O Chat entra como tela vazia ou fica para o plano 4.
4. **Agente e MCP:** tools do `core`, agente Mastra, `POST /v1/chat` em
   streaming, tela de Chat, ações do agente na pipeline, sugestão de rivais e
   subreddits a partir do nicho, `apps/mcp` com tokens pessoais. O agente não
   depende do MCP: os dois consomem as mesmas tools do `core`.

## 9. Custos e limites

- Preços do Apify (plano Bronze, 2026-10): `apify/instagram-scraper` US$ 0,0023
  por resultado; `trudax/reddit-scraper-lite` US$ 0,0038 por resultado + US$ 0,02
  por execução.
- Estimativa: entrada de uma conta ~US$ 0,12; medição diária ~US$ 2 por conta
  por mês; Reddit ~US$ 6 por company por mês com 5 subreddits.
- **Sem limite de rivais ou subreddits no MVP** (decisão do Gabriel). Os custos
  são acompanhados e um limite entra depois, se precisar.
- O Reddit pode ser descontinuado: fica isolado (jobs, cliente e rotas
  próprios) para sair sem mexer no resto da coleta.

## 10. Riscos e pontos em aberto

- **Custo do Apify:** 50 posts na ingestão mais a medição diária de 30 dias, por
  conta, por company. Precisamos medir o custo real no plano 2 antes de definir
  o preço do produto.
- **Instagram bloquear o scraping:** se o actor do Apify parar, a coleta para.
  O caminho de saída é o OAuth da Meta para a conta própria; para rivais não
  há alternativa oficial.
- **Download de vídeo:** a URL de vídeo do scraping expira; a análise precisa
  rodar logo depois da coleta.

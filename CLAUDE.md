# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## O que é

**artify** (antes autor.ai; repo GitHub `ogabrielbarbosa/artify`, projeto Vercel `artify`; sobram com o nome antigo só o Supabase Cloud e o Fly, fora de uso) — SaaS que organiza a criação de conteúdo de um criador. Coleta e
analisa fontes de ideia (próprios posts, posts de rivais) e faz toda manhã a
**pesquisa do dia** (X, Reddit, notícias e GitHub Trending → Top 10 de ideias).
A pessoa usa por **dois canais equivalentes**: o **app web** (criar, editar,
apagar e visualizar tudo) e o **servidor MCP** conectado ao próprio
ChatGPT/Claude (as mesmas ações em conversa, e é lá que ideias e roteiros são
gerados). Não há chat no app. O backend coleta, analisa (Gemini), guarda e
publica pela API oficial nas contas conectadas; não gera vídeo nem imagem com IA, salvo as imagens das páginas do Canva (Gemini, a pedido do assistente);
slides num formato fixo (os slides de carrossel e documento saem do formato
único, o Tweet, com a marca e o visual da pessoa, em `packages/render`).

O Gabriel vende mentoria/implementação por cima do SaaS, por isso existe o
**superadmin** que entra em qualquer company.

**Design do MVP — leia antes de mexer em qualquer coisa:**
[`docs/superpowers/specs/2026-10-12-autor-ai-mvp-design.md`](docs/superpowers/specs/2026-10-12-autor-ai-mvp-design.md).
Telas, schema, fluxos de coleta, tools e ordem de construção estão lá; este
arquivo só guarda as regras que valem em todo turno.

`../gabriel-ai` é **só referência** (schema, outlier por mediana, análise de
vídeo, tools de MCP, frameworks em `workspace/systems/content-engine/`). Nada é
herdado por padrão.

## Supabase

- **O banco é o Supabase auto-hospedado na VPS do Gabriel** (desde 2026-11-17; o Supabase Cloud
  `nvswhfklyjhkyplpzlop` foi bloqueado por excesso de egress e saiu de uso): serviço Coolify
  `supa-artify` (uuid `roih772zok28jm80bnk5uyls`, projeto Coolify `artify`), Postgres 17, em
  https://supa-artify.sharkenapps.com. O Postgres **não tem porta pública**: api e MCP falam com ele
  pela rede interna do Coolify (`supabase-db-roih772zok28jm80bnk5uyls:5432`, conexão direta). Do Mac,
  abra um túnel: `ssh -fN -L 55440:<ip do container>:5432 vps` (ip:
  `docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' supabase-db-roih772zok28jm80bnk5uyls`).
  Senha do `postgres` e chaves (anon/service) nas variáveis do serviço no Coolify
  (`SERVICE_PASSWORD_POSTGRES`, `SERVICE_SUPABASEANON_KEY`, `SERVICE_SUPABASESERVICE_KEY`).
- **Migrations:** escreva em `supabase/migrations/` e aplique com
  `pnpm exec supabase db push --db-url "postgresql://postgres:<senha>@127.0.0.1:55440/postgres?sslmode=disable"`
  (pelo túnel). Nunca edite o banco remoto à mão.
- **Storage:** o bucket público `avatars` (fotos de perfil das contas) é criado
  por migration; só os workers escrevem nele, com a service role.
- **Config de Auth** (self-hosted não lê o `config.toml`): variáveis do serviço no Coolify
  (`GOTRUE_SITE_URL`, `ADDITIONAL_REDIRECT_URLS`, `API_EXTERNAL_URL` = `https://supa-artify.sharkenapps.com/auth/v1`,
  `SMTP_*`) e, no compose do serviço, OAuth server (registro dinâmico, consentimento em
  `/oauth/consentimento`), MFA TOTP, OTP de 8 dígitos e `GOTRUE_JWT_ISSUER`. As rotas abertas do OAuth
  (`/auth/v1/oauth`, `/.well-known/oauth-authorization-server/auth/v1` etc.) foram acrescentadas à mão em
  `/data/coolify/services/roih772zok28jm80bnk5uyls/volumes/api/kong.yml` (igual ao `supa-sharken`).
  O bloco `[remotes.autor-ai]` do `config.toml` é histórico.
- **Backup:** `pg_dumpall` diário às 3h15 em `/root/backups/supa-artify/` (14 dias,
  `/root/backups/supa-artify.sh`). Cópia da nuvem no dia da migração em `/root/backups/artify-migracao/`.
- **Testes automatizados não rodam na nuvem:** eles criam e apagam usuários e
  dados e fazem `db reset`. Rodam num Supabase local descartável
  (`pnpm exec supabase start`, projeto `creatorhub`, portas 553xx, sem
  confirmação de e-mail — o `config.toml` local continua valendo só para isso).
  O seed e o `@repo/db/testing` recusam `DATABASE_URL` que não seja `127.0.0.1`/`localhost`.

## Arquitetura

Monorepo **pnpm workspaces + Turborepo**, TypeScript. **Não usa o devkit** do
gabriel-ai (nada de `.devkit/`, gates, `/spec`, `/adr`); o processo é o
Superpowers, abaixo.

| Caminho | O que é |
|---|---|
| `apps/web/` | Next.js (App Router) + Supabase Auth + Realtime |
| `apps/api/` | Hono, servidor contínuo (Fly.io): `/v1` para o web, workers pg-boss |
| `apps/mcp/` | Servidor MCP (Streamable HTTP), OAuth 2.1 via Supabase Auth |
| `apps/video-editing/` | App de desktop "artify" (Electron + React/Tailwind, macOS, fora do workspace pnpm): login com a conta do artify, Meus conteúdos (a pipeline, leitura pelo Supabase com o JWT), editor de vídeo (estúdio do HyperFrames com a marca), Voz (motor do VoiceStudio: Kokoro e VoxCPM2, clonar e criar voz) e **Canva** (editor de carrossel, seção abaixo); ver o README dela |
| `apps/extension/` | Extensão do Chrome (WXT, MV3): adiciona perfis de inspiração do Instagram e do LinkedIn |
| `packages/core/` | Casos de uso (ações e consultas), tools e prompts do MCP |
| `packages/jobs/` | Jobs do pg-boss, análise de posts, agendamentos |
| `packages/integrations/` | Apify (Instagram, Reddit, X) e Gemini; `createTrendsSource` (X e GitHub Trending) e `AI.searchWeb` (Google Search); `downloadDocument`/`extractPdfText`/`extractHtml` (base de conhecimento); nomes de modelo vêm do env |
| `packages/render/` | Slides do carrossel no formato único (árvore de layout por slide → satori + sharp → JPEG 1080×1350; pdf-lib → PDF do documento), 10 fontes e Twemoji embutidos; puro, sem banco. Entradas `@repo/render/hash` (tipos, `CarouselDesign`, `deckHash`/`deckStale`, limites), `@repo/render/fit` (avisos de corte e do método, sem satori), `@repo/render/layout` (a medida no navegador, sem satori: o editor em DOM) e `@repo/render/browser` (o satori no navegador; hoje sem uso no web, desde que o "Ver como vai sair" saiu). O `core` importa só `hash` e `fit`; o web, `hash` e `layout` (no Web Worker) |
| `packages/db/` | Schema Drizzle + client; dono único do schema |
| `supabase/` | Migrations numeradas (fonte da verdade), seed, config |

### Regras que valem sempre

- **Um caso de uso, dois transportes.** Ações e consultas vivem em
  `packages/core`; o `apps/api` (app web) e o `apps/mcp` (modelo da pessoa) só
  autenticam, montam o `RequestContext` e delegam — nunca reimplementam regra.
- **Tenancy por `company_id` + RLS** em toda tabela de domínio, via
  `current_company_ids()` (inclui todas se `profile.is_platform_admin`). O
  `core` acessa o banco **como o usuário**; só `packages/jobs` (workers e
  `enqueue*`) escreve com conexão privilegiada. Nenhuma tool usa service role.
- **Exceção: catálogo global de perfis.** `social_profile` não tem `company_id`:
  um perfil por `(platform, handle)` e por `(platform, external_id)` quando
  conhecido, ligado por `account.social_profile_id` (trigger `security definer`
  no insert ou update de `handle`/`platform`; o worker completa no
  `refreshProfile` e resolve troca de @). RLS sem policies: só workers e
  `suggest_social_profiles` leem; nenhuma company vê o que outra usa. A função
  só roda como `service_role`/`postgres`: quem chamar passa por `packages/jobs`
  (o `core` é `app_user` e não executa) ou exige nova decisão.
- **Papéis no banco:** o `core` escreve como `app_user` (via `withUser`, com as
  claims do usuário); `authenticated` (PostgREST/web) só lê. Coluna nova
  editável precisa de `grant update (col) ... to app_user`; view nova precisa de
  `security_invoker = true`. Policies: select `to authenticated, app_user`,
  escrita `to app_user`, e usam `public.current_profile_id()` (o `app_user` não
  enxerga o schema `auth`, então nada de `auth.uid()` direto).
- **Origem em tudo que é criado:** `account`, `pipeline_card`, `research_run` e
  `job` gravam `origin` (`web`/`mcp`/`automation`/`api`), `origin_detail` e
  `created_by`, vindos do `RequestContext`.
- **Leitura pelo Supabase, ação pela API:** o `web` lê direto com o JWT; tudo
  com efeito colateral ou IA passa pelo `apps/api`.
- **Séries temporais só crescem:** `account_snapshot` e `post_snapshot` usam
  `captured_at timestamptz` e nunca são sobrescritos; `post_analysis` é
  versionado por `model`.
- **Drizzle descreve, Supabase CLI aplica.**
- **IA é Gemini**, para analisar posts (vídeo inteiro, slides, embeddings de
  1536 dimensões) e, desde 2026-10-20 (decisão do Gabriel), para a pesquisa do
  dia: planejar buscas, pesquisar notícias com Google Search (grounding) e
  avaliar/ranquear ideias. Nunca gera roteiro. Imagem só para as páginas do Canva (`set_canvas_image`, modelo em `GEMINI_MODEL_IMAGE`; exceção por decisão do Gabriel em 2026-12-03); no carrossel do formato único, nunca. Não há OpenAI, Mastra nem
  ffmpeg. Não trocar de provedor sem decisão explícita do Gabriel.
- **Ações em `packages/core/src/actions`**, recebendo `ActionDeps`; chegam à
  fila só pelo `JobsPort` (o `core` não importa `@repo/jobs`). O transporte liga
  o port com `createJobsPort` do `@repo/jobs`.
- **`packages/jobs` é o único escritor privilegiado** (workers e `enqueue*`,
  conexão que ignora a RLS); nada fora dele grava sem `withUser`.
- **Multiplataforma (Instagram + LinkedIn).** `creator` é a pessoa (`own` ou
  `rival`; uma `own` por company) e agrupa uma `account` por rede;
  `account.creator_id` só é nulo em `reference`; uma conta `own` por rede.
  Dados próprios de cada rede ficam em `platform_data jsonb`
  (`account`, `account_snapshot`, `post`). `pipeline_card` tem `platform` e
  `sibling_group_id` (cards irmãos, um por rede). Formatos: Instagram post
  `reel|carousel|image` e card `reel|carousel`; LinkedIn post/card
  `text|image|document|video`. `post_media_kind(platform, format)` decide a
  análise (vídeo, slides ou texto). Score por rede (`score_metric`): views no
  Instagram; engajamento = likes + 2·comentários + 3·compartilhamentos no
  LinkedIn.
- **Uma `PlatformSource` por rede** em `packages/integrations`
  (`createPlatforms`); os jobs usam `deps.platforms[account.platform]`. Actors
  do LinkedIn: `harvestapi/linkedin-profile-scraper` e
  `harvestapi/linkedin-profile-posts`. O `core` normaliza handle/URL com
  `detectProfile`/`detectPost` e nunca importa `integrations`.
- Nomes de pacote neutros (`@repo/*`), sem o nome do produto.
- Apify e Gemini nunca são chamados em teste: use fakes com fixtures gravadas.

## Comandos

Requer **Node 22** (`.nvmrc`): rode `nvm use` antes; pnpm 10 vem do corepack.

```bash
pnpm install
pnpm exec supabase start                       # só para os testes: stack local descartável (creatorhub)
pnpm exec supabase db reset                    # só local: reaplica migrations
pnpm typecheck                                 # turbo, todos os pacotes
pnpm test                                      # turbo; precisa da stack local de pé
pnpm build
pnpm --filter @repo/db test test/tenancy.test.ts   # um arquivo de teste só (sem `--`)
pnpm dev                                       # sobe tudo: api :8787, mcp :8788/mcp e web :3100, contra a nuvem
pnpm --filter @repo/api dev                    # só a API (lê o .env)
curl -s localhost:8787/v1/health               # {"ok":true}
pnpm --filter @repo/mcp dev                    # só o MCP
pnpm --filter web dev                          # só o web em :3100 (WEB_PORT=... muda; 3000/3001 costumam estar ocupadas)
```

Em dev, a api e o mcp carregam o `.env` da raiz (gerado do `.env.cloud`; modelo
em `.env.example`). Em produção as variáveis vêm do `fly.toml` e dos `fly secrets`. Produção: `pnpm build && pnpm --filter @repo/api start`
(`node dist/server.js`).

| Variável | O que é |
|---|---|
| `DATABASE_URL` | Postgres. Na nuvem, **session pooler (porta 5432) ou conexão direta**; o transaction pooler (6543) quebra o pg-boss (LISTEN/NOTIFY, advisory locks) |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `PORT` | Auth do web e porta da api (padrão 8787) |
| `WEB_ORIGIN` | Origens do app web liberadas no CORS de `/v1/*`, separadas por vírgula (padrão `http://localhost:3000`) |
| `EXTENSION_ORIGINS` | Origens da extensão (`chrome-extension://<id>`) liberadas no CORS de `/v1/*`, separadas por vírgula (padrão nenhuma) |
| `WEB_PUBLIC_URL` | URL pública do app web (padrão `http://localhost:3100`): o link do editor de carrossel (`editor_url`). Também no MCP, onde é obrigatória com `NODE_ENV=production` |
| `ENABLE_WORKERS` | Padrão `true`: sobem os workers do pg-boss e as rotinas diárias, e as cinco abaixo viram obrigatórias. O `.env.example` vem com `false` (a api ainda enfileira) |
| `COLLECTION_PAUSED` | Padrão `false`. `true` na api pausa toda busca (Apify, pesquisa do dia, comentários, métricas oficiais), automática ou manual: os jobs fecham como `collection_paused`. Publicação e o resto seguem. Mudou → reinicie a api |
| `APIFY_TOKEN` | Apify (Instagram, Reddit e X) |
| `SUPABASE_SERVICE_ROLE_KEY` | Obrigatória com `ENABLE_WORKERS=true`. Só os workers usam, para subir a foto de perfil no bucket público `avatars` do Storage; nunca o web nem o MCP |
| `GEMINI_MODEL_IMAGE` | Opcional: modelo que gera imagem no Canva. Na api (workers) gera; no MCP só liga/desliga o pedido por prompt (sem ele, `set_canvas_image` aceita só URL). Limite `CANVAS_IMAGE_DAILY_LIMIT = 30` por company por dia (dia de São Paulo) |
| `GEMINI_API_KEY`, `GEMINI_MODEL_ANALYSIS`, `GEMINI_MODEL_EMBEDDING` | Gemini; os nomes de modelo vêm só do env. Com chave e modelo de embedding, a busca semântica funciona mesmo com `ENABLE_WORKERS=false`; sem eles responde `503 not_configured` |
| `DB_POOL_MAX` (5), `BOSS_POOL_MAX` (4) | Conexões por instância: postgres.js + pool do pg-boss |
| `DOWNLOAD_MAX_BYTES` (200 MB) | Teto do download de mídia; acima disso o post fica `failed` |
| `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI` | Instagram API with Instagram Login (app ID/secret do **Instagram**, não do Facebook); redirect `https://<api>/v1/connections/instagram/callback` (a origem dele também monta o `authorizeUrl`) |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `LINKEDIN_REDIRECT_URI` | LinkedIn OAuth (OIDC + `w_member_social`); redirect `https://<api>/v1/connections/linkedin/callback` |
| `CONNECTION_ENCRYPTION_KEY`, `CONNECTION_ENCRYPTION_KEY_PREVIOUS` | 32 bytes base64 (`openssl rand -base64 32`), AES-256-GCM dos tokens; a `_PREVIOUS` só na rotação. Uma rede só fica disponível com as três dela **e** a chave; sem elas `503 not_configured`. A `SUPABASE_SERVICE_ROLE_KEY` também liga a mídia do card (Storage) |

- **Pesquisa do dia** (`packages/jobs/src/research/`, spec
  `docs/superpowers/specs/2026-10-20-pesquisa-do-dia-design.md`): cron
  `daily_research` às 4h (`America/Sao_Paulo`, no lugar do `daily_reddit`; junto do
  `daily_profiles` (seguidores) e do `daily_sync` (métricas dos posts), todos às 4h; a pesquisa
  cobre o dia anterior) enfileira
  `research_day` por company com contexto (nicho, bio de conta `own` ou post próprio
  analisado) e sem outro na fila. O contexto inclui o perfil de negócio
  (`ResearchContext.business`, `businessLines`). Gemini planeja as buscas
  e os subreddits do dia (não há cadastro de subreddits; `subreddit` e
  `reddit_post` ficam no banco, mas nenhuma ação escreve neles; os grants seguem), coleta X,
  Reddit, notícias (`deps.ai.searchWeb`) e GitHub (`deps.trends`), avalia e grava `research_run`,
  `research_item` e `research_idea` (Top 10). `JobDeps.trends` sai de
  `createTrendsSource(APIFY_TOKEN)` com `ENABLE_WORKERS=true`. Escrita só pelos
  workers; "Pesquisar agora" é `POST /v1/research/run` / `run_daily_research`.
  Ideia vira card por `pipeline_card.source_research_idea_id`.
- **Perguntas do público** (`audience_question`, spec
  `docs/superpowers/specs/2026-10-23-e-comentarios-e-carrossel-design.md`): cron
  `daily_comments` às 3h enfileira `collect_comments` por conta `own` do
  Instagram com conexão oficial e escopo de comentários; lê os comentários dos
  posts dos últimos 30 dias (`listComments` do cliente oficial), guarda o
  mínimo em `audience_comment` (sem autor, 90 dias, só workers veem) e o
  Gemini agrupa em perguntas/pedidos/objeções/elogios. Entram na pesquisa do
  dia ("Perguntas do seu público"), na tool `list_audience_questions` /
  `update_audience_question` e no painel da aba Pesquisa do dia. LinkedIn
  fora (sem API de comentários).
- **Carrossel desenhado:** `render_carousel` (tool, `POST
  /v1/pipeline/:id/render` → `{ jobId, slideCount }`, "Gerar imagens" no editor) desenha os slides
  do card no **formato único** (Tweet: foto, nome, @, verificado, título e texto) com o visual efetivo
  gravado no payload do job, e grava os JPEGs (e o PDF do documento do LinkedIn) em `card_media`,
  substituindo os anteriores. No documento só o PDF vira `card_media` (a regra de publicação do
  LinkedIn não aceita imagem); as miniaturas vêm de `carousel_render.slide_paths`. O worker baixa as
  fotos dos slides do bucket `carousel-photos` (service role; a que falhar sai com o aviso
  `photo_missing`) e grava `carousel_render.design` e `content_hash = deckHash({ design, slides
  (title, body, photo_id), cta })`; job antigo sem `design` usa o efetivo atual. As colunas legadas
  `carousel_render.template`/`style`/`template_id` (NOT NULL) recebem valores fixos. Texto que não cabe
  desce a escada de 8 degraus e, no fim, corta com aviso (`*_truncated` com `overflow_chars`). Nunca IA de imagem.
- **Visual do carrossel (`CarouselDesign`, spec
  `docs/superpowers/specs/2026-10-24-i-carrossel-formato-unico-design.md`):** cores livres
  (`background`, `text`, `muted`, `accent`, `photo_text`, `overlay`), fontes (`FONTS`: 10, OFL, título e
  texto separados), tamanhos, entrelinha, alinhamento, posição e chaves de layout (`show_header`,
  `show_verified`, `show_counter`, `cover_hint`). Camadas: padrão do sistema ← visual da marca
  (`carousel_look`, um por company) ← override do card (`pipeline_card.carousel_design`, só as chaves
  que diferem). `parseDesign`/`mergeDesign`/`diffDesign` em `@repo/render/hash`; destaque com
  `**trecho**`. "Desatualizadas" = `deckStale` (igual no core e no web): hash diferente ou render sem
  `design` (de antes do formato único). **Fotos:** biblioteca `carousel_photo` por company (só as com
  `ready`; o cron `carousel_photo_cleanup` das 3h50 apaga objeto e linha das não concluídas há mais de 24 h), bucket privado `carousel-photos` (10 MB, JPEG e PNG), upload só no app por URL assinada
  (`POST /v1/carousel-photos` → PUT → `…/:id/complete`; `DELETE /v1/carousel-photos/:id`); o slide
  guarda `photo_id`. Os templates (`carousel_template`, `carousel_style`, `carousel_template_id`)
  ficam no banco sem leitura nem escrita (a tabela cai num ciclo seguinte); não há tela de lista:
  `/carrosseis` e `/carrosseis/templates` redirecionam para `/pipeline`.
- **Editor de carrossel** (`/carrosseis/[id]`, `apps/web/src/components/carousel/deck/`; abre pelo botão
  "Abrir editor" no rodapé do card da pipeline, só em carrossel e documento — `cardEditorHref` em
  `PipelineCard.tsx`, o editor de reel vem depois; o "Voltar" leva a `/pipeline?card=<id>`): o slide é
  desenhado em **DOM** a partir da mesma árvore de layout do worker (`@repo/render/layout` num Web
  Worker, `lib/render/layout.worker.ts`; fontes de `public/render/`, copiadas pelo
  `scripts/copy-render-assets.mjs` com o `hb.wasm`); clicar no texto edita no lugar (salva com
  debounce, blur e `pagehide`). No app a pessoa edita **texto e visual** (painel Visual: presets, cores,
  tipografia, layout, foto do slide, "Usar como padrão da marca"; legenda e CTA na gaveta); a
  **estrutura** (criar, tirar, reordenar slides) é só pelo MCP. A barra mostra título, ícone da rede, bolinha
  do status (leva à pipeline), "Claude editando" (espiral, só ao vivo) e "Baixar imagens" (gaveta com
  Gerar de novo / Baixar todas). Os slides têm `id` (`s_` + 8); cada
  escrita grava `card_activity` (Realtime, 30 dias) e o editor aberto mostra o Claude **ao vivo**:
  digitação animada do texto novo, segue o slide que o Claude mexe, esqueleto nos slides do plano
  (`outline_set`) com corpo vazio, selo "novo" e, se a pessoa está no mesmo campo, conflito com
  "Ver · Usar o do Claude". API: `PATCH /v1/pipeline/:id/slides/:slideId` (`title`, `body`,
  `photoId`), `PATCH …/carousel` (`cta`, `caption`), `PATCH …/carousel-design` (`patch`, `reset`,
  `promote`), `PUT /v1/carousel-look`; `carousel-from` (cria um carrossel a partir de outro card) segue na api, sem botão no web. O painel
  do card na pipeline só mostra os slides. Tools: `get_carousel_kit` (visual da marca e do card,
  fontes, presets, fotos, `fit_hints`, `rules` do método, `editor_url`), `set_carousel_outline` (a
  lista de títulos: mantém, cria e tira), `set_carousel_slide` (+ `photo_id`, `after_slide_id`),
  `remove_carousel_slide`, `reorder_carousel_slides`, `set_carousel_design` (`scope` `card` ou
  `company`, `reset`, `promote`) e `render_carousel`. Toda escrita devolve `warnings` (corte,
  `low_contrast` e os do método: `cover_over_10_words`, `body_over_15_words`, `over_8_slides`); avisos
  nunca bloqueiam. O playbook `escrever_carrossel` segue o **método do Noe** (formato, 3 capas para
  escolher, plano com `set_carousel_outline`, slide a slide, CTA "Comenta **PALAVRA**" no último
  slide). `WEB_PUBLIC_URL` (api e MCP) monta o `editor_url`.

**Fixtures do Apify** (`packages/integrations/fixtures/`) hoje são
**sintéticas** (nomes de campo reais do actor). Para gravar reais (custa
centavos no Apify):
`APIFY_TOKEN=... IG_PRIVATE_HANDLE=... pnpm --filter @repo/integrations exec tsx scripts/record-fixtures.ts`.
As do **LinkedIn** também são sintéticas; para gravar reais, o mesmo comando com
`LI_HANDLE=<handle>`. As da **pesquisa do dia** (`tweets-search.json`,
`github-trending.html`, `gemini-grounding.json`) também são sintéticas; para
gravar tweets e o HTML do GitHub: `TWEET_QUERY="claude code min_faves:100"` no
mesmo comando (só esse modo roda e termina).

### Web (`apps/web`)

Next.js **16** (App Router): a API mudou em relação ao que você conhece (ex.:
`src/proxy.ts` no lugar de `middleware.ts`). Antes de escrever código Next, leia
o guia em `apps/web/node_modules/next/dist/docs/` e respeite as depreciações.

```bash
pnpm --filter web dev          # :3100 (WEB_PORT muda), contra a nuvem; precisa da api em :8787
pnpm --filter web test         # vitest (Supabase e api mockados)
pnpm --filter web e2e          # Playwright/chromium; sobe api (ENABLE_WORKERS=false) e web, ou reaproveita os de pé
pnpm --filter web gen:types    # src/lib/database.types.ts a partir da stack local
pnpm seed:dev                  # só no Supabase local: usuário de teste + superadmin com dados
```

- **O web lê pelo Supabase e age pela API:** leituras direto no PostgREST com o
  JWT (sempre filtrando por `company_id` do workspace: a RLS é teto, não
  filtro, e o superadmin enxerga todas); toda escrita é `fetch` para o
  `apps/api` (`authenticated` não escreve).
- Env em `apps/web/.env.local` (modelo em `apps/web/.env.example`):
  `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
  `NEXT_PUBLIC_API_URL` (`http://localhost:8787`) e `NEXT_PUBLIC_MCP_URL`
  (`http://localhost:8788/mcp`, mostrada em `/conexoes/assistente`). A api libera a origem
  do web no CORS por `WEB_ORIGIN`.
- **Apps conectados** (`/conexoes/assistente`) usam a API de grants do Supabase Auth com a
  sessão do próprio usuário (`auth.oauth.listGrants`/`revokeGrant`), sem chave
  de serviço; o último uso vem do `mcp_audit_log` filtrado por `profile_id`.
- `pnpm seed:dev` apaga e recria `dev@teste.dev` (company com conta própria,
  rivais, referência, cards e uma pesquisa do dia) e `dev-admin@teste.dev` (superadmin
  com outra company), e grava `DEV_USER_EMAIL`/`DEV_USER_PASSWORD` (e as do
  admin) no `.env.local`, que é gitignored. O seed é `apps/web/e2e/seed.ts` e
  recusa rodar se o `DATABASE_URL` não for `127.0.0.1`/`localhost`.
- **E2E:** a stack local tem de estar de pé e os pacotes construídos
  (`pnpm build`). O global-setup refaz o seed `e2e-…@teste.dev` a cada rodada e
  salva as sessões em `apps/web/e2e/.auth/` (gitignored). Sem workers, jobs
  ficam na fila: o E2E confere o estado "na fila", não a coleta. Só roda na
  stack local (playwright e seed recusam `DATABASE_URL`/`SUPABASE_URL` fora de
  `127.0.0.1`/`localhost`); sobe a própria api (8787, ou `E2E_API_PORT`; com porta diferente de 8787, a
  `NEXT_PUBLIC_API_URL` do ambiente também tem de apontar para ela) e o web
  (3000), que precisam estar livres, e não lê o `.env` da raiz.
- **Landing em `/`** (spec `2026-10-28-landing-e-verde-design.md`): `app/page.tsx` + `components/landing/`, igual ao
  frame "autor.ai · Landing" (nome antigo) do `untitled.pen` (conteúdo incluso); pública (o `proxy.ts` libera só o `/` exato).
  Deslogado: Entrar + Começar grátis; logado: só "Abrir o app". O **dashboard é `/dashboard`** (`APP_HOME` em
  `lib/safe-next.ts`: destino padrão do login, do onboarding e do PWA `start_url`). Marca verde-limão `#e4ff57`.
- **Seletor de rede:** global, via `?rede=` (`apps/web/src/lib/platform.ts`);
  sem o parâmetro = todas.
- **Celular e PWA** (spec `2026-10-25-mobile-e-pwa-design.md`): abaixo de `md` (768 px) o shell é
  `MobileHeader` (logo + menu da conta com Configurações/Admin) e `BottomNav` (4 abas; some no editor de
  carrossel, `hidesBottomNav`). Regras: campo com 16 px abaixo de `md` (`max-md:text-body-lg`, senão o
  iPhone dá zoom), alvo de toque ≥ 40 px com a variante `coarse:` (`@custom-variant` no `globals.css`),
  `pt-safe`/`pb-safe` (`env(safe-area-inset-*)`, `viewportFit: 'cover'`) em tudo preso nas bordas, e
  tabela larga vira cartões com `useIsMobile()` (Coletas, Admin; a Biblioteca fica na grade). Pipeline:
  uma coluna por tela com snap e "Mover para…" no card (`planMoveTo`). PWA sem service worker:
  `app/manifest.ts`, ícones gerados do logo (`lib/brand-icon.tsx`: `app/icon.tsx`, `apple-icon.tsx`,
  `app/icons/[name]`), fora do `proxy.ts`; "Instalar app" no menu da conta (`useInstallPrompt`:
  convite do Chrome ou passo a passo do iOS). O nonce do OAuth vai também ao `localStorage` (a volta
  pode cair numa janela do navegador fora do app); sem nonce → `motivo=other_window`. E2E do celular:
  `e2e/mobile.spec.ts` (iPhone 13 no Chromium).
- Mudou `[auth]` no `supabase/config.toml` (ex.: redirects)? Reinicie a stack
  do creatorhub: `pnpm exec supabase stop && pnpm exec supabase start`.

### MCP (`apps/mcp`)

```bash
pnpm --filter @repo/mcp dev        # http://localhost:8788/mcp, contra a nuvem
pnpm --filter @repo/mcp test       # protocolo, isolamento, auditoria, revogação (stack local de pé)
pnpm --filter @repo/mcp test:e2e   # OAuth de ponta a ponta no Chromium (precisa do `pnpm build`)
```

- Servidor MCP **Streamable HTTP sem estado** em `/mcp` (só `POST`; `GET`/`DELETE`
  → 405), com proteção contra DNS rebinding (hosts aceitos: o de
  `MCP_PUBLIC_URL`, localhost/127.0.0.1 na porta local e os de
  `MCP_ALLOWED_HOSTS`) e corpo de no máximo 1 MB (acima → 413). Metadata OAuth
  (RFC 9728) em `/.well-known/oauth-protected-resource`; healthcheck em `/health`.
- **Pesquisa do dia no MCP:** `get_daily_research` (`date` opcional) e
  `run_daily_research`; `create_pipeline_card(s)` aceita
  `source_research_idea_id`. Saíram `list_reddit_posts`, `add_subreddit`,
  `remove_subreddit` e `sync_reddit`; `get_workspace` não lista subreddits.
- **Perfil de negócio** (tabela `business_profile`, 1:1 com company; o nicho
  segue em `company.niche`): tools `get_business_profile` e
  `update_business_profile` (patch parcial; `PATCH /v1/business-profile` no
  web; no onboarding, dois passos de negócio, Negócio e Conteúdo pulável;
  Configurações → Meu negócio mostra 11 campos e "Mais detalhes" fechado;
  `publish_platforms`/`tools` só pelo MCP; spec
  `2026-10-23-g-negocio-enxuto-design.md`). `get_workspace`
  devolve `business_profile: { filled, summary }`; os playbooks começam por
  "0. Leia o perfil".
- **Plataforma no MCP:** as tools aceitam `platform`; `get_workspace` devolve
  `platforms`, `me.profiles` e os rivais agrupados por pessoa. Tools de pessoa
  e adaptação: `list_creators`, `link_account_to_creator`, `adapt_pipeline_card`.
  Os prompts recebem `plataforma`; há o `escrever_post_linkedin`.
- **Playbooks:** a tool `get_playbook` devolve o método passo a passo de
  qualquer um dos 10 prompts (inclui `desenvolver_ideia`, o ideador: desenvolve
  um card de ideia, via pesquisa, em N cards de variação). É o caminho para o
  assistente da pessoa, ChatGPT inclusive, achar o método sem depender de
  prompts MCP; as `instructions` do servidor e o `playbooks` do `get_workspace`
  listam todos. É `companyFree`: não exige nem resolve company.
- **Biblioteca de hooks** (`hook_library`, migration `20261022000001`): catálogo
  global, sem `company_id`, com os 404 hooks do Kallaway e o top 100 do Noe
  (`source` `kallaway`/`noe`), `hook_structure` normalizado nas 7 estruturas da
  análise (`raw_structure` guarda o rótulo original). Só leitura para
  `authenticated`/`app_user`; os workers completam o `embedding` na fila
  `embed_hooks` (singleton, enfileirada quando os workers sobem). Tool
  `search_hooks` (`companyFree`): busca por significado com Gemini, ou os mais
  vistos da estrutura sem ele. Os playbooks de roteiro, carrossel, LinkedIn,
  ideias e variações usam a biblioteca para propor hooks.
- **Brief de desempenho** (`content_brief`, versionado por rede): o "brief para
  roteiro" que `analisar_meu_conteudo` guarda com `save_content_brief`;
  `get_content_brief` e `get_workspace.content_briefs` o expõem, os playbooks
  de ideia e roteiro o leem e a pesquisa do dia o usa no plano e na avaliação.
- **Calendário e legenda:** `pipeline_card.planned_for` (data planejada; filtro
  `planned_from`/`planned_to` no `list_pipeline`, campo "Publicar em" no
  editor do web) e `caption` no `content` de reel e carrossel. Playbook
  `planejar_semana` monta a semana nos melhores horários e grava as datas.
- **Análise mais rica:** `post_analysis` ganhou `content_type` (`Demo`/`Tutorial`/`Take`),
  `hook_score` (1–10), `strengths`, `weaknesses` e, no vídeo, `words_per_minute`,
  `cuts_first_10s` e `energy`; carrossel grava `hook_structure` e `text_hook`.
  `list_posts`/`top_outliers` trazem estrutura do hook, formato visual, estrutura
  e duração; `get_post` traz a avaliação.
- **Métricas de evolução (C1):** curva do post em 1/3/7/14/28 dias
  (`post_growth`, `post_growth_baseline`, `post_value_at_day`; snapshot mais
  recente dentro da tolerância do marco, senão nulo; base = mediana dos até 20
  posts anteriores da conta com o marco, nula com menos de 5), em
  `get_post.growth`, no `list_posts` com `at_day` (e `sort: at_day`) e no
  detalhe do post. A janela do sync segue em 30 dias (decisão do Gabriel,
  2026-10-23). Seguidores líquidos por dia em `followers_daily` (dashboard e
  `get_account_overview.followers_by_day`).
- **Pesquisa e variações:** `pipeline_card.research` (markdown, até 50 000
  caracteres) e `parent_card_id` (card de origem da variação). As tools de
  criar card aceitam os dois; `update_pipeline_card` aceita só
  `append_research` (nunca `research`). `get_pipeline_card` devolve `research`,
  `parent_card_id` e `children`. Códigos novos: `missing_argument` e
  `invalid_args`.
- **Erros de tool** voltam com `isError: true`, texto `[código] orientação` (e
  as opções, no `company_required`) e `_meta: { code, detail?, options? }`,
  **sem** `structuredContent`: o client do SDK valida o `structuredContent`
  contra o `outputSchema` mesmo em erro e lançaria.
- `get_job` aceita `wait_seconds` 0–60, mas espera no máximo 45 s (abaixo do
  timeout de 60 s dos clientes); ainda em andamento, o texto pede outra chamada.
- **Env:** `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `PORT` (8788),
  `MCP_PUBLIC_URL` (URL pública **sem** `/mcp`, padrão `http://localhost:8788`,
  **obrigatória com `NODE_ENV=production`**; entra no `resource` do metadata e
  no `WWW-Authenticate`, então tem de ser a URL que o assistente enxerga),
  `WEB_PUBLIC_URL` (URL do app web, **obrigatória com `NODE_ENV=production`**: monta o
  `editor_url` do editor de carrossel), `MCP_ALLOWED_HOSTS` (opcional: `Host` extras aceitos, `host[:porta]`
  separados por vírgula), `DB_POOL_MAX` (5), `BOSS_POOL_MAX` (2) e os
  `GEMINI_*` opcionais (só a busca semântica; sem eles, `not_configured`). O MCP
  só enfileira: os workers rodam no `apps/api`.
- **OAuth:** o authorization server é o OAuth 2.1 do Supabase Auth
  (`[auth.oauth_server]` no `config.toml`: registro dinâmico ligado,
  consentimento em `/oauth/consentimento` do web). O `/mcp` só aceita token com
  `client_id` (o token de sessão do web leva 401, e o `/v1` recusa token OAuth).
  Além da assinatura, confere a sessão no Auth (`auth.getUser`) com cache de
  até 60 s por token: revogar a concessão em `/conexoes/assistente` corta o acesso em no
  máximo um minuto.
- Cada `tools/call` grava `mcp_audit_log` (sem argumentos), indexado por
  `(profile_id, client_id, created_at)` para o histórico de Apps conectados.
- **Configurar uma vez** (spec `2026-10-23-b-configurar-uma-vez-design.md`):
  onboarding de 5 passos (`ONBOARDING_STEP` em `OnboardingShell.tsx`: redes —
  os cartões de Minhas redes, OAuth com volta em `/onboarding?passo=1` ou o
  @/link no modo limitado (F) —, inspiração, negócio, conteúdo e "Assistente",
  verde na primeira linha do `mcp_audit_log` da pessoa; `?passo=` acima de 5
  cai no último); checklist na home para quem pulou, com links para
  `/conexoes` e `/conexoes/assistente`. **Guia de voz:** `business_profile.voice_guide` (≤4 000) com
  `voice_guide_source` `auto`/`manual`; o job `voice_guide` (Gemini, prompt em
  `packages/jobs/src/voice/prompts/`) roda depois da análise de posts `own`
  (debounce de 15 min, singleton por company) e grava só se a pessoa nunca
  editou; trechos citados são conferidos contra os posts. Tools:
  `get_business_profile` traz o guia, `update_business_profile` aceita
  `voice_guide` (vira `manual`), `regenerate_voice_guide` (job; no web,
  `POST /v1/business-profile/voice-guide`). `voice_guide_post_count` é só do
  worker (trigger zera no insert do `app_user`). **Cota:**
  `public.week_quota(company)` (seg–dom SP, meta = piso de `weekly_videos`)
  alimenta `get_workspace.week_quota` e o quadro. `descobrir_rivais` segue o
  5/3/2 (micro/macro/outlier, ≥25k no Instagram e ≥10k no LinkedIn) e
  `list_accounts` traz `outliers_3x`/`scored_posts`.
- **Teste manual pendente:** conectar o ChatGPT (Developer Mode → conector com
  a URL pública `https://<mcp>/mcp`) e o Claude.ai (Settings → Connectors →
  custom connector com a mesma URL), fazer o OAuth e chamar `get_workspace`.
  Só dá depois do deploy (precisa de URL pública e das contas do Gabriel); o
  e2e local cobre o fluxo, não as manias de cada cliente.

### Ciclo de aprendizado (sub-projeto A)

Spec `docs/superpowers/specs/2026-10-23-a-ciclo-de-aprendizado-design.md`.

- **Brief semanal automático:** cron `weekly_brief` às segundas 5h
  (`America/Sao_Paulo`) → `weekly_brief_company` (`exclusive`, `singletonKey` =
  company, sem linha em `job`) por company com ≥ 8 posts próprios maduros
  (14 d, com outlier e análise vigente) numa rede, na janela de 90 d. O handler
  agrega em TypeScript (`packages/jobs/src/brief/`), pede só o texto ao Gemini
  (prompt em `packages/jobs/src/brief/prompts/`) e grava `content_brief` com
  `origin 'automation'`/`origin_detail 'weekly_brief'`, `created_by` nulo e
  `input_fingerprint`. Pula a rede se o fingerprint não mudou ou se há brief
  manual de menos de 7 dias. `get_content_brief` e `get_workspace.content_briefs`
  dizem `automatic`.
- **Resultado do card:** `list_pipeline`/`get_pipeline_card` trazem `result`
  (post ligado por `published_post_id`: multiplicador, faixa, views ou
  engajamento, `maturing` com menos de 14 dias); tool `get_pipeline_results`
  agrega por fonte, arquétipo, formato e original × variação. O web mostra o
  multiplicador no card publicado e o bloco Resultado no editor.
- **Card parado:** `get_workspace.stale_cards` (ideia/roteiro/pronto sem edição
  há mais de 7 dias, sem contar card planejado para o futuro; até 5) e selo
  "parado há N d" no quadro (`apps/web/src/lib/pipeline.ts`).
### Conexão oficial e publicação (D)

Spec `docs/superpowers/specs/2026-10-23-d-conexao-oficial-e-publicacao-design.md` (com os ajustes do roadmap
`2026-10-23-releitura-noe-roadmap-design.md`: mídia até 50 MB e compressão no navegador).

- **Conexões** (`platform_connection`, uma por company e rede, ligada à conta
  `own`): Instagram API with Instagram Login (`graph.instagram.com`) e LinkedIn
  OAuth (OIDC + `w_member_social`). Token AES-256-GCM
  (`CONNECTION_ENCRYPTION_KEY`, rotação com `_PREVIOUS`); só `packages/jobs`
  lê e escreve (`getConnectionToken`, `completeConnection`, `reportConnectionFailure`); `authenticated`/
  `app_user` leem só colunas sem segredo e a view `platform_connection_public`.
  Tela `/conexoes` (Minhas redes, F). OAuth: `POST /v1/connections/:platform/start` (JWT) devolve a URL da rede com o
  `state` assinado e um `nonce` que a aba guarda no `sessionStorage`; a rede volta para
  `GET /v1/connections/:platform/callback`, que **só repassa** `code`/`state` para a página
  `/conexoes/retorno` do web (a antiga `/conectar/redes/retorno` fica um ciclo); quem conclui é `POST /v1/connections/:platform/complete`, com o JWT
  de quem começou (`sub === state.u`), acesso à company do state e o mesmo `nonce` (contra login-CSRF).
  A mesma conta da rede ativa em company alheia (sem ser membro nem superadmin) → `409 account_in_use`.
  `returnTo` só `/conexoes` (e, por um ciclo, `/conectar/redes`) ou `/onboarding[?passo=N]`;
  deauthorize e exclusão de dados da Meta em `/v1/connections/instagram/{deauthorize,data-deletion}`
  (a exclusão anonimiza a conexão e grava `data_deletion_request`; a URL devolvida à Meta é a de status,
  `GET /v1/connections/instagram/data-deletion/:code`).
  `refresh_connections` às 3h renova o Instagram 15 dias antes; LinkedIn pede reconexão (`expiring_soon`).
- **Mídia do card** (`card_media`, bucket privado `card-media` de **50 MB**,
  `<company>/<card>/<id>.<ext>`): upload do navegador por URL assinada da api
  (`POST /v1/pipeline/:id/media` → PUT no Storage → `…/complete`); regras em `@repo/db/publishing`
  (subpath puro, o navegador importa). Instagram só JPEG (o web converte no canvas); vídeo acima de 50 MB
  (e `.mov` no LinkedIn) é comprimido **no navegador** com o mediabunny (WebCodecs), sem ffmpeg no servidor.
  O MCP lista, não anexa. `card_media_cleanup` às 3h30 esvazia a lixeira (`card_media_trash`), só 2 h depois
  de apagada a linha (`purge_after`: a URL de upload venceu, então reenvio tardio também sai).
- **Publicação:** `pipeline_card.publish_status` (`none|scheduled|publishing|published|failed`),
  transições só pelo `JobsPort` (`requestPublish`, `schedulePublish`, `cancelPublish`, privilegiado).
  `publish_due` a cada 5 min → `publish_card` (exclusivo por card, lease, checkpoints em `publish_state`);
  nunca republica: container `PUBLISHED` recupera pela lista, ambíguo vira
  `publish_unconfirmed` e só sai com `force`, que só o app dá (caixa "Conferi e o post não saiu"; o MCP não tem `force`). Mais de 6 h atrasado → `missed_schedule`. No LinkedIn o post
  entra pelo `sync_account` 20 min depois e `linkPublishedCards` liga ao card pelo texto e pela hora.
  Tools `list_card_media`, `schedule_publication`, `publish_now`, `cancel_publication` (confirmar com a pessoa);
  `get_workspace.connections`, `publish`/`media_count` no `get_pipeline_card`/`list_pipeline`.
- Meta e LinkedIn nunca são chamados em teste (fixtures em
  `packages/integrations/fixtures/official/`).

### Conexões unificada (F)

- `/conexoes` tem abas por rota (`app/(app)/conexoes/layout.tsx`): Minhas redes (`/conexoes`),
  Assistente (`/conexoes/assistente`, o antigo `/conectar`) e Coletas (`/conexoes/coletas`); volta do
  OAuth em `/conexoes/retorno`. A antiga aba Inspiração foi para a Base de conhecimento
  (`/conexoes/inspiracao` → `/base?aba=perfis`, redirect 307). `/conectar` e
  `/conectar/redes` são redirects (307) no `next.config.ts`, com a query. Não há mais CTA
  "Conectar assistente" na sidebar.
- A conta própria entra **só** pela conexão oficial (`NetworkAccountCard`, um cartão por rede): o
  cartão tem Conectar (sem conexão, vencida ou desfeita) ou Desconectar, e nada mais (sem Reconectar,
  Trocar @, Sincronizar perfil nem Coletar histórico: o `daily_sync` e o `daily_profiles` das 4h
  atualizam). Conectar o Instagram com outro @ troca a conta própria (o OAuth prova o acesso; a antiga
  sai com os posts). O @/link sem conexão ("modo limitado") só aparece com o servidor sem as chaves
  da rede (local e testes). **LinkedIn só com o botão** (spec `2026-10-25-linkedin-so-oauth-design.md`):
  o OIDC não devolve o endereço do perfil, então o `complete` grava a conexão com `account_id` nulo,
  `picture_url` e `profile_status = 'searching'` e enfileira `match_linkedin_profile`; o worker busca por
  nome no Apify (`harvestapi/linkedin-profile-search-by-name`, `createLinkedInProfileSearch`), compara o
  id da foto (`linkedinImageId`) e, se um só bate, liga pelo caso de uso `attachLinkedInProfile` do core
  (`JobDeps.attachLinkedInProfile`, ligado no `server.ts` da api). Senão `needs_confirmation` com até 3
  `profile_candidates` e o cartão mostra "É um destes?" (`POST /v1/connections/linkedin/profile`
  `{ handle | profileUrl }`). Até ligar o perfil, publicar no LinkedIn dá `not_connected`; `/v1/me.hasConnection`
  conta para a trava do onboarding. O `profileUrl` no `start` (handle no `state`, campo `h`) segue
  aceito por um ciclo. Avisos de nome (OIDC × perfil coletado, Instagram × LinkedIn) por `sameName` no web.
- Instagram conectado e ativo com `instagram_business_basic`: `ownSourceFor` (`packages/jobs/src/connections/own-source.ts`)
  faz `collectAccount`, `refreshProfile` e `reanalyzePost` lerem o oficial (`listMedia`,
  `createInstagramOfficialSource`, views/shares dos posts novos pelos insights, snapshot `official`);
  o Apify só enriquece (bio, link, categoria, catálogo e o vídeo de reel com áudio licenciado, que a
  Meta omite). Conexão caiu (auth/permissão/cota) → Apify no mesmo run. LinkedIn: posts e perfil
  seguem no Apify; o oficial identifica e publica. `get_workspace.me.profiles[].source`.

### Coletas (I)

Spec `docs/superpowers/specs/2026-10-24-i-coletas-detalhe-e-cancelar-design.md`.

- **Cancelar:** `job_status` ganhou `canceled` (+ `job.canceled_at`/`canceled_by`). `cancelJob` do `core`
  (`POST /v1/jobs/:id/cancel`, tool `cancel_job`) só aceita `ingest_account`, `sync_account`, `analyze_url`,
  `sync_profile`, `collect_comments` e `research_day` em `queued|running` (senão `not_cancelable`, 409);
  `JobsPort.cancelJob` (`packages/jobs/src/cancel.ts`) roda `public.cancel_job()` e cancela no pg-boss, por
  SQL em `pgboss.job`, o envio da fila do kind e os `analyze_post` daquele `jobId` que não começaram.
  Cooperativo: os handlers conferem `isCanceled` em checkpoints (a coleta de conta grava o que já veio e
  não enfileira análise; o post fica `pending`). `startJob`/`markJobRunning`/`finishJob`/`failJob` e o
  `increment_job_progress` nunca mexem em job `canceled`. `get_job` termina a espera em `canceled`.
- **Itens brutos:** `job_item` (só workers gravam; `authenticated`/`app_user` leem pela RLS) guarda, por
  item que a rede devolveu em `ingest_account`/`sync_account`/`analyze_url`, o `raw` (`Post.raw` das
  fontes; acima de 256 KB vira `{truncated, bytes}`), a `position` e o `fate` (`new`, `existing`,
  `skipped_old`, `skipped_pinned`); a análise vem do `post` ligado. Retry regrava os do job. Cron
  `job_item_cleanup` às 3h45 apaga com mais de 30 dias. Comentários e perfil não gravam bruto (o de
  comentários traz o autor).
- **Web:** cada linha do Histórico de coletas abre `/conexoes/coletas/[id]` (`JobDetail`): status ao vivo,
  progresso, "Cancelar coleta" com confirmação inline, itens com filtro por destino e "Ver bruto" (JSON,
  copiar, abrir na rede).

### Extensão do navegador

Spec `docs/superpowers/specs/2026-10-28-extensao-inspiracao-design.md`.

- **`apps/extension`** (WXT, MV3, sem React): tudo no **popup** (nada desenhado na página). Numa aba de perfil,
  mostra "Perfil da página" com Adicionar e, no Instagram, "Perfis que ele segue" com caixas, "Selecionar todos",
  "Carregar mais" (50 por vez) e "Importar N perfis" (um `POST` por vez). LinkedIn só o perfil. O content script
  (`entrypoints/page.content.ts`, `src/content/page-handlers.ts`) responde ao popup (`page:info`,
  `page:following`) usando a **API web do Instagram** na própria aba, com o login da pessoa
  (`src/lib/instagram.ts`: `web_profile_info`, que o Instagram limita com 429, e na falta o HTML do perfil
  com `profilePage_<id>`; a lista é `/api/v1/friendships/<id>/following/`). Não é API oficial: mudou, a lista
  para e o Adicionar (só URL) segue. Grava pelo mesmo `POST /v1/accounts` (`kind: 'rival'`) com
  `x-client: extension` → `origin_detail = 'extension'`. Permissões: `storage` e `activeTab`.
- **Login com sessão própria:** o popup abre `/extensao/conectar?ext=<id>` no web; a página chama
  `POST /v1/extension/link` (service role: `generateLink` magic link, nenhum e-mail sai) e entrega só o
  `tokenHash` à extensão (`externally_connectable`; só ids da lista `NEXT_PUBLIC_EXTENSION_ID`, nunca um `?ext=` qualquer); o service worker faz `verifyOtp` e guarda a sessão em
  `chrome.storage.local`. Nunca reaproveita a sessão do web (a rotação de refresh token derrubaria um dos dois).
  Sem `SUPABASE_SERVICE_ROLE_KEY` → `503 not_configured`.
- Content scripts e popup não têm token: falam com o service worker (`src/background/handlers.ts`). Os handles
  já adicionados vêm do Supabase com o JWT (`account` da company, `kind = 'rival'`), cache de 60 s.
- **Id:** a `key` do `wxt.config.ts` fixa o id `eldibeblgoimijjibdljehhdgoabfgmm` (dev). Build: `WXT_API_URL`,
  `WXT_WEB_URL`, `WXT_SUPABASE_URL`, `WXT_SUPABASE_ANON_KEY` (`apps/extension/.env`, gitignored; modelo em
  `.env.example`). `pnpm --filter extension build` → carregar `apps/extension/.output/chrome-mv3` em
  `chrome://extensions` (modo do desenvolvedor → "Carregar sem compactação"); `pnpm --filter extension zip` para a loja.
- Testes: `pnpm --filter extension test` (vitest + jsdom; respostas do Instagram sintéticas, com os nomes de campo reais).

### Pendente antes de produção (extensão)

- Api: `EXTENSION_ORIGINS` no `[env]` do `fly.toml` e `fly deploy --remote-only` (a service role já está lá).
- Web (Vercel): `NEXT_PUBLIC_EXTENSION_ID` e `NEXT_PUBLIC_EXTENSION_STORE_URL`; merge em `main`.
- Chrome Web Store (conta de desenvolvedor): `pnpm --filter extension zip` com os `WXT_*` de produção; no primeiro
  envio a loja dá a chave pública do item: trocar a `key` do `wxt.config.ts` por ela e atualizar o id em
  `EXTENSION_ORIGINS` e `NEXT_PUBLIC_EXTENSION_ID`. Textos da loja, justificativa das permissões e política de
  privacidade (só lê a página que a pessoa abre; só envia o @ e o nome escolhidos).
- Teste manual com a conta do Gabriel: conectar, adicionar um perfil do Instagram, um do LinkedIn e importar 3 da
  lista de seguidos; conferir em `/conexoes/inspiracao`. As rotas do Instagram foram conferidas na conta dele em
  2026-10-28 (a lista respondeu; `web_profile_info` deu 429, daí o HTML como reserva).

### Canva (carrossel no app de desktop)

Spec `docs/superpowers/specs/2026-11-30-canva-carrossel-design.md`, plano `docs/superpowers/plans/2026-11-30-canva-carrossel.md`.

- **Doc** em `pipeline_card.canvas` (nulo = carrossel do formato único antigo): páginas com elementos soltos
  (texto, imagem, forma, perfil) em px de uma página de 1080 de largura; cores e fontes apontam para o tema
  (`$text`, `$title`…). Módulo puro `@repo/render/canvas` (`canvas.ts`, `canvas-styles.ts`): `parseCanvas`,
  `applyOps` (operações atômicas; `el.set` mescla por campo; alvo sumido é ignorado), `canvasHash`,
  `ratiosFor` (Instagram 1:1/4:5), `estimateOverflow`, `SYSTEM_STYLES` (twitter, editorial, bold, minimal).
  Estilos da pessoa em `canvas_style`; `company.canvas_enabled` liga quando ela entra pelo app (`POST /v1/canvas/enable`).
- **Core** `actions/canvas.ts`: `createCanvas`, `applyCanvasOps` (card travado, `card_activity` `canvas_set`),
  `getCanvas`/`getCanvasKit`, `completeCanvasExport` (grava `canvas_export.hash` só se for o do doc atual),
  estilos. As ferramentas do carrossel antigo recusam card do Canva (`use_canvas`); `schedulePublication`,
  `publishNow` e o worker `publish_card` recusam imagens desatualizadas (`canvas_not_exported`).
- **API** `routes/canvas.ts`; **MCP** `get_canvas_kit`, `create_canvas`, `set_canvas_page`, `edit_canvas`,
  `remove_canvas_page`, `reorder_canvas_pages`; `get_workspace.canvas_enabled` e o playbook `escrever_carrossel`
  decidem entre Canva e o formato antigo. As imagens só saem do app (com o carrossel aberto); o site só mostra
  o estado e manda abrir no app.
- **Estilo Impacto e imagens** (spec `docs/superpowers/specs/2026-12-03-canva-estilo-com-imagens-design.md`): estilo de
  sistema `impacto` (fonte de título `archivo-expanded`: Black largo e SemiBold, apertados, ver `packages/render/fonts/README.md`;
  layouts `cover` (personagem recortado, apoio embaixo do título), `cover_lead` (apoio em cima do título e linha menor
  opcional em `body`), `cover_photo` (foto de fundo escurecida; fundo `$text` sem foto), `content`, `end`; o @ é o
  perfil `variant: 'handle'`, que desenha o fio até a borda). Espaços de
  imagem no doc: elemento de imagem com `slot`, `brief`, `cutout`, `required` e `pending` (o hash do doc ignora
  `pending`); fundo que é espaço (`background.slot`) é sempre obrigatório. Trocar de layout leva foto e `pending` pelo
  `slot`, inclusive entre elemento e fundo. Tool `set_canvas_image` (URL pública ou prompt) → `POST /v1/pipeline/:id/canvas/images` → job
  `canvas_image` (download seguro de `@repo/integrations`, ou geração no Gemini com `GEMINI_MODEL_IMAGE`; teto de
  pixels; uma por vez (fila com concorrência 1); liga a foto ao espaço pelo `pending`, `element_gone` se ele sumiu; falha
  definitiva ou tentativas esgotadas tiram o `pending` pelo `clearCanvasImage`). Limite
  `CANVAS_IMAGE_DAILY_LIMIT = 30` por company por dia (dia de São Paulo; o `quota_exceeded` volta no próprio pedido).
  Migration `20261203000100_canva_imagens.sql` (fotos PNG, origem
  da foto, job, custo na categoria `canvas_image`). **Recorte no app:** helper Swift/Vision (`apps/video-editing/native/cutout`, macOS 14+,
  `build/bin/cutout`, `npm run cutout`, compilado com `-target <arch>-apple-macos14.0`) recorta o fundo; sem pessoa,
  macOS antigo ou helper que não abre usa a foto original. A exportação espera os recortes ficarem prontos (não
  espera com a publicação agendada).

### Pendente antes de produção (Canva)

- Feito em 2026-11-30: `db push` da `20261130000100` e `0200`, `main` em `a712e9a`, deploy da `artify-api` e depois
  da `artify-mcp` no Coolify, Vercel publicou o web.
- Teste manual: entrar no app com a conta real, pedir no Claude.ai "cria o carrossel do card X no Canva" e ver
  chegando ao vivo; conferir `card_media` e publicar um carrossel de teste.

### Pendente antes de produção (Canva imagens)

- `supabase db push` da `20261203000100_canva_imagens.sql` (só soma); `GEMINI_MODEL_IMAGE` na `artify-api` e na
  `artify-mcp` (Coolify); deploy da api e depois do MCP (um build por vez na VPS); merge em `main` (web); novo
  build do app (`apps/video-editing`, que compila o helper `cutout` e precisa do Xcode command line tools).
- Conferir o preço da geração de imagem no Gemini (ai.google.dev/pricing) e gravar em `usage_price` (migration).
- Teste manual: no Claude.ai, "cria um carrossel no estilo Impacto sobre landing page lenta", ver as páginas e as
  imagens chegando no app e o recorte acontecendo; exportar e conferir o JPEG.

### Base de conhecimento

Spec `docs/superpowers/specs/2026-10-29-base-de-conhecimento-design.md`.

- **Menu (2026-10-29):** Dashboard, **Meus posts** (`/biblioteca`, só os posts próprios, sem abas),
  **Base de conhecimento** (`/base?aba=pesquisa|perfis|conteudos|artigos`: Pesquisa do dia, Perfis de
  inspiração, Conteúdos dos perfis e Artigos e PDFs), Pipeline e Conexões. As duas telas são o
  `LibraryScreen` (`components/library/`) com `page="meus"|"base"`; o estado vive em `lib/library-url.ts`.
  `/biblioteca?aba=pesquisa|inspiracao|rivais|referencias|reddit` redireciona para `/base` (307, com a query).
- Na aba **Artigos e PDFs**, a `KnowledgeSection`: a pessoa cola o link de um artigo,
  PDF ou página (Scholar, SciELO, CAPES, blog) ou usa "Enviar PDF". Cada item é lido **uma vez**: sem tema,
  busca nem sincronização.
- `knowledge_item` (company + RLS; o `app_user` só insere o pedido e apaga, o resto é do worker): arquivo no
  bucket privado `knowledge-files` (50 MB, PDF e HTML), metadados do Gemini, texto inteiro (`content`, até
  1 milhão de caracteres; `no_text` em PDF escaneado), `content_sha256` único entre os prontos (duplicata →
  `failed`/`duplicate`) e embedding de título + resumo (`search_knowledge`, `security invoker`).
- Job `collect_knowledge` (`packages/jobs/src/handlers/collect-knowledge.ts`): `downloadDocument` de
  `@repo/integrations` (só host público em cada redirect, contra SSRF: `blocked_url`; 401/403 e página de
  login → `login_required`; teto em stream), texto com `unpdf`/`extractHtml`, metadados com `ai.structured`
  (prompt em `packages/jobs/src/knowledge/prompts/`). Falha do link ou do conteúdo é definitiva, sem retry.
  Cancelar a leitura apaga o item. Apagar joga o arquivo em `knowledge_file_trash` (trigger), que a rotina
  `card_media_cleanup` das 3h30 esvazia, junto dos envios abandonados há 24 h.
- API: `POST /v1/knowledge` `{ url }`, `POST /v1/knowledge/upload` → PUT → `POST …/:id/complete`,
  `GET …/:id/file` (URL assinada, 10 min), `DELETE …/:id`. MCP: `add_knowledge_link`, `list_knowledge`,
  `search_knowledge`, `get_knowledge_item` (texto em fatias com `next_offset`), `delete_knowledge_item`;
  `get_workspace.knowledge`. Os playbooks de ideia, roteiro, carrossel e LinkedIn consultam a base e citam
  pelo título e ano.

### Pendente antes de produção (base de conhecimento)

- `supabase db push` da `20261029000100_base_de_conhecimento.sql` (só soma), `fly deploy --remote-only`
  (worker novo e bucket no Storage) e merge em `main` (web e MCP).
- Teste manual: colar um PDF do Google Scholar (URL assinada), um artigo do SciELO e um link da CAPES
  (deve pedir login → "Enviar PDF"); pedir no Claude.ai "tem algum estudo na minha base sobre X?".

### Custos (IA e Apify)

Spec `docs/superpowers/specs/2026-10-28-custos-design.md`.

- **Medição real:** `runActor` emite o `usageTotalUsd` de cada run do Apify (inclui os eventos dos actors
  pagos por evento, e run que falhou também) e o `createGemini` emite os tokens do `usageMetadata`
  (saída = candidates + thoughts; `searchWeb` conta `webSearchQueries`; o `embed` estima ~4 caracteres por
  token). Ouvinte global `setUsageListener` (`packages/integrations/src/usage.ts`); a api liga
  `createUsageRecorder(sql)` ao subir. O `each()` do `registerWorkers` roda cada job em
  `runWithUsageContext` (`AsyncLocalStorage`: fila, company, job, post, conta do payload), então nenhum
  handler muda. Falha ao gravar custo só vai para o log. O MCP não registra (só a busca por significado).
- **Banco:** `usage_event` (só workers gravam; RLS sem policies; `company_id on delete set null`, sem FK
  para job/post/conta) e `usage_price` (preço por token ou busca com `valid_from`: preço novo = linha nova
  numa migration, e o custo é recalculado na leitura). View `usage_cost` (custo final, `category`,
  `unit_id`) e as funções `admin_usage_months`, `admin_usage_breakdown` e `admin_usage_companies`
  (security definer, 42501 fora do superadmin). Mês em `America/Sao_Paulo`.
- **Web:** aba **Custos** no Admin (`CostsView`): total, IA e Apify do período, por conteúdo (quantidade,
  total e média por unidade; "sem preço" quando falta linha em `usage_price`), por mês e por company.
- O preço do `gemini-3.8-flash` (0,75/3,75 por M, busca 14 por mil) veio de fonte secundária: conferir em
  ai.google.dev/pricing e, se diferente, migration nova em `usage_price`.

### Métricas oficiais do Instagram (C2)

Spec `docs/superpowers/specs/2026-10-23-c-metricas-de-evolucao-design.md` (seção C2, com a janela de 30 dias
do roadmap). Só a conta `own` de Instagram com `platform_connection` ativa e escopo
`instagram_business_manage_insights`.

- **Job:** `daily_official_insights` às 4h (só com o Instagram oficial configurado) enfileira
  `official_insights` por conta (`exclusive`, `singletonKey = accountId`, sem linha em `job`). O handler
  (`packages/jobs/src/handlers/official-insights.ts`) usa `JobDeps.connections.instagram.client(token)` e
  `getConnectionToken`: `getProfileStats` grava `account_snapshot` com `source = 'official'`;
  `listRecentMedia(ig_user_id, 50)` dentro de `OFFICIAL_WINDOW_DAYS` (30; aviso no log quando vem cheio);
  cada reel/post de feed já na biblioteca (por company + conta + shortcode) ganha `post_snapshot` `official`
  (reach, saves, reposts, follows, profile_visits, avg/total watch em ms, skip_rate) e o post fica com
  views/likes/comments/shares oficiais e `official_metrics_at`. Um oficial por post e por dia de SP (retry
  só refaz o que faltou). `auth`/`permission` → `reportConnectionFailure`; `rate_limited` ou cota ≥ 90%
  (headers, `usage()`) para a conta por hoje; mídia `invalid`/`not_found` é pulada; `transient` lança no fim.
- **Oficial vence o Apify:** `upsertPosts` não sobrescreve as métricas do post com oficial de menos de 72 h
  (`OFFICIAL_PREFERRED_HOURS`); o snapshot do Apify segue sendo gravado (`source = 'apify'`).
  `post_growth` (devolve `source`) prefere o Apify no marco 1 e o oficial nos outros; `followers_daily`/
  `followers_series` preferem o oficial dentro do dia.
- **Leitura:** view `post_latest_official` (`security_invoker`; contrato que o brief de A pode ler) e
  `official_summary(conta, de, até)`. MCP: `get_post.official` (segundos; métricas que o formato não tem vêm
  `not_exposed_by_platform`), `source` nos `snapshots` e em `growth.points`; `get_account_overview.official`
  e `followers_source`. Web: painel "Instagram oficial" no dashboard (ou o convite para `/conexoes`) e
  "Métricas oficiais" no detalhe do post; o gráfico do post mostra um ponto por dia preferindo o oficial.
- Cliente: `getProfileStats`, `getMediaInsights` e `usage()` no bloco C2 de `createInstagramOfficial`;
  `MEDIA_METRICS`/`parseInsights`/`parseUsage` em `official/instagram-insights.ts`. Meta nunca é chamada em
  teste (fixtures `fixtures/official/ig-*`; gravar reais com `IG_OFFICIAL_TOKEN=...` no `record-fixtures.ts`).

### Pendente antes de produção (F)

- Gravar fixtures reais do Instagram oficial (`/me`, `/me/media` com reel de áudio licenciado e
  carrossel) com a conta do Gabriel e conferir os campos (`biography` no `/me`, `caption`,
  `media_product_type`, `children`); as de `fixtures/official/ig-media-*.json` são sintéticas.
- Deploy de web e api feito em 2026-10-23. Em 2026-10-30: tirar
  `/conectar/redes/retorno` do web e `/conectar/redes` do `RETURN_TO` da api; redirects `permanent: true`.

### Pendente antes de produção (custos)

- `supabase db push` da `20261028000100_custos.sql` (só soma), `fly deploy --remote-only` (api + workers:
  é onde o custo é gravado) e merge em `main` (web).
- No dia seguinte: `select provider, count(*), sum(cost_usd) from usage_event group by 1` e a aba Custos.
- Conferir o preço do `gemini-3.8-flash` na página oficial do Google.

### Pendente antes de produção (I)

- Feito em 2026-10-24: `db push` da `20261026000700` e `0701` na nuvem, push na `main` (Vercel: web e mcp)
  e `fly deploy` da api (cron `job_item_cleanup`). O prefixo `20261026000100` é do worktree `carrosel`.
- Depois do deploy: cancelar uma coleta real no app e conferir no `fly logs` que os `analyze_post` pararam.

### Pendente antes de produção (C2)

- Migrations `20261024000600_insights_oficiais.sql` e `20261024000601_fonte_preferida.sql`
  (`supabase db push`) antes do merge em `main` e do redeploy de api, mcp e web: só somam (a 0601 recria
  `post_growth` com a coluna `source` a mais e reescreve funções com a mesma assinatura).
- Na manhã seguinte ao deploy, com a conta do Gabriel conectada:
  `select source, count(*) from post_snapshot where captured_at > now() - interval '1 day' group by 1`
  mostra linhas `official`, e o `get_post` de um reel traz `official`.
- Gravar fixtures reais (`IG_OFFICIAL_TOKEN`) e conferir os nomes das métricas e o formato dos headers de uso.

### Pendente antes de produção (D)

- Migrations `20261024000400..0404` (`supabase db push`; só somam; a 0403 recria a `week_quota` de B
  contando `published_at` primeiro).
- App da Meta e do LinkedIn, chave e segredos no Fly (ver o relatório de D / spec §13); o teste de ponta a ponta
  com a conta do Gabriel (spec §14) e um post de cada formato no LinkedIn para confirmar a `/rest/posts`.

### Deploy (como está hoje)

| Onde | O quê | URL |
|---|---|---|
| Vercel `artify` (Root `apps/web`) | web | https://artify.sharkenapps.com (o antigo `autor-ai-umber.vercel.app` segue no ar e liberado no CORS e nos redirects do Auth por enquanto) |
| VPS (Coolify, app `artify-api`, uuid `wflpk1kuacblcmznpat7mvfc`) | api `/v1` + workers + rotinas diárias | https://artify-api.sharkenapps.com |
| VPS (Coolify, app `artify-mcp`, uuid `kamkuxj9ak0ozowg8j5wivvn`) | MCP | https://artify-mcp.sharkenapps.com/mcp |
| VPS (Coolify, serviço `supa-artify`) | Supabase (Postgres, Auth, Storage, Realtime) | https://supa-artify.sharkenapps.com |

- **Migração para a VPS (2026-11-17):** Fly.io (`autor-ai-api`, máquina destruída) e Supabase Cloud
  saíram de uso; o `fly.toml` e as entradas Vercel do mcp/api (`src/vercel.ts`) ficam no repo sem uso.
  O projeto Vercel `autor-ai-mcp` não é mais o MCP.
- **api + workers e MCP no Coolify:** apps Dockerfile do repo privado (deploy key `artify-deploy-key`),
  `deploy/workers/Dockerfile` (porta 8787, limite 1,5 GB) e `deploy/mcp/Dockerfile` (porta 8788, 512 MB),
  branch `main`. Variáveis nas apps do Coolify (as mesmas da tabela de env acima; `DATABASE_URL` pela rede
  interna, sem pooler). Deploy: botão Deploy no Coolify ou `POST /api/v1/deploy?uuid=<app>` com o
  `COOLIFY_API_TOKEN`. Logs: `ssh vps 'docker logs -f $(docker ps -q --filter name=wflpk1)'`.
- **web na Vercel:** domínio `artify.sharkenapps.com` (CNAME `cname.vercel-dns.com` no Cloudflare, DNS only); `WEB_ORIGIN`/`WEB_PUBLIC_URL` da api e do MCP e `GOTRUE_SITE_URL` apontam para ele. `NEXT_PUBLIC_SUPABASE_URL`/`_ANON_KEY` do `supa-artify`, `NEXT_PUBLIC_API_URL` e
  `NEXT_PUBLIC_MCP_URL` da VPS (embutidas no build: mudou → redeploy).
- **Redirects OAuth das redes:** `https://artify-api.sharkenapps.com/v1/connections/{instagram,linkedin}/callback`
  (têm de estar cadastrados no app da Meta e no do LinkedIn).

### Deploy (checklist original, servidor contínuo)

- **Vercel (web):** Root Directory `apps/web`; Build Command
  `cd ../.. && pnpm turbo run build --filter=web` (não o `next build` padrão: a
  tela `/conexoes/assistente` importa `@repo/core/mcp-prompts`, que sai do `dist` do core,
  e o turbo constrói `@repo/db` e `@repo/core` antes do web; `pnpm --filter web
  build` sozinho só funciona com os pacotes já construídos). O
  `tsconfig.build.json` checa só `src`. `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_API_URL` (URL pública da api) e
  `NEXT_PUBLIC_MCP_URL` (URL pública do MCP **com** `/mcp`, a que a pessoa cola
  no assistente) configuradas **antes** do build: são embutidas no bundle,
  mudou → redeploy.
- **Railway (api):** `pnpm build && pnpm --filter @repo/api start`. `WEB_ORIGIN`
  com a lista de origens do web (domínio de produção e, se usar, os previews
  da Vercel, separados por vírgula); `DATABASE_URL` do **session pooler**
  (5432), nunca o transaction pooler (6543); demais variáveis da tabela acima, incluindo `SUPABASE_SERVICE_ROLE_KEY`
  (workers sobem as fotos no Storage).
- **Supabase nuvem:** migrations por `supabase db push`. A migration
  `20261016000002_drop_avatar_url.sql` remove `account.avatar_url`: o `db push`
  tem de sair junto com o redeploy do **api e do web** (e do mcp, se de pé) a
  partir deste branch, com `SUPABASE_SERVICE_ROLE_KEY` já configurada. Os
  workers do api antigo gravam `avatar_url` e falham; rodar `main` local contra
  a nuvem também quebra depois do push. Depois do push, rode um
  `sync_profile` (botão ou rotina das 4h) para preencher foto e bio das contas
  existentes. Em Auth → URL
  Configuration: **Site URL** = domínio do web e, em **Redirect URLs**,
  `https://<domínio>/redefinir-senha` (e o dos previews, se usar); sem isso o
  link de recuperar senha cai no lugar errado.
- **Supabase nuvem, pesquisa nos cards:** a migration
  `20261020000002_card_research.sql` (`pipeline_card.research` e `parent_card_id`)
  sobe com `supabase db push` antes ou junto do redeploy de api, mcp e web. O
  código antigo ignora as colunas novas, então o push pode vir primeiro.
- **Supabase nuvem, OAuth do MCP:** em Auth → OAuth Server, ligar o servidor,
  ligar o **registro dinâmico de clientes** e apontar a tela de consentimento
  para `https://<web>/oauth/consentimento` (Authorization Path
  `/oauth/consentimento` sobre a Site URL do web), espelho do
  `[auth.oauth_server]` local.
- **Railway (mcp), segundo serviço do mesmo projeto da api:** mesmo repo, Build
  Command `pnpm install --frozen-lockfile --prod=false && pnpm turbo run build
  --filter=@repo/mcp...` (com as devDependencies: o build precisa do `tsc`; o
  `...` constrói as dependências do workspace antes), Start Command `pnpm --filter @repo/mcp start` (`node
  dist/server.js`), healthcheck `/health`. Env: `DATABASE_URL` (session pooler
  5432, como a api), `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `MCP_PUBLIC_URL` = o
  domínio público do serviço **sem** `/mcp` (ex.: `https://mcp.<domínio>`),
  `NODE_ENV=production` (aí o `MCP_PUBLIC_URL` vira obrigatório); o `PORT` vem
  do Railway. Depois, `NEXT_PUBLIC_MCP_URL` do web = essa URL **com** `/mcp`
  (redeploy do web) e o **teste manual pendente** com ChatGPT e Claude.ai
  (seção MCP acima).
- **Depois do deploy do MCP, confira o authorization server da nuvem:**
  `https://nvswhfklyjhkyplpzlop.supabase.co/.well-known/oauth-authorization-server/auth/v1`
  tem de responder com `issuer` =
  `https://nvswhfklyjhkyplpzlop.supabase.co/auth/v1` (é o que o metadata do MCP
  aponta em `authorization_servers`).
- **Limitação conhecida:** o token OAuth do MCP também é um JWT do Supabase, então
  funciona no PostgREST (`/rest/v1`) direto, só leitura e preso à RLS do
  usuário (`authenticated` não escreve). Não dá acesso além do que o próprio
  usuário já lê pelo web; o `/v1` da api recusa token OAuth.

**Promover superadmin:** no SQL do Supabase (Studio local em
http://127.0.0.1:55323 ou o da nuvem),
`update public.profile set is_platform_admin = true where email = '...';`

### Pendente antes de produção

- Aplicar na nuvem as migrations `20261017000001..0006` (`supabase db push`).
- Aplicar na nuvem a migration `20261020000002_card_research.sql`
  (`supabase db push`), antes ou junto do redeploy de api, mcp e web.
- Aplicar na nuvem a migration `20261021000001_business_profile.sql`
  (`supabase db push`): **tem de sair antes do merge em `main`** (a Vercel
  publica a `main` sozinha) e do redeploy de api, mcp e web, porque o código
  novo lê `business_profile` no `get_workspace` e na pesquisa do dia. Ela só
  soma, então o código antigo segue funcionando depois do push.
- Gravar fixtures reais do LinkedIn; confirmar o campo da URL de vídeo e o
  formato do manifesto de documento.
- Conferir no app e via MCP com uma conta real de LinkedIn.

### Pendente antes de produção (criação)

- Migrations `20261022000001_hook_library.sql` e `20261022000002_criacao.sql`
  (`supabase db push`) antes do merge em `main` e do redeploy: só somam.
- Depois do deploy da api, conferir que `embed_hooks` preencheu os embeddings
  da `hook_library` (`select count(*) from hook_library where embedding is null`).

### Pendente antes de produção (métricas de evolução, C1)

- Migrations `20261024000300_curva_post.sql` e
  `20261024000301_seguidores_por_dia.sql` (`supabase db push`) antes do merge
  em `main` e do redeploy de api, mcp e web: só somam (funções novas).

### Pendente antes de produção (comentários e carrossel)

- Migrations `20261024000500_comentarios.sql` e `20261024000501_carrossel.sql`
  (`supabase db push`) antes do merge em `main` e do redeploy: só somam.
- `fly deploy --remote-only`: conferir no log do build que
  `@img/sharp-linux-x64` entrou e rodar "Gerar imagens" num card real
  (fumaça local: `node packages/render/scripts/smoke.mjs` na imagem).
- Gabriel confirma que o app da Meta pede `instagram_business_manage_comments`,
  reconecta a própria conta e roda "Ler comentários agora".

### Pendente antes de produção (carrossel formato único, I)

- **Ordem do deploy:** 1) `supabase db push` da `20261026000100`; 2) `fly deploy --remote-only` (api + workers: o
  novo MCP enfileira payloads `design` e o novo web chama `/v1/carousel-design`, `/v1/carousel-photos` e
  `/v1/carousel-look`); 3) merge em `main` (a Vercel publica web e MCP).
- Migration `20261026000100_carrossel_formato_unico.sql` (`supabase db push`) antes do merge em `main` e do
  redeploy de api (Fly), mcp e web: só soma (`carousel_look`, `carousel_photo` + bucket `carousel-photos`,
  `pipeline_card.carousel_design`, `carousel_render.design` e o backfill dos templates para o visual da marca).
- `pnpm --filter @repo/mcp test:bundle` (depois do `pnpm build`): o pacote da função leva as fontes novas
  (WOFF) do `@repo/render/fit` (rastreio do `@vercel/nft`, como a Vercel).
- Teste manual: abrir `/carrosseis/<id>`, pedir no Claude.ai "escreve o carrossel do card X" e ver o plano e
  os slides chegando ao vivo; mudar o visual; "Gerar imagens". As imagens geradas antes do formato único
  aparecem "Desatualizadas" (gere de novo).

### Pendente antes de produção (pesquisa do dia)

- Migration `20261020000001` já aplicada na nuvem (2026-10-20). Ela só soma:
  código antigo (`main`) contra a nuvem continua funcionando, mas os workers
  dele seguem rodando `daily_reddit` até o api subir deste branch.
- Deploy de api, mcp e web a partir deste branch.
- Gravar fixtures reais de tweets e do HTML do GitHub Trending (`TWEET_QUERY`).
- Rodar "Pesquisar agora" com chaves reais e conferir o Top 10 e os links.

### Pendente antes de produção (ciclo de aprendizado)

- Migration `20261024000100_ciclo_aprendizado.sql` (`supabase db push`): só
  soma, pode vir antes; depois redeploy da api (Fly: workers e cron novos), do
  mcp e do web.
- Primeira segunda depois do deploy: conferir
  `select platform, count(*) from content_brief where origin_detail = 'weekly_brief' group by 1;`
  e `fly logs -a autor-ai-api` por erro do `weekly_brief_company`.

### Pendente antes de produção (configurar uma vez)

- Migration `20261024000200_configurar_uma_vez.sql` (`supabase db push`) antes
  do merge em `main` e do redeploy de api, mcp e web: só soma.
- Depois do deploy, as companies ganham o guia no próximo post próprio
  analisado; para não esperar, `POST /v1/business-profile/voice-guide` ou o
  botão "Gerar de novo". Conferir `select count(*) from business_profile where
  voice_guide is not null` no dia seguinte.

## Processo de desenvolvimento (Superpowers)

Use as skills do plugin Superpowers via `Skill`, nesta ordem:

1. `superpowers:brainstorming` — antes de qualquer feature ou mudança de comportamento.
2. `superpowers:writing-plans` — transforma o design aprovado em plano.
3. Trabalhe num branch da feature **direto na raiz do repo** (sem `.worktrees/`): o Gabriel roda e olha o projeto pela raiz.
4. `superpowers:subagent-driven-development` (ou `executing-plans`) para executar,
   com `superpowers:test-driven-development` em cada task.
5. `superpowers:verification-before-completion` — nada é "pronto" sem saída de
   comando que prove.
6. `superpowers:requesting-code-review` → `superpowers:finishing-a-development-branch`.

Bug ou teste falhando: `superpowers:systematic-debugging` antes de propor correção.

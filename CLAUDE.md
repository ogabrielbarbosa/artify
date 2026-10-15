# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## O que é

**autor.ai** — SaaS que organiza a criação de conteúdo de um criador. Coleta e
analisa três fontes de ideia (próprios posts, posts de rivais, Reddit em alta).
A pessoa usa por **dois canais equivalentes**: o **app web** (criar, editar,
apagar e visualizar tudo) e o **servidor MCP** conectado ao próprio
ChatGPT/Claude (as mesmas ações em conversa, e é lá que ideias e roteiros são
gerados). Não há chat no app. O backend só coleta, analisa (Gemini) e guarda;
não gera vídeo nem imagem e não publica.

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

- **Local** (desenvolvimento e testes): `pnpm exec supabase start`. O projeto
  local é `creatorhub` e usa as portas **553xx** (api 55321, db 55322, studio
  55323, inbucket 55324) para não brigar com o Supabase do gabriel-ai (543xx,
  nunca pare ele). DB: `postgresql://postgres:postgres@127.0.0.1:55322/postgres`.
  Confirmação de e-mail desligada. Os testes leem `DATABASE_URL`,
  `SUPABASE_URL` e `SUPABASE_ANON_KEY` do env e caem nesses valores locais.
- **Nuvem:** projeto `autor-ai`, ref `nvswhfklyjhkyplpzlop`, região `sa-east-1`,
  org Personal. URL e publishable key em `.env.cloud` (gitignored); a senha do
  banco e a secret key o Gabriel preenche lá. Migrations chegam na nuvem com
  `supabase link --project-ref nvswhfklyjhkyplpzlop` + `supabase db push`, nunca
  editando o banco remoto à mão.

## Arquitetura

Monorepo **pnpm workspaces + Turborepo**, TypeScript. **Não usa o devkit** do
gabriel-ai (nada de `.devkit/`, gates, `/spec`, `/adr`); o processo é o
Superpowers, abaixo.

| Caminho | O que é |
|---|---|
| `apps/web/` | Next.js (App Router) + Supabase Auth + Realtime |
| `apps/api/` | Hono, servidor contínuo (Railway): `/v1` para o web, workers pg-boss |
| `apps/mcp/` | Servidor MCP (Streamable HTTP), OAuth 2.1 via Supabase Auth |
| `packages/core/` | Casos de uso (ações e consultas), tools e prompts do MCP |
| `packages/jobs/` | Jobs do pg-boss, análise de posts, agendamentos |
| `packages/integrations/` | Apify (Instagram, Reddit) e Gemini; nomes de modelo vêm do env |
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
- **Papéis no banco:** o `core` escreve como `app_user` (via `withUser`, com as
  claims do usuário); `authenticated` (PostgREST/web) só lê. Coluna nova
  editável precisa de `grant update (col) ... to app_user`; view nova precisa de
  `security_invoker = true`. Policies: select `to authenticated, app_user`,
  escrita `to app_user`, e usam `public.current_profile_id()` (o `app_user` não
  enxerga o schema `auth`, então nada de `auth.uid()` direto).
- **Origem em tudo que é criado:** `account`, `subreddit`, `pipeline_card` e
  `job` gravam `origin` (`web`/`mcp`/`automation`/`api`), `origin_detail` e
  `created_by`, vindos do `RequestContext`.
- **Leitura pelo Supabase, ação pela API:** o `web` lê direto com o JWT; tudo
  com efeito colateral ou IA passa pelo `apps/api`.
- **Séries temporais só crescem:** `account_snapshot` e `post_snapshot` usam
  `captured_at timestamptz` e nunca são sobrescritos; `post_analysis` é
  versionado por `model`.
- **Drizzle descreve, Supabase CLI aplica.**
- **IA é Gemini**, só para analisar posts (vídeo inteiro, slides, embeddings
  de 1536 dimensões). Não há OpenAI, Mastra nem ffmpeg. Não trocar de provedor
  sem decisão explícita do Gabriel.
- **Ações em `packages/core/src/actions`**, recebendo `ActionDeps`; chegam à
  fila só pelo `JobsPort` (o `core` não importa `@repo/jobs`). O transporte liga
  o port com `createJobsPort` do `@repo/jobs`.
- **`packages/jobs` é o único escritor privilegiado** (workers e `enqueue*`,
  conexão que ignora a RLS); nada fora dele grava sem `withUser`.
- Nomes de pacote neutros (`@repo/*`), sem o nome do produto.
- Apify e Gemini nunca são chamados em teste: use fakes com fixtures gravadas.

## Comandos

Requer **Node 22** (`.nvmrc`): rode `nvm use` antes; pnpm 10 vem do corepack.

```bash
pnpm install
pnpm exec supabase start                       # stack local (Docker), projeto creatorhub
pnpm exec supabase db reset                    # reaplica migrations + seed
pnpm typecheck                                 # turbo, todos os pacotes
pnpm test                                      # turbo; precisa da stack local de pé
pnpm build
pnpm --filter @repo/db test test/tenancy.test.ts   # um arquivo de teste só (sem `--`)
set -a; source .env.example; set +a; pnpm --filter @repo/api dev   # API em :8787
curl -s localhost:8787/v1/health               # {"ok":true}
set -a; source .env.example; set +a; PORT=8788 pnpm --filter @repo/mcp dev   # MCP em :8788/mcp
```

O `apps/mcp` lê `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `PORT`
(8788), `MCP_PUBLIC_URL` (URL pública sem `/mcp`, padrão
`http://localhost:8788`), `DB_POOL_MAX` (5), `BOSS_POOL_MAX` (2) e os
`GEMINI_*` opcionais (só a busca semântica). O OAuth é o servidor OAuth 2.1 do
Supabase Auth (`[auth.oauth_server]` no `config.toml`: registro dinâmico ligado,
consentimento em `/oauth/consentimento` do web). O e2e do OAuth fica fora do
`pnpm test`: `pnpm --filter @repo/mcp test:e2e` (Playwright; sobe o MCP em :8788
e reaproveita o web em :3000, ou sobe o `next dev`; precisa do `pnpm build`).

O `apps/api` não carrega `.env` sozinho: as variáveis vêm do ambiente (modelo
em `.env.example`). Produção: `pnpm build && pnpm --filter @repo/api start`
(`node dist/server.js`).

| Variável | O que é |
|---|---|
| `DATABASE_URL` | Postgres. Na nuvem, **session pooler (porta 5432) ou conexão direta**; o transaction pooler (6543) quebra o pg-boss (LISTEN/NOTIFY, advisory locks) |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `PORT` | Auth do web e porta da api (padrão 8787) |
| `WEB_ORIGIN` | Origens do app web liberadas no CORS de `/v1/*`, separadas por vírgula (padrão `http://localhost:3000`) |
| `ENABLE_WORKERS` | Padrão `true`: sobem os workers do pg-boss e as rotinas diárias, e as quatro abaixo viram obrigatórias. O `.env.example` vem com `false` (a api ainda enfileira) |
| `APIFY_TOKEN` | Apify (Instagram e Reddit) |
| `GEMINI_API_KEY`, `GEMINI_MODEL_ANALYSIS`, `GEMINI_MODEL_EMBEDDING` | Gemini; os nomes de modelo vêm só do env. Com chave e modelo de embedding, a busca semântica funciona mesmo com `ENABLE_WORKERS=false`; sem eles responde `503 not_configured` |
| `DB_POOL_MAX` (5), `BOSS_POOL_MAX` (4) | Conexões por instância: postgres.js + pool do pg-boss |
| `DOWNLOAD_MAX_BYTES` (200 MB) | Teto do download de mídia; acima disso o post fica `failed` |

**Fixtures do Apify** (`packages/integrations/fixtures/`) hoje são
**sintéticas** (nomes de campo reais do actor). Para gravar reais (custa
centavos no Apify):
`APIFY_TOKEN=... IG_PRIVATE_HANDLE=... pnpm --filter @repo/integrations exec tsx scripts/record-fixtures.ts`.

### Web (`apps/web`)

Next.js **16** (App Router): a API mudou em relação ao que você conhece (ex.:
`src/proxy.ts` no lugar de `middleware.ts`). Antes de escrever código Next, leia
o guia em `apps/web/node_modules/next/dist/docs/` e respeite as depreciações.

```bash
pnpm --filter web dev          # :3000 (precisa da api em :8787 e da stack local)
pnpm --filter web test         # vitest (Supabase e api mockados)
pnpm --filter web e2e          # Playwright/chromium; sobe api (ENABLE_WORKERS=false) e web, ou reaproveita os de pé
pnpm --filter web gen:types    # src/lib/database.types.ts a partir da stack local
pnpm seed:dev                  # usuário de teste + superadmin com dados; imprime as senhas
```

- **O web lê pelo Supabase e age pela API:** leituras direto no PostgREST com o
  JWT (sempre filtrando por `company_id` do workspace: a RLS é teto, não
  filtro, e o superadmin enxerga todas); toda escrita é `fetch` para o
  `apps/api` (`authenticated` não escreve).
- Env em `apps/web/.env.local` (modelo em `apps/web/.env.example`):
  `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
  `NEXT_PUBLIC_API_URL` (`http://localhost:8787`) e `NEXT_PUBLIC_MCP_URL`
  (`http://localhost:8788/mcp`, mostrada em `/conectar`). A api libera a origem
  do web no CORS por `WEB_ORIGIN`.
- **Apps conectados** (`/conectar`) usam a API de grants do Supabase Auth com a
  sessão do próprio usuário (`auth.oauth.listGrants`/`revokeGrant`), sem chave
  de serviço; o último uso vem do `mcp_audit_log` filtrado por `profile_id`.
- `pnpm seed:dev` apaga e recria `dev@teste.dev` (company com conta própria,
  rivais, referência, subreddits e cards) e `dev-admin@teste.dev` (superadmin
  com outra company), e grava `DEV_USER_EMAIL`/`DEV_USER_PASSWORD` (e as do
  admin) no `.env.local`, que é gitignored. O seed é `apps/web/e2e/seed.ts` e
  recusa rodar se o `DATABASE_URL` não for `127.0.0.1`/`localhost`.
- **E2E:** a stack local tem de estar de pé e os pacotes construídos
  (`pnpm build`). O global-setup refaz o seed `e2e-…@teste.dev` a cada rodada e
  salva as sessões em `apps/web/e2e/.auth/` (gitignored). Sem workers, jobs
  ficam na fila: o E2E confere o estado "na fila", não a coleta.
- Mudou `[auth]` no `supabase/config.toml` (ex.: redirects)? Reinicie a stack
  do creatorhub: `pnpm exec supabase stop && pnpm exec supabase start`.

### Deploy (checklist)

- **Vercel (web):** Root Directory `apps/web`; Build Command
  `cd ../.. && pnpm turbo run build --filter=web` (não o `next build` padrão: a
  tela `/conectar` importa `@repo/core/mcp-prompts`, que sai do `dist` do core,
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
  (5432), nunca o transaction pooler (6543); demais variáveis da tabela acima.
- **Supabase nuvem:** migrations por `supabase db push`. Em Auth → URL
  Configuration: **Site URL** = domínio do web e, em **Redirect URLs**,
  `https://<domínio>/redefinir-senha` (e o dos previews, se usar); sem isso o
  link de recuperar senha cai no lugar errado.
- **Supabase nuvem, OAuth do MCP:** em Auth → OAuth Server, ligar o servidor,
  Authorization Path `/oauth/consentimento` e o registro dinâmico de clientes
  (espelho do `[auth.oauth_server]` local).
- **Railway (mcp):** `pnpm build && pnpm --filter @repo/mcp start`, com
  `MCP_PUBLIC_URL` = URL pública do serviço (sem `/mcp`). Falta o teste manual
  da conexão no ChatGPT (Developer Mode) e no Claude.ai depois do deploy.

**Promover superadmin:** no SQL do Supabase (Studio local em
http://127.0.0.1:55323 ou o da nuvem),
`update public.profile set is_platform_admin = true where email = '...';`

## Processo de desenvolvimento (Superpowers)

Use as skills do plugin Superpowers via `Skill`, nesta ordem:

1. `superpowers:brainstorming` — antes de qualquer feature ou mudança de comportamento.
2. `superpowers:writing-plans` — transforma o design aprovado em plano.
3. `superpowers:using-git-worktrees` — isola a feature antes de executar o plano.
4. `superpowers:subagent-driven-development` (ou `executing-plans`) para executar,
   com `superpowers:test-driven-development` em cada task.
5. `superpowers:verification-before-completion` — nada é "pronto" sem saída de
   comando que prove.
6. `superpowers:requesting-code-review` → `superpowers:finishing-a-development-branch`.

Bug ou teste falhando: `superpowers:systematic-debugging` antes de propor correção.

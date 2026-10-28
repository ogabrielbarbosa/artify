# Custos (IA e Apify) — design

Data: 2026-10-28. Pedido do Gabriel: "uma tela que mostra o consumo (dinheiro) de IA e Apify, e cada
conteúdo que usa essas coisas, pra gente ter controle de custo".

## Entendimento

- **Quem vê:** só o superadmin, dentro do Admin (decisão do Gabriel: opção A). Cliente não vê custo.
- **O que vê:** total gasto (desde o início e por mês), separado em IA (Gemini) e Apify, e o gasto
  **fracionado por tipo de conteúdo** com quantidade, total e **média por unidade** ("reel analisado:
  120 · US$ 3,60 · média US$ 0,03"). Filtro por company e por mês.
- **"Conteúdo"** = cada coisa que o servidor processa: post analisado (por formato), coleta de conta,
  pesquisa do dia, guia de voz, brief, comentários, link avulso, busca de perfil do LinkedIn. Card,
  roteiro e carrossel escritos pelo MCP não entram: rodam no plano do assistente da pessoa, sem custo
  para o servidor.
- **Fora (YAGNI):** alerta de orçamento, conferência com a fatura do Apify, custo do Fly/Vercel/Supabase,
  histórico anterior ao deploy (os gastos antigos não têm como ser atribuídos a company/conteúdo).

## Como medir (valores reais, não estimados)

Cada fornecedor passa por um ponto único no código:

- **Apify:** `runActor` (`packages/integrations/src/apify/client.ts`). O run devolvido por `actor.call()`
  traz `usageTotalUsd` — o que o Apify cobra pelo run, **incluindo** os eventos dos actors pagos por
  evento (conferido em 2026-10-28 nos runs da conta: `0.004` = evento de início). Vai direto para
  `cost_usd`.
- **Gemini:** `createGemini` (`packages/integrations/src/gemini/client.ts`). Toda resposta de
  `generateContent`/`embedContent` traz `usageMetadata` (`promptTokenCount`, `candidatesTokenCount`,
  `thoughtsTokenCount`, `cachedContentTokenCount`). O grounding traz `webSearchQueries`. Guardamos os
  **tokens**; o dólar sai de uma tabela de preços no banco (abaixo), para dar para corrigir preço sem
  perder histórico.

### Ouvinte de uso (integrations)

Novo módulo `packages/integrations/src/usage.ts`:

```ts
export type UsageEvent =
  | { provider: 'apify'; operation: 'actor'; sku: string /* actorId */; externalId: string; costUsd: number | null }
  | { provider: 'gemini'; operation: 'structured' | 'search' | 'embed'; sku: string /* modelo */;
      inputTokens: number; outputTokens: number; cachedTokens: number; searchQueries: number }
export function setUsageListener(fn: ((e: UsageEvent) => void) | null): void
export function emitUsage(e: UsageEvent): void   // chama o ouvinte; erro do ouvinte é engolido e logado
```

`runActor` emite depois do `call()` (também quando o run não terminou `SUCCEEDED`: o Apify cobra
igual). O Gemini emite após cada resposta (inclusive se o JSON vier fora do schema: os tokens foram
cobrados). Global de módulo em vez de passar `onUsage` por todas as fábricas (`createPlatforms`,
`createTrendsSource`, …): um ponto só, e nada muda nas fontes. Sem ouvinte (MCP, testes), não faz nada.

### Atribuição (jobs)

`packages/jobs/src/usage/` :

- `context.ts`: `AsyncLocalStorage<UsageContext>` com `{ queue, bossJobId, companyId, jobId, postId,
  accountId }`. O `each()` do `registerWorkers` passa a rodar cada handler dentro de
  `runWithUsageContext(job)`, lendo `job.name`, `job.id` e os campos do `job.data` (todos os payloads
  já levam `companyId`; `jobId`/`postId`/`accountId` quando existem). Nenhum handler muda.
- `record.ts`: `createUsageRecorder(sql)` → o ouvinte que a api liga com `setUsageListener` quando sobe
  os workers. Junta evento + contexto e grava `usage_event` (fire-and-forget com `.catch` que loga:
  falha ao gravar custo nunca derruba o job).
- Chamada fora de job (ex.: `embed` da busca semântica no `/v1`) entra sem company
  (`queue = null`, aparece como "Fora de job"). O MCP não liga ouvinte: a busca por significado do MCP
  (fração de centavo) fica de fora, documentado.

## Banco

Migration `20261028000100_custos.sql`.

```sql
create table public.usage_event (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  company_id uuid references public.company(id) on delete set null,
  provider text not null check (provider in ('gemini','apify')),
  operation text not null,           -- structured | search | embed | actor
  sku text not null,                 -- modelo do Gemini ou actorId do Apify
  input_tokens int not null default 0,
  output_tokens int not null default 0,   -- candidates + thoughts (o Gemini cobra os dois como saída)
  cached_tokens int not null default 0,
  search_queries int not null default 0,
  cost_usd numeric(12,6),            -- Apify: valor do run; Gemini: nulo (vem do preço)
  external_id text,                  -- runId do Apify
  queue text,                        -- fila do pg-boss (analyze_post, ingest_account, …)
  boss_job_id uuid,
  job_id uuid, post_id uuid, account_id uuid,   -- sem FK: o custo sobrevive ao conteúdo apagado
  content_kind text                  -- video | slides | text (post_media_kind), preenchido no insert
);
```

- Índices: `(created_at)`, `(company_id, created_at)`.
- `content_kind`: o insert resolve `post_media_kind(platform, format)` do `post_id` por subconsulta.
- **RLS ligada sem policies**; sem grant para `authenticated`/`app_user`. Só o worker grava
  (conexão privilegiada) e o superadmin lê pelas funções `security definer` abaixo.
- `company_id ... on delete set null`: company apagada mantém o custo ("Company apagada").

**Preços** — `usage_price (provider, sku, kind, usd_per_unit, valid_from)`, `kind` em
`input`/`output`/`cached`/`search`, unidade = 1 token (guardado por milhão / 1e6) ou 1 busca. Seed:

| sku | input / M | output / M | search / 1.000 |
|---|---|---|---|
| `gemini-3.8-flash` | 0,75 | 3,75 | 14,00 |
| `gemini-embedding-2` | 0,20 | — | — |

Cached usa 10% do input. **Os preços do 3.8 Flash vieram de fonte secundária** (blog, 2026-10-28):
o Gabriel confere em ai.google.dev/pricing e, se mudar, uma migration nova insere a linha com o
`valid_from` certo (o custo é recalculado na leitura). Modelo sem preço → custo nulo e a tela mostra
"sem preço" com os tokens.

View `usage_cost` (`security_invoker`, sem grant): cada evento com `cost_usd` final =
coalesce(cost_usd, tokens × preço vigente em `created_at`) e `category`:

| category | regra |
|---|---|
| `post_video` / `post_slides` / `post_text` | queue `analyze_post` ou `reanalyze_post`, por `content_kind` |
| `account_collect` | `ingest_account`, `sync_account`, `sync_profile`, `official_insights` |
| `research` | `research_day` |
| `analyze_url` | `analyze_url` |
| `voice_guide` | `voice_guide` |
| `weekly_brief` | `weekly_brief_company` |
| `comments` | `collect_comments` |
| `linkedin_match` | `match_linkedin_profile` |
| `hook_library` | `embed_hooks` |
| `other` | o resto, inclusive fora de job |

**Unidade** (para a média): `post_id` nas categorias de post; senão `job_id`; senão `boss_job_id`;
senão o próprio evento.

Funções (`security definer`, `search_path = ''`, 42501 se não for `is_platform_admin()`, padrão do
`admin_companies`), com `p_company uuid default null` (nulo = todas):

- `admin_usage_months(p_company)` → `month, total_usd, ai_usd, apify_usd` (meses com gasto, mais novo
  primeiro; mês em `America/Sao_Paulo`).
- `admin_usage_breakdown(p_month date, p_company)` → por `category`: `units, total_usd, ai_usd,
  apify_usd, avg_usd, unpriced_events`. `p_month` nulo = desde o início.
- `admin_usage_companies(p_month date)` → por company: `company_id, name, total_usd, ai_usd, apify_usd`.

Drizzle: `usageEvent` e `usagePrice` em `packages/db/src/schema/domain.ts`.

## Tela

Admin ganha a aba **Custos** no `Segmented` (`Companies · Custos · Log de acessos`).
`apps/web/src/components/admin/CostsView.tsx`, consultas em `apps/web/src/lib/queries/admin.ts`
(`rpc`, como `useAdminCompanies`).

- Topo: seletor de mês (`Todos` + meses com gasto) e de company (`Todas` + lista do
  `admin_usage_companies`).
- Três números: **Total**, **IA (Gemini)**, **Apify** do período escolhido; abaixo, o total desde o
  início.
- **Por conteúdo:** tabela `Tipo · Quantidade · Total · Média` (IA e Apify em texto secundário),
  ordenada pelo total. Linhas com `unpriced_events > 0` ganham o selo "sem preço".
- **Por mês:** tabela `Mês · Total · IA · Apify`.
- **Por company** (só com company = Todas): `Company · Total · IA · Apify`, clicar filtra.
- Dólar com `Intl.NumberFormat('pt-BR', { currency: 'USD' })`; abaixo de US$ 0,01, até 4 casas.
- Celular: tabelas viram cartões com `useIsMobile()` (regra do shell).
- Vazio: "Nenhum gasto registrado ainda. O registro começa no deploy desta versão."

## Testes

- integrations: `runActor` emite `usageTotalUsd`/runId (fake `ApifyLike`), inclusive em run falho;
  Gemini emite tokens de `structured`/`embed`/`searchWeb` (fake do SDK); ouvinte que lança não quebra.
- jobs: `runWithUsageContext` + recorder gravam `usage_event` com company/fila/post e `content_kind`
  (stack local); `each` mantém o contexto entre jobs diferentes.
- db: as três funções somam certo, aplicam preço vigente por `valid_from`, recusam não-admin (42501)
  e `authenticated` não lê `usage_event`.
- web: `CostsView` renderiza números, média, "sem preço" e vazio (Supabase mockado).

## Deploy

1. `supabase db push` da `20261028000100` (só soma).
2. `fly deploy --remote-only` (api + workers: é onde o ouvinte grava).
3. Merge em `main` (Vercel publica o web).
4. Conferir no dia seguinte: `select provider, count(*), sum(cost_usd) from usage_event group by 1`.
5. Gabriel confere o preço do `gemini-3.8-flash` na página oficial.

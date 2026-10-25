# I — Coletas: detalhe, itens brutos e cancelar

Data: 2026-10-24. Branch `ogabrielbarbosa/i-coletas` (worktree `autoria-worktrees/i-coletas`).

## 1. Por quê

A aba **Conexões → Coletas** (`/conexoes/coletas`, `JobHistory`) mostra os últimos 50 jobs numa tabela
sem clique nem ação. O Gabriel quer:

1. **Cancelar** uma coleta na fila ou em andamento (parar de gastar Apify/Gemini).
2. **Acompanhar de perto** o que a coleta leu: item a item, o que a rede devolveu (bruto) e o que o
   sistema fez com cada um.

Decisões do Gabriel nesta conversa:

- Cancelar **mantém** o que já foi trazido e analisado; os pendentes ficam "não analisado" (reanalisáveis
  pelo `reanalyze_post` que já existe).
- Ação extra na tela: **ver o bruto** (não reanalisar em lote, não rodar de novo, não apagar post).
- O bruto mora numa **tabela nossa** (`job_item`) com prazo de **30 dias**.
- Cancelamento **cooperativo** (sem abortar o run do Apify).

## 2. O que existe hoje (para não reinventar)

- `public.job`: `kind`, `status` (`job_status`: `queued|running|succeeded|failed`), `progress`, `total`,
  `error`, `account_id`, `started_at`, `finished_at`, `origin*`, `created_by`. Realtime ligado.
- Coleta de conta (`ingest_account`/`sync_account` → `collectAccount`): fetch único (Apify ou oficial),
  `upsertPosts`, `startJob(total = posts novos)`, um `analyze_post` por post novo; cada análise que termina
  (ou falha de vez) chama `increment_job_progress`, que fecha o job ao alcançar `total`.
- `post.first_job_id` liga o post ao job que o trouxe; `post.analysis_status`/`analysis_error`.
- Transições em `packages/jobs/src/store/jobs.ts` (`startJob`, `markJobRunning`, `finishJob`, `failJob`)
  sobrescrevem `status` sem condição.

## 3. Dados

### 3.1 Status `canceled`

Migration `20261026000100_job_canceled.sql`: `alter type public.job_status add value 'canceled'` (sozinha:
o valor novo não pode ser usado na mesma transação em que nasce).

Migration `20261026000101_coletas.sql`:

- `job.canceled_at timestamptz`, `job.canceled_by uuid references profile on delete set null`.
- `increment_job_progress` recriado: job `canceled` (ou já fechado) **não** soma progresso
  (`where id = p_job_id and status in ('queued','running')`; devolve nulo nos outros). Assim o progresso
  congela onde o cancelamento pegou.
- Função `public.cancel_job(p_job_id uuid, p_profile uuid) returns public.job` (`security invoker`,
  chamada só por `packages/jobs` na conexão privilegiada; `revoke execute` de `public, anon,
  authenticated, app_user`, como `increment_job_progress`): `update job set status='canceled',
  canceled_at=now(), canceled_by=p_profile, finished_at=now() where id=p_job_id and status in
  ('queued','running') returning *`.

### 3.2 `job_item`

```
create table public.job_item (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company on delete cascade,
  job_id uuid not null,
  position int not null,               -- ordem em que a rede devolveu
  external_id text,                    -- shortcode / urn; nulo se o bruto não tinha
  post_id uuid,                        -- post gravado (novo ou já existente); nulo se descartado
  fate text not null check (fate in ('new','existing','skipped_old','skipped_pinned')),
  raw jsonb not null,                  -- item como a rede devolveu (Apify ou Meta)
  source text not null check (source in ('apify','official')),
  created_at timestamptz not null default now(),
  foreign key (company_id, job_id) references public.job (company_id, id) on delete cascade,
  foreign key (company_id, post_id) references public.post (company_id, id) on delete set null (post_id)
);
create index job_item_job_idx on public.job_item (job_id, position);
create index job_item_created_idx on public.job_item (created_at);
```

- RLS: `select` `to authenticated, app_user` com `company_id in (select current_company_ids())`; sem
  policies de escrita (só `packages/jobs` grava, conexão privilegiada). Sem Realtime (a tela relê ao
  mudar o job).
- `fate`:
  - `new`: o post entrou por este job (`isNew` do `upsertPosts`).
  - `existing`: já estava na biblioteca; só métricas/snapshot atualizados.
  - `skipped_old`: o actor devolveu fora da janela `newerThan` (o filtro de `collectAccount`).
  - `skipped_pinned`: fixado antigo descartado (mesmo filtro, quando `isPinned`; se o código não
    distinguir, cai em `skipped_old`).
- O estado da **análise** não vive no `job_item`: a tela junta `post.analysis_status`/`analysis_error`
  pelo `post_id` (fonte única da verdade).
- **Prazo:** cron `job_item_cleanup` diário às 3h45 (`America/Sao_Paulo`) apaga `created_at < now() - 30
  days`. Fila nova em `boss.ts`, sem linha em `job`.
- **Teto do bruto:** se `jsonb` serializado passar de 256 KB, grava `{"truncated": true, "bytes": N}` no
  lugar (evita linha gigante por carrossel com muitos slides).

### 3.3 Bruto nas integrações

`Post` (`packages/integrations/src/platform.ts`) ganha `raw: unknown` (o item original do Apify ou da
Meta, antes de normalizar). Preenchido por todas as `PlatformSource.fetchPosts`/`fetchPost` (Instagram e
LinkedIn no Apify) e pela fonte oficial do Instagram (`createInstagramOfficialSource`). Os fakes e
fixtures dos testes passam o próprio item da fixture. `raw` não vai para o banco por `upsertPosts`; só para
`job_item`.

### 3.4 Quais jobs gravam itens

`ingest_account`, `sync_account` e `analyze_url` (um item). Não gravam: `collect_comments` (o bruto traz o
autor; o `audience_comment` foi desenhado sem autor), `sync_profile`, `research_day` e os demais.

## 4. Cancelamento

### 4.1 Quem pode cancelar

Jobs canceláveis: `ingest_account`, `sync_account`, `analyze_url`, `sync_profile`, `collect_comments`,
`research_day`. Fora: `publish_card` (tem `cancel_publication` e a regra de nunca republicar),
`render_carousel`, `reanalyze_post`, `voice_guide`. Só `queued`/`running`; outro status → erro
`not_cancelable` (409 no `/v1`, `[not_cancelable]` no MCP).

### 4.2 Caminho (um caso de uso, dois transportes)

- `packages/core/src/actions/jobs.ts`: `cancelJob(deps, ctx, { jobId })`. Lê o job **como o usuário**
  (`withUser`, RLS garante a company), confere kind e status, chama `deps.jobs.cancelJob(jobId, profileId)`
  e devolve o job atualizado. Erros: `not_found`, `not_cancelable`.
- `JobsPort.cancelJob(jobId, profileId)` → `packages/jobs` (`cancelJob` em `store/jobs.ts` ou
  `cancel.ts`):
  1. `select public.cancel_job(...)` (atômico; se voltar nulo, o job fechou entre a leitura e o cancel →
     `not_cancelable`).
  2. Cancela no pg-boss o que ainda não começou: jobs das filas do kind (`ingest_account`,
     `sync_account`, …) e `analyze_post` com `data->>'jobId' = jobId` em estado `created`/`retry`, por
     `boss.cancel(name, ids)` (ids lidos de `pgboss.job`). Os `active` seguem e param no checkpoint.
- Transportes: `POST /v1/jobs/:id/cancel` (api, JWT) e tool `cancel_job` (MCP; descrição: confirmar com a
  pessoa antes). `get_job` passa a aceitar `canceled` no enum de status, e a espera do `wait_seconds`
  termina também em `canceled`.

### 4.3 Checkpoints nos handlers (cooperativo)

Helper `isCanceled(sql, jobId)` em `store/jobs.ts`. E todas as transições (`startJob`, `markJobRunning`,
`finishJob`, `failJob`) passam a ter `where status <> 'canceled'`: um handler atrasado nunca reabre nem
sobrescreve um job cancelado.

- `collectAccount`: confere antes do perfil, antes do fetch e **depois do fetch**. Depois do fetch e
  cancelado: grava os posts e os `job_item` (o Gabriel quer manter o que veio), **não** enfileira
  `analyze_post`; os novos ficam `analysis_status = 'pending'`.
- `analyze_post`: com `jobId` cancelado, sai sem analisar (o post fica `pending`, não `failed`).
- `analyze_url`, `sync_profile`: confere antes do trabalho caro.
- `collect_comments`: confere a cada mídia do laço.
- `research_day`: confere entre as etapas (plano, coleta, avaliação); cancelado no meio não grava
  `research_run` parcial como concluído (o `research_run` que já existir fica como está).

## 5. Web

### 5.1 Histórico

Cada linha do `JobHistory` vira link para `/conexoes/coletas/[id]` (linha inteira clicável, foco por
teclado). `LABELS.jobStatus.canceled = 'Cancelada'`, tom `neutral`. `JobStatus` do web ganha `canceled`
(e o `useActiveJobs` já tira da lista ativa o que não é `queued|running`).

### 5.2 Detalhe `/conexoes/coletas/[id]`

- **Cabeçalho:** tipo, conta (@), status ao vivo (o `useActiveJobs` do Realtime), progresso `x de y` com
  barra, origem, início, duração, erro, "Cancelada por você às 10:42" quando houver. Botão **Cancelar
  coleta** (só cancelável e `queued|running`), com confirmação inline (não `window.confirm`): "Parar esta
  coleta? O que já veio fica; os posts sem análise ficam pendentes." → `POST /v1/jobs/:id/cancel`.
- **Itens** (só nos kinds da §3.4): lista de `job_item` por `position`, com miniatura e legenda curta
  (do `post`, quando há `post_id`; senão do bruto, campos comuns `caption`/`displayUrl`/`url`), selo do
  `fate` ("Novo", "Já existia", "Fora da janela", "Fixado antigo") e selo da análise do post
  ("Pendente", "Analisado", "Falhou: motivo", de `pending`/`done`/`failed`). Filtro simples por destino
  (todos / novos / já existiam / descartados). Contadores no topo ("12 itens: 5 novos, 6 já existiam, 1
  descartado").
- **Ver bruto:** cada item abre um painel lateral (Sheet/Dialog já usado no app) com o JSON formatado,
  botão "Copiar JSON" e o link do post na rede.
- Kinds sem itens: o bloco mostra "Esta coleta não guarda itens" e, nos de contagem, só o progresso.
- Itens com mais de 30 dias: "Os itens desta coleta já saíram (guardamos 30 dias)".
- Leitura direto do Supabase com o JWT, filtrando `company_id` do workspace (RLS é teto). Recarrega os
  itens quando o job do Realtime muda de progresso/status.

## 6. Erros e bordas

- Cancelar duas vezes / job que acabou de fechar → `not_cancelable` (a tela relê e some o botão).
- Retry do pg-boss num job cancelado: o handler vê `canceled` no primeiro checkpoint e sai sem erro.
- Retry de `collectAccount` depois de gravar itens: `job_item` do job é apagado e regravado no início do
  passo de gravação (idempotente por job).
- `analyze_post_failed` (dead letter) de job cancelado: grava o erro do post como hoje, mas o
  `increment_job_progress` não soma (função nova).
- Superadmin cancela em company alheia: permitido (RLS já dá acesso); `canceled_by` registra quem.

## 7. Testes

- `packages/db`: tenancy de `job_item` (company A não lê B; `authenticated`/`app_user` não escrevem);
  `cancel_job` e `increment_job_progress` novos (cancelado não soma, não reabre).
- `packages/jobs`: `collectAccount` grava `job_item` com `fate` certo (novo, existente, fora da janela);
  cancelado depois do fetch grava posts e itens e não enfileira análise; `analyze_post` com job cancelado
  sai sem analisar; transições não sobrescrevem `canceled`; `cancelJob` cancela os `analyze_post`
  `created` do job no pg-boss; cleanup apaga > 30 dias.
- `packages/integrations`: `raw` presente nos `Post` das fontes (fixtures).
- `packages/core`: `cancelJob` (not_found de outra company, not_cancelable por kind e por status).
- `apps/api`: `POST /v1/jobs/:id/cancel` (200, 404, 409). `apps/mcp`: `cancel_job` e `get_job` com
  `canceled`.
- `apps/web`: histórico com link; detalhe com itens, filtro, bruto e botão de cancelar (Supabase e api
  mockados).

## 8. Fora do escopo

Reanalisar em lote, rodar de novo, apagar post pela tela, abortar o run do Apify, bruto de perfil e de
comentários, `job_item` no MCP.

## 9. Produção

Migrations `20261026000100` e `0101` (`supabase db push`) antes do merge em `main` e do redeploy de api
(Fly: cron novo), mcp e web. Só somam (o valor de enum novo não quebra o código antigo, que nunca o
grava; a função recriada mantém a assinatura).

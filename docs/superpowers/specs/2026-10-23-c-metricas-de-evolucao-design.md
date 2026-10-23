# Métricas de evolução (C1) e métricas oficiais do Instagram (C2) — design

Data: 2026-10-23 · Status: aprovado em conversa, aguardando revisão do spec ·
Roadmap e contratos: [`2026-10-23-releitura-noe-roadmap-design.md`](2026-10-23-releitura-noe-roadmap-design.md)

## Objetivo

Hoje cada post tem só o número **de agora** (e uma série crua de snapshots que
para aos 30 dias). Não dá para responder "esse reel foi melhor que o anterior
**na mesma idade**?" nem "quantos seguidores ganhei ontem?", e quem conecta o
Instagram não vê alcance, salvamentos, tempo assistido nem seguidores por post.

- **C1 (sem API oficial, onda 1):** curva do post em 1/3/7/14/28 dias com
  comparação contra a própria conta na mesma idade; janela de acompanhamento de
  **90 dias**; seguidores líquidos por dia.
- **C2 (depois de D, onda 2):** job diário `official_insights` que lê os
  insights oficiais da conta `own` de Instagram conectada e grava junto das
  séries que já existem; oficial vence o Apify para essa conta.

Critérios de sucesso: `get_post` traz `growth` com 5 pontos e a razão contra a
conta; o detalhe do post no web mostra a curva; `list_posts` ordena "quem
estava melhor no dia 7"; o dashboard mostra o líquido de seguidores por dia;
um post de 80 dias continua ganhando snapshot; com o Instagram conectado,
`get_post`/`get_account_overview` e o dashboard mostram alcance, saves,
shares, follows e tempo assistido.

Fora do escopo: insights de conta (`follower_count`, alcance diário da conta),
stories, anúncios, LinkedIn oficial (C2 é só Instagram), mudar a fórmula do
outlier, tool MCP nova (nenhuma: o C1 e o C2 só somam campos e argumentos, então
os testes que contam tools não mudam).

## Estado atual (verificado no código)

- `sync_account` (`handlers/sync-account.ts`) chama `fetchPosts(handle, { limit:
  INGEST_POST_LIMIT (50), newerThan: agora − SYNC_WINDOW_DAYS (30) })`. No
  Instagram são **dois runs** do `apify/instagram-scraper` (grid e aba Reels,
  cada um com `resultsLimit = limit` e `onlyPostsNewerThan`), juntados e
  cortados em `limit`; no LinkedIn um run do `harvestapi/linkedin-profile-posts`
  com `maxPosts` e `postedLimitDate`. `upsertPosts` grava um `post_snapshot` por
  post devolvido. **Post que não volta no run não ganha snapshot**: só subir a
  janela para 90 dias não basta, porque quem posta mais de ~50 vezes em 90 dias
  perde os mais antigos no corte do `limit`.
- Post que o sync encontra pela primeira vez vira `isNew` e é analisado
  (`analyze_post`).
- Seguidores: `daily_profiles` (4h) grava um `account_snapshot` por conta ativa
  (own, rival e reference); `followers_series` devolve o último do dia (SP) por
  rede e o `FollowersChart` desenha a linha. Falta o **líquido por dia**.
- `post_snapshot` tem `views, likes, comments, shares`; `account_snapshot` tem
  `followers, following, post_count` e o perfil. Nenhum dos dois tem fonte.
- `post_with_score` usa `p.*` (lista de colunas congelada na criação: coluna
  nova em `post` não aparece nem quebra a view).

---

## C1 — Curva do post, janela de 90 dias e seguidores por dia

### C1.1 Curva do post

**Marcos:** `GROWTH_DAYS = [1, 3, 7, 14, 28]` (exportado de
`packages/core/src/growth.ts`, espelhado no SQL). Para cada marco `d`, o ponto
é o **snapshot mais recente com `captured_at` em
`(posted_at + d − tolerância(d), posted_at + d]`**. Tolerância: 1 dia para 1 e
3, 2 dias para 7, 3 dias para 14, 5 dias para 28. Sem snapshot na faixa, o
ponto é nulo; isso evita usar o número do dia 2 como se fosse o do dia 7 quando
o sync falhou. Valor = `post_score_metric(platform, views, likes, comments,
shares)` do snapshot (views no Instagram, engajamento no LinkedIn). Como o sync
roda às 4h, o snapshot do marco tem idade real entre `d − 24h` e `d`: a idade
exata (`age_hours`) volta junto para a comparação ser honesta.

**Comparação na mesma idade:** para o marco `d`, a base é a mediana do valor no
marco `d` dos até 20 posts anteriores da mesma conta que **têm** esse ponto,
exigindo pelo menos 5 (mesma regra do outlier). `ratio = valor / base`.

Migration `supabase/migrations/20261024000300_curva_post.sql` (só soma):

- `public.post_growth_tolerance(p_day int) returns interval` — `immutable`,
  `set search_path = ''`, o `case` acima (marco fora da lista → `null`).
- `public.post_growth(p_post_ids uuid[])` → `table (post_id uuid, day int,
  reached boolean, captured_at timestamptz, value numeric, views int, likes int,
  comments int, shares int)`. Uma linha por post × marco (`cross join
  unnest(array[1,3,7,14,28])`), `left join lateral` no `post_snapshot` (índice
  `post_snapshot_post_captured_idx` já existe), `reached = posted_at + d <=
  now()`. Post sem `posted_at` não devolve linha.
- `public.post_value_at_day(p_post_id uuid, p_day int) returns numeric` —
  escalar com a mesma regra (para ordenar listas).
- `public.post_growth_baseline(p_post_id uuid)` → `table (day int,
  baseline_median numeric, posts int)`: para cada marco, `percentile_cont(0.5)`
  sobre `post_value_at_day(q.id, d)` não nulo dos 20 posts anteriores da conta
  (`(q.posted_at, q.id) < (p.posted_at, p.id)`, mesma ordem do
  `post_with_score`); `baseline_median` nulo com `posts < 5`.
- Todas `language sql stable security invoker set search_path = ''`; `revoke
  all ... from public, anon` e `grant execute ... to authenticated, app_user`
  (a RLS do `post`/`post_snapshot` vale dentro).

**Core.** `packages/core/src/growth.ts`: `GROWTH_DAYS`, tipo `GrowthPoint` e
`readGrowth(tx, companyId, postId)` (chama as duas funções e monta os pontos).
`missing` explica o nulo: `not_reached` (o post ainda não tem essa idade),
`no_snapshot` (não houve coleta na faixa: post entrou depois, sync falhou),
`metric_null` (snapshot sem a métrica, ex.: curtidas ocultas no LinkedIn).

**MCP — `get_post`** ganha:

```ts
growth: {
  metric: 'views' | 'engagement',
  points: Array<{
    day: 1 | 3 | 7 | 14 | 28,
    value: number | null,
    captured_at: string | null,      // ISO de São Paulo
    age_hours: number | null,        // idade real do post no snapshot usado
    missing: 'not_reached' | 'no_snapshot' | 'metric_null' | null,
    baseline_median: number | null,  // mediana da conta no mesmo marco
    baseline_posts: number,          // quantos posts anteriores tinham o marco
    ratio: number | null,            // value / baseline_median, 2 casas
  }>,
}
```

Linha nova no `summary`: `Curva (views): 1d 1,2 mil (0,8x) · 3d 4,5 mil (1,6x) ·
7d — (sem coleta) · 14d ainda não · 28d ainda não.` A descrição da tool cita
`growth` e "compare posts pela mesma idade, não pelo total".

**MCP — `list_posts`** ganha `at_day: 1|3|7|14|28` (opcional) e o sort
`at_day` (exige `at_day`; sem ele → `invalid_args` "passe `at_day` para
ordenar por idade"). Com `at_day`, cada item traz `at_day_value` e
`at_day_ratio` (nulos com `_null_reason`, via `metricWithReason`) e o filtro
implícito `posted_at <= now() − at_day` (só quem já tem a idade). O sort usa
`post_value_at_day(p.id, at_day)` como chave `k` do cursor (numérico, mesmo
formato dos sorts existentes; nulos por último). `top_outliers` e
`PostSummary` não mudam.

**Playbooks.** `analisar_meu_conteudo` e `analisar_rivais` ganham uma frase:
"compare posts pela curva (`list_posts` com `at_day: 7`, `get_post.growth`),
não pelo total: posts novos ainda não terminaram de crescer."

**Web — detalhe do post** (`components/library/PostDetail.tsx`): bloco
"Curva de crescimento" abaixo do `SnapshotChart`, componente novo
`components/library/GrowthCurve.tsx`: tabela de 5 colunas (1d, 3d, 7d, 14d,
28d) com o valor (`formatCompact`), a razão contra a conta (`1,6x`, verde ≥
1,5, vermelho < 0,5, como os tiers) e, no nulo, "ainda não" / "sem coleta" /
"—"; acima, uma linha mínima (recharts `LineChart`, sem eixo Y) com os pontos
da conta tracejados para comparação. Leitura em `lib/queries/posts.ts`:
`usePostGrowth(companyId, postId)` → `rpc('post_growth', { p_post_ids: [id] })`
+ `rpc('post_growth_baseline', { p_post_id: id })`, chave debaixo de
`postsKey` (o Realtime de `post` recarrega).

### C1.2 Janela de 90 dias

`packages/jobs/src/config.ts`, no bloco de C1:

```ts
export const SYNC_WINDOW_DAYS = 90               // era 30
/** Teto de posts por run do sync (o da ingestão segue INGEST_POST_LIMIT = 50). */
export const SYNC_POST_LIMIT = 120
```

`syncAccount` passa a chamar `collectAccount(deps, data, { newerThan, profile:
false, limit: SYNC_POST_LIMIT })` (`collectAccount` ganha `limit?`, padrão
`INGEST_POST_LIMIT`). Com 120, quem posta até ~1,3 por dia tem todos os posts de
90 dias medidos todo dia; acima disso, os mais antigos da janela param de ganhar
snapshot (aceito: perfil desse volume é exceção, e o log avisa quando o run
volta cheio: `sync_account: limite de 120 atingido em @x`).

**Custo.** O Apify cobra por resultado. Por conta e por dia, o sync devolve
≈ 2 × (posts do Instagram na janela) (grid + Reels; reel no feed aparece nos
dois) e 1 × (posts do LinkedIn). Com uma postagem por dia: Instagram de ~60 para
~180 resultados/dia (3×), LinkedIn de ~30 para ~90. Com o preço atual do
`apify/instagram-scraper` (na faixa de US$ 2–3 por mil resultados; confira no
console antes do deploy), uma conta diária passa de ~US$ 4 para ~US$ 12–16 por
mês; quem posta 3 vezes por semana fica em ~US$ 5. Rivais pesam igual a
própria. **Custo único:** na primeira rodada, posts de 30–90 dias que a
ingestão inicial não trouxe (contas com mais de 50 posts no período) entram
como novos e são analisados pelo Gemini uma vez (no máximo `SYNC_POST_LIMIT −
50` por conta).

### C1.3 Seguidores por dia

Confirmado: a curva de seguidores já existe (`account_snapshot` diário +
`followers_series`). Soma:

Migration `supabase/migrations/20261024000301_seguidores_por_dia.sql`:
`public.followers_daily(p_account_id uuid, p_from timestamptz, p_to
timestamptz, p_platform public.platform default null)` → `table (day date,
platform public.platform, followers int, net int, days_since_previous int)`.
Mesmo escopo do `followers_series` (a pessoa da conta nas redes pedidas), um
ponto por dia de SP e rede (último do dia). `net = followers − followers do
dia anterior com dado` (busca também o último ponto antes de `p_from`, para o
primeiro dia do período ter `net`); `days_since_previous` > 1 quando faltou
coleta (o líquido cobre mais de um dia); sem ponto anterior, `net` e
`days_since_previous` nulos. Mesmos grants e `security invoker`. O
`followers_series` fica como está.

- **Web:** `useFollowersSeries` passa a chamar `followers_daily` (mesmo shape
  + `net`); o `FollowersChart` ganha barras do líquido por dia (eixo
  secundário, verde/vermelho; na visão "Todas" com mais de uma rede, só a
  linha, como hoje) e o tooltip "+37 no dia" ou "+52 em 2 dias".
- **MCP — `get_account_overview`** ganha `followers_by_day: Array<{ day:
  string, followers: number, net: number | null, days_since_previous: number |
  null }>` (só a rede da conta) e, no `summary`, "melhor dia +X (data), pior
  dia −Y (data)".

### C1 — Testes

- `packages/db/test/curva-post.test.ts`: marco com snapshot na faixa; snapshot
  fora da tolerância → nulo; o mais recente da faixa vence; `reached` falso no
  futuro; LinkedIn usa engajamento; baseline com < 5 anteriores nulo e com 5+ a
  mediana certa; RLS (outra company não vê); `prosecdef` falso e
  `search_path=""` (como o teste do `frontend`).
- `packages/db/test/seguidores-por-dia.test.ts`: líquido, lacuna de 2 dias,
  ponto anterior a `p_from`, por rede.
- `packages/jobs/test/sync.test.ts`: espera `limit: SYNC_POST_LIMIT` e
  `newerThan` de 90 dias; aviso de limite cheio; ingestão continua com 50.
- `packages/core/test/mcp/posts.test.ts`: `growth` com os quatro `missing`;
  `list_posts` com `at_day` (filtro de idade, sort, cursor, `invalid_args`).
  `accounts.test.ts`: `followers_by_day`.
- Web (vitest): `GrowthCurve` com nulos; `FollowersChart` com barras.

---

## C2 — Métricas oficiais do Instagram

Começa depois que D estiver na `main`. Instagram API with Instagram Login
(`graph.instagram.com`), permissões `instagram_business_basic` e
`instagram_business_manage_insights`.

### O que C2 exige de D (contrato)

1. `platform_connection` com, no mínimo: `id`, `company_id`, `account_id`,
   `platform`, `status` (`active` | `expired` | `revoked` | `error`),
   `scopes text[]`, `external_user_id`, `last_error`.
2. Em `packages/jobs`:
   `getConnectionToken(sql, accountId, platform): Promise<{ connectionId:
   string; accessToken: string; scopes: string[]; externalUserId: string } |
   null>` — `null` sem conexão ou com `status ≠ 'active'`; D cuida do refresh
   do token longo.
   `setConnectionStatus(sql, connectionId, status: 'expired' | 'revoked' |
   'error', error: string): Promise<void>` — grava status e `last_error`.
3. Em `packages/integrations`: `createInstagramOfficial(token, opts?: { fetch?:
   typeof fetch })` (fetch injetável para teste) e `InstagramApiError` com
   `kind: 'auth' | 'permission' | 'rate_limit' | 'not_found' | 'unsupported' |
   'transient'`, `code`, `subcode` (mapeia o `error` da Graph: 190 → `auth`;
   10/200 → `permission`; 4/17/32/613/80002 → `rate_limit`; 100 com
   "unsupported"/"not available" → `unsupported`; 5xx e rede → `transient`).
4. `JobDeps.instagramOfficial(token)` (fábrica), para os testes injetarem fake.

Se D não entregar algum método abaixo no cliente, C2 o acrescenta no próprio
bloco do mesmo arquivo:

```ts
getMe(): Promise<{ userId: string; username: string; followers: number | null;
  follows: number | null; mediaCount: number | null }>
listMedia(opts: { since: Date; pageSize: number }): AsyncIterable<OfficialMedia>
// OfficialMedia = { id, shortcode, timestamp: Date, mediaType: 'IMAGE'|'VIDEO'|'CAROUSEL_ALBUM',
//                   productType: 'FEED'|'REELS'|'STORY'|'AD', permalink }
getMediaInsights(mediaId: string, metrics: readonly string[]): Promise<Record<string, number | null>>
usage(): { appPct: number | null; bucPct: number | null } // do último X-App-Usage / X-Business-Use-Case-Usage
```

`listMedia` pagina `/me/media?fields=id,shortcode,timestamp,media_type,media_product_type,permalink&limit=50`
pelo cursor `after` e para no primeiro item mais antigo que `since`.
`getMediaInsights` lê `values[0].value` ou `total_value.value` (as duas formas
existem na API).

### Métricas pedidas (`packages/integrations/src/instagram-official/insights.ts`)

```ts
export const MEDIA_METRICS = {
  FEED:  ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'reposts', 'follows', 'profile_visits'],
  REELS: ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'reposts',
          'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time', 'reels_skip_rate'],
} as const
```

`REELS` quando `productType = 'REELS'`; `FEED` para imagem, carrossel e vídeo
de feed (o álbum é consultado como um todo: filhos não têm insights);
`STORY` e `AD` são ignorados. `impressions` não existe mais para mídia
(descontinuado em 2024-07-02) e não é pedido. `total_interactions`,
`profile_activity` e `crossposted_views` ficam de fora (derivável, quebra por
ação, e post cruzado com Facebook não é caso do produto).

### Banco

Migration `supabase/migrations/20261024000600_insights_oficiais.sql` (só soma):

- `post_snapshot`: `source text not null default 'apify' check (source in
  ('apify', 'official'))`, `reach int`, `saves int`, `reposts int`, `follows
  int`, `profile_visits int`, `avg_watch_ms int`, `total_watch_ms bigint`,
  `skip_rate numeric` (0–100, como a API devolve). Todas nulas no Apify. Mapa:
  `saved → saves`, `ig_reels_avg_watch_time → avg_watch_ms`,
  `ig_reels_video_view_total_time → total_watch_ms`, `reels_skip_rate →
  skip_rate`; `views/likes/comments/shares` nas colunas existentes.
- `account_snapshot`: `source text not null default 'apify'` com o mesmo
  check.
- `post`: `official_metrics_at timestamptz` (última vez que o oficial gravou as
  métricas do post).
- Índice `post_snapshot_official_idx on post_snapshot (post_id, captured_at
  desc) where source = 'official'`.
- View `public.post_latest_official` (`security_invoker = true`): `distinct on
  (post_id)` o snapshot oficial mais recente, colunas `company_id, post_id,
  captured_at, views, likes, comments, shares, reach, saves, reposts, follows,
  profile_visits, avg_watch_ms, total_watch_ms, skip_rate`. `grant select to
  authenticated, app_user`. É o contrato que A (brief semanal) lê se existir.
- `public.official_summary(p_account_id uuid, p_from timestamptz, p_to
  timestamptz)` → `table (posts_with_data int, reach bigint, saves bigint,
  shares bigint, follows bigint, profile_visits bigint, median_reach numeric,
  median_avg_watch_ms numeric, last_captured_at timestamptz)` sobre os posts
  publicados no período com linha em `post_latest_official`. Mesmo padrão de
  grants/`security invoker`.
- Recria `post_growth` (drop + create) devolvendo também `source text`: no
  marco 1 prefere `apify` (o oficial chega com até 48h de atraso), nos outros
  prefere `official`; dentro da fonte, o mais recente. `post_value_at_day`
  segue a mesma regra.
- Recria `followers_series` e `followers_daily` (mesma assinatura): dentro do
  dia, snapshot `official` vence o `apify`.
- `packages/db/src/schema/domain.ts` (bloco de C2) descreve as colunas, o
  índice e a view; o `drift.test.ts` confere.

Escrita só pelos workers (conexão privilegiada): nenhum grant de escrita novo.
`authenticated` já lê `post_snapshot`/`account_snapshot` por tabela; as colunas
novas vêm junto.

### Job `official_insights`

`packages/jobs/src/config.ts` (bloco de C2):

```ts
export const OFFICIAL_INSIGHTS_CRON = '0 4 * * *'      // com daily_sync, daily_profiles e daily_research
export const OFFICIAL_WINDOW_DAYS = SYNC_WINDOW_DAYS     // 90
export const OFFICIAL_MEDIA_PAGE_SIZE = 50
/** Uso da cota (header) a partir do qual a conta para por hoje. */
export const OFFICIAL_USAGE_STOP_PCT = 90
/** Oficial gravado há menos que isto: o sync do Apify não sobrescreve as métricas do post. */
export const OFFICIAL_PREFERRED_HOURS = 72
export const OFFICIAL_INSIGHTS_EXPIRE_SECONDS = 15 * 60
```

`queues.ts`: `daily_official_insights` (cron) e `official_insights` (uma por
conta). `boss.ts`: `daily_official_insights` com `retries`;
`official_insights` com `retries`, `policy: 'singleton'` e `expireInSeconds:
OFFICIAL_INSIGHTS_EXPIRE_SECONDS`; o `boss.work` dela usa `localConcurrency: 2`. **Sem linha em
`job`** (não está em `JOB_QUEUES`): é rotina de fundo, como `embed_hooks`; o
log e o `last_error` da conexão contam o que deu errado.

`dailyOfficialInsights(deps)` (`handlers/daily.ts`): contas `kind = 'own'`,
`platform = 'instagram'`, `status = 'active'` com `platform_connection`
`active` e escopo `instagram_business_manage_insights`; envia
`official_insights { companyId, accountId }` com `singletonKey =
${accountId}:${dia de SP}`. Falha ao enfileirar uma não impede as outras.

`officialInsights(deps, data)` (`handlers/official-insights.ts`):

1. Confere que a conta ainda é `own`/`instagram`/`active`; senão sai.
2. `getConnectionToken`; `null` ou sem o escopo de insights → sai (log).
3. `getMe()` → `account_snapshot` com `source = 'official'`, `followers`,
   `following`, `post_count`, `display_name`, `platform_data = { source:
   'official', ig_user_id }` (bio, foto e catálogo continuam do
   `sync_profile`).
4. `listMedia({ since: agora − 90 dias })`; para cada mídia `FEED`/`REELS`,
   acha o `post` por `(company_id, 'instagram', external_id = shortcode)`. Sem
   post → pula (o sync do Apify descobre e analisa; o oficial pega no dia
   seguinte). Já existe snapshot oficial do post no mesmo dia de SP → pula
   (retry não duplica).
5. `getMediaInsights(id, MEDIA_METRICS[tipo])` e, numa transação por mídia:
   `post_snapshot` (`source = 'official'`, métricas acima) e `update post set
   views, likes, comments, shares` (nula mantém a anterior, como o
   `keepKnown`), `official_metrics_at = metrics_updated_at = agora`.
6. Depois de cada chamada, `usage()`: acima de `OFFICIAL_USAGE_STOP_PCT` para a
   conta por hoje (log com quantas mídias faltaram; amanhã continua).

**Erros.** `auth` → `setConnectionStatus(id, 'expired', mensagem)` e sai sem
retry (o web de D pede para reconectar); `permission` → `'error'`,
`missing_permission: instagram_business_manage_insights`, sem retry;
`rate_limit` → para a conta por hoje sem lançar; `unsupported`/`not_found` numa
mídia (post de antes da conversão para conta profissional, mídia apagada) →
pula a mídia; `transient` → lança (o pg-boss refaz com backoff). Se todas as
mídias falharem com `transient`, o job lança.

**Oficial vence o Apify.** `upsertPosts` (`store/posts.ts`): para
`views/likes/comments/shares` e `metrics_updated_at`, `case when
post.official_metrics_at > excluded.metrics_updated_at − 72h then <valor atual>
else <regra de hoje> end`. O snapshot do Apify continua sendo gravado
(`source = 'apify'`): as séries só crescem e as duas fontes ficam lado a lado.
Se a conexão cair, em 72h o Apify volta a atualizar o post sozinho. Score e
outlier não mudam de fórmula (views); a base da conta mistura as duas fontes
durante a transição, o que é aceito.

**Atraso de 48h.** Os números de uma mídia de menos de 48h podem vir baixos: o
marco 1 da curva prefere Apify, e o web/MCP mostram "até 48h de atraso" ao lado
do oficial. Account-level: `followers_count` vale para qualquer conta; os
insights de conta que exigem 100+ seguidores não são usados.

### Core e MCP

- `get_post` ganha `official: { captured_at, views, reach, saves, shares,
  reposts, follows, profile_visits, avg_watch_seconds, total_watch_seconds,
  skip_rate } | null` (de `post_latest_official`; ms viram segundos com 1
  casa; métricas com `metricWithReason`, e `follows`/`profile_visits` de reel e
  `avg_watch`/`skip_rate` de feed com `not_exposed_by_platform`). Cada item de
  `snapshots` ganha `source` e as colunas novas; `growth.points[]` ganha
  `source`. `summary`: "Oficial (até 48h de atraso): alcance 8,1 mil, 312
  salvamentos, 95 compartilhamentos, 41 seguidores, 7,4 s assistidos em média."
- `get_account_overview` ganha `official: { posts_with_data, reach, saves,
  shares, follows, profile_visits, median_reach, median_avg_watch_seconds,
  last_captured_at } | null` (via `official_summary`; nulo para rival, LinkedIn
  ou sem conexão) e `followers_source: 'official' | 'apify'` (do snapshot de
  `followers_end`).
- `list_posts`/`top_outliers` não mudam (as métricas do post já são as
  oficiais para a conta conectada).

### Web

- **Dashboard**: painel novo `components/dashboard/OfficialMetrics.tsx`, só
  com conta `own` de Instagram no escopo: com `official_summary.posts_with_data
  > 0`, `MetricCard`s de Alcance, Salvamentos, Compartilhamentos, Seguidores
  pelos posts e Tempo médio assistido (reels), com "Instagram oficial · até 48h
  de atraso · atualizado há X"; sem conexão, uma linha "Conecte o Instagram
  para ver alcance, salvamentos e tempo assistido" com link para
  `/conectar/redes` (rota de D). `useOfficialSummary` em
  `lib/queries/dashboard.ts`.
- **Detalhe do post**: bloco "Métricas oficiais" com as mesmas métricas do
  `get_post.official`; o `SnapshotChart` desenha um ponto por dia de SP,
  preferindo o oficial (sem zigue-zague entre fontes); a `GrowthCurve` mostra
  um selo "oficial" nos pontos dessa fonte.
- `src/lib/database.types.ts` regerado no fim.

### C2 — Testes (Meta nunca chamada)

Fixtures sintéticas com os nomes de campo reais em
`packages/integrations/fixtures/instagram-official/`: `me.json`,
`media-page-1.json` (com `paging.cursors.after`), `media-page-2.json` (cruza o
`since`), `insights-reel.json`, `insights-feed.json`,
`insights-total-value.json`, `error-190.json`, `error-rate-limit-80002.json`,
`error-unsupported-100.json`, mais headers `X-Business-Use-Case-Usage` de 50% e
95%. `scripts/record-fixtures.ts` ganha o modo `IG_OFFICIAL_TOKEN=...` (só
grava, nunca roda em teste).

- `packages/integrations/test/instagram-official-insights.test.ts`: escolha
  FEED/REELS/ignorado, paginação para no `since`, as duas formas de valor,
  mapa de erros, `usage()`.
- `packages/jobs/test/official-insights.test.ts`: snapshot `official` com as
  colunas certas e post atualizado; shortcode desconhecido e story pulados;
  retry no mesmo dia não duplica; 190 marca `expired` e não lança; sem escopo
  sai sem chamar; uso 95% para no meio; `transient` lança; o cron só enfileira
  contas own/instagram/active com conexão ativa.
- `packages/jobs/test/sync.test.ts`: oficial com < 72h segura as métricas do
  post e o snapshot do Apify é gravado; com > 72h o Apify volta a valer.
- `packages/db/test/insights-oficiais.test.ts`: `post_latest_official`,
  `official_summary`, preferência de fonte em `post_growth` (marco 1 vs 7) e em
  `followers_daily`, RLS e `security_invoker` da view.
- Core (`posts.test.ts`, `accounts.test.ts`): `official` presente, nulo e com
  `not_exposed_by_platform`; web (vitest): painel com dados, sem conexão e
  escondido para LinkedIn.

---

## Casos de borda

| Caso | Comportamento |
|---|---|
| Post entrou na biblioteca já com 20 dias | marcos 1–14 `no_snapshot`; 28 aparece quando chegar |
| Sync falhou no dia do marco | `no_snapshot` (tolerância evita o número de outro dia) |
| Post fixado antigo | o filtro de `newerThan` já descarta; não ganha snapshot depois de 90 dias |
| Conta posta mais de 120 vezes em 90 dias | os mais antigos da janela param de ganhar snapshot; log avisa |
| Conta com < 5 posts anteriores | `baseline_median`/`ratio` nulos |
| Curtidas ocultas (LinkedIn) | `metric_null` se likes/comments/shares todos nulos |
| Rede trocada no seletor ("Todas") | `followers_daily` por rede; barras só com uma rede |
| Conexão expira no meio do job | `expired`, para; Apify segue e assume as métricas do post em 72h |
| Reel sem `follows`/`profile_visits` | nulo com `not_exposed_by_platform` |
| Conta conectada é de outro @ que a `own` | D impede na conexão; C2 só usa a conexão ligada ao `account_id` |
| Dois workers no mesmo dia | `singletonKey` por conta e dia + checagem de snapshot do dia |

## Rollout

**C1** (onda 1, primeiro merge da onda):
1. `pnpm exec supabase db push --db-url "$DATABASE_URL"` com
   `20261024000300` e `20261024000301` antes do merge (só somam).
2. Merge e `fly deploy --remote-only` da api (a janela nova vale nos workers);
   web pela Vercel; mcp.
3. Na primeira rodada das 4h, conferir no log o volume de `analyze_post` (posts
   antigos novos) e, depois de uma semana, o gasto do Apify no console contra a
   estimativa acima.

**C2** (onda 2, depois de D na `main`):
1. `db push` de `20261024000600` antes do merge.
2. Deploy da api, web e mcp. Na manhã seguinte, com a conta do Gabriel
   conectada: `select source, count(*) from post_snapshot where captured_at >
   now() - interval '1 day' group by 1` mostra linhas `official`, e o
   `get_post` de um reel traz `official`.
3. Avisar A que `post_latest_official` está na nuvem.

## Seção para o `CLAUDE.md`

```md
- **Métricas de evolução (C1):** curva do post em 1/3/7/14/28 dias
  (`post_growth`, `post_growth_baseline`, `post_value_at_day`; snapshot mais
  recente dentro da tolerância do marco, senão nulo), em `get_post.growth`, no
  `list_posts` com `at_day` e no detalhe do post. O sync mede posts de até
  `SYNC_WINDOW_DAYS = 90` dias com `SYNC_POST_LIMIT = 120` por run (a ingestão
  segue com 50); custa ~3× o Apify de antes por conta. Seguidores líquidos por
  dia em `followers_daily` (dashboard e `get_account_overview.followers_by_day`).
- **Métricas oficiais do Instagram (C2):** `official_insights` às 4h, só para a
  conta `own` de Instagram com `platform_connection` ativa e escopo de
  insights; grava `post_snapshot`/`account_snapshot` com `source = 'official'`
  (reach, saves, reposts, follows, profile_visits, avg/total watch, skip_rate).
  Oficial com menos de 72h vence o Apify nas métricas do post; outlier não muda.
  Leitura por `post_latest_official` e `official_summary`. Token inválido marca
  a conexão (`setConnectionStatus`); cota acima de 90% para a conta por hoje.
  Meta nunca é chamada em teste (fixtures em `fixtures/instagram-official/`).
```

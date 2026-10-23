# A — Ciclo de aprendizado — design

Data: 2026-10-23 · Status: aprovado em conversa pelo Gabriel (sub-projeto A do
[roadmap da releitura do Noe](2026-10-23-releitura-noe-roadmap-design.md)),
aguardando revisão do spec.

## Objetivo

Fechar o laço "publiquei → aprendi → a próxima ideia já sabe". Hoje o brief de
desempenho só existe se a pessoa rodar `analisar_meu_conteudo` e aprovar; o card
publicado só mostra views; e ideia esquecida na pipeline não aparece em lugar
nenhum.

Critérios de sucesso:

1. Toda segunda às 5h (São Paulo) o brief de cada rede se atualiza sozinho para
   quem tem posts próprios medidos o bastante, no mesmo formato do "Brief para
   roteiro" do playbook, sem ninguém pedir. O caminho manual pelo MCP continua.
2. Cada card publicado com post ligado mostra quanto rendeu (multiplicador,
   faixa e views ou engajamento) no MCP e no web; `get_pipeline_results` diz
   quais fontes, arquétipos, formatos e variações rendem.
3. Card parado há mais de 7 dias em ideia/roteiro/pronto aparece no
   `get_workspace` e ganha um selo "parado há N d" no quadro.

Fora do escopo: ligar `published_post_id` sozinho (é de D, que publica e liga;
hoje a ligação é manual, no editor ou no `update_pipeline_card`); tela de
resultados agregados no web (só MCP neste sub-projeto); métricas oficiais
(C2; o brief passa a usá-las quando existirem, em outra spec); mexer na
fórmula do outlier.

## Definições comuns

- **Outlier** é o que já existe em `post_with_score.outlier_score`: métrica da
  rede ÷ mediana dos 20 posts anteriores da conta (nulo com menos de 5
  anteriores). Métrica: views no Instagram; engajamento (curtidas +
  2·comentários + 3·compartilhamentos) no LinkedIn. Faixa: `outlier_tier`.
- **Post maduro**: `posted_at` há pelo menos **14 dias**. Mais novo que isso a
  métrica ainda sobe: entra nas contagens como "medindo", nunca nas medianas.
- **Acerto**: outlier **≥ 2×** (a faixa `hit` ou `viral`). Taxa de acerto =
  acertos ÷ posts maduros do grupo.
- **Amostra pequena**: grupo com menos de 3 posts. Aparece, marcado, e nunca é
  "o melhor grupo".
- **Análise vigente** de um post: a `post_analysis` mais recente dele
  (`distinct on (post_id) order by created_at desc`), como no
  `loadResearchContext`.
- A régua de 14 dias vive em dois lugares, com o mesmo valor e comentário
  apontando um para o outro: `BRIEF_MATURE_DAYS` em `packages/jobs/src/config.ts`
  e `RESULT_MATURE_DAYS` em `packages/core` (o `jobs` não importa o `core`).

## Banco

Migration `supabase/migrations/20261024000100_ciclo_aprendizado.sql` (faixa de A
no roadmap). Só soma; código antigo ignora a coluna e o índice.

```sql
-- Brief automático: impressão digital dos posts que o geraram (só os workers gravam).
alter table public.content_brief add column input_fingerprint text;

-- Card parado: get_workspace procura por company e updated_at nas colunas abertas.
create index pipeline_card_open_updated_idx
  on public.pipeline_card (company_id, updated_at)
  where status in ('idea', 'script', 'ready');
```

- `input_fingerprint` não ganha grant para `app_user`: o insert do core
  (`saveContentBrief`) não a envia, então fica nula nos briefs manuais. Leitura
  segue o `grant select` da tabela.
- `content_brief.origin = 'automation'` com `origin_detail = 'weekly_brief'` e
  `created_by` nulo identifica o brief automático (o enum `origin` já tem
  `automation`).
- Drizzle (`packages/db/src/schema/domain.ts`, no bloco de `contentBrief`):
  `inputFingerprint: text('input_fingerprint')`. Regerar
  `apps/web/src/lib/database.types.ts` no fim.
- Nada de `job` para o brief semanal (sem linha em `job`, sem mudar o
  `job_kind_check`): é uma rotina como `daily_sync`; o resultado visível é a
  linha nova de `content_brief`.

## 1. Brief semanal automático (`packages/jobs`)

### Filas e agenda

`queues.ts` (no fim do objeto): `weekly_brief` e `weekly_brief_company`.

`config.ts`, bloco novo "Brief semanal":

| Constante | Valor | Para quê |
|---|---|---|
| `WEEKLY_BRIEF_CRON` | `'0 5 * * 1'` | segunda 5h, `CRON_TZ`; depois do `daily_sync` das 4h |
| `BRIEF_WINDOW_DAYS` | `90` | janela de posts; vira `period_days` do brief |
| `BRIEF_MATURE_DAYS` | `14` | posts mais novos ficam de fora |
| `BRIEF_MIN_POSTS` | `8` | posts maduros com outlier e análise vigente, por rede |
| `BRIEF_HIT` | `2` | limiar do acerto |
| `BRIEF_MANUAL_GRACE_DAYS` | `7` | brief manual mais novo que isso não é substituído |
| `BRIEF_TOP_POSTS` | `5` | topo e fundo mandados ao Gemini |
| `BRIEF_TOPICS_MAX` | `8` | grupos de tema (os de mais posts) |
| `BRIEF_EXPIRE_SECONDS` | `600` | tempo máximo `active` de `weekly_brief_company` |

`boss.ts` (cada um no próprio bloco, sem reordenar):

- `QUEUE_CONFIG`: `['weekly_brief', retries]` e
  `['weekly_brief_company', { ...retries, policy: 'exclusive', expireInSeconds: BRIEF_EXPIRE_SECONDS }]`.
  Fora de `JOB_QUEUES` (não há linha em `job`) e sem dead letter: esgotadas as
  3 tentativas, o pg-boss marca `failed` e o erro fica no log.
- `bossEnqueue`: `weekly_brief_company` leva `singletonKey = companyId`. Com
  `exclusive`, um segundo envio para a mesma company enquanto há um na fila ou
  rodando é descartado.
- `registerWorkers`: `boss.work('weekly_brief', each(() => weeklyBrief(deps)))`
  e `boss.work<WeeklyBriefData>('weekly_brief_company', each((j) => weeklyBriefCompany(deps, j.data)))`.
- `scheduleCrons`: `boss.schedule('weekly_brief', WEEKLY_BRIEF_CRON, null, { tz: CRON_TZ })`.

### Código

```
packages/jobs/src/brief/
  eligible.ts     # loadBriefPosts(sql, companyId, platform, now)
  aggregate.ts    # aggregateBrief(posts) — puro
  fingerprint.ts  # briefFingerprint(posts) — puro
  draft.ts        # WeeklyBriefDraft (zod) + draftBrief(ai, input)
  render.ts       # renderBrief(platform, aggregates, draft, posts, now) — puro
  prompts/weekly-brief.md
packages/jobs/src/handlers/weekly-brief.ts   # weeklyBrief, weeklyBriefCompany
```

O `build` do `packages/jobs` passa a copiar também `src/brief/prompts`
(`['analysis','research','brief']` no `cpSync`).

### `weeklyBrief(deps)` — o cron

Uma consulta com a conexão privilegiada: companies que têm, em alguma rede, pelo
menos `BRIEF_MIN_POSTS` posts **elegíveis**. Para cada uma,
`deps.enqueue('weekly_brief_company', { companyId })` dentro de `try/catch` (uma
company que falha vai para o log e não para as outras), como o `dailyResearch`.

**Post elegível** (mesma regra no cron e no handler, em `eligible.ts`):

- de `account.kind = 'own'` com `account.status = 'active'`;
- `posted_at` entre `now − 90 d` e `now − 14 d`;
- `post_with_score.outlier_score` não nulo;
- `analysis_status = 'done'` e com análise vigente.

Company sem conta própria, ou só com posts recentes, ou com menos de 8 medidos
numa rede, não entra (nem chama o Gemini). Ela continua tendo o caminho manual.

### `weeklyBriefCompany(deps, { companyId })` — por company

Para cada rede (`instagram`, `linkedin`) da company, em sequência:

1. `loadBriefPosts`: os posts elegíveis da rede com a análise vigente
   (`hook_structure`, `visual_format`, `content_structure`, `topic`,
   `spoken_hook`, `text_hook`, `hook_framework`, `duration_seconds`, `format`,
   `caption`) e o `outlier_score`, `outlier_tier`, métrica e `url`. Conta à parte
   quantos posts da janela ficaram de fora por terem menos de 14 dias
   (`maturingCount`). Menos de `BRIEF_MIN_POSTS` → pula a rede.
2. `briefFingerprint`: `sha256` de `post_id:outlier(2 casas):model` dos posts,
   ordenados por `post_id`.
3. **Pular** a rede se o brief mais recente dela:
   - tem o mesmo `input_fingerprint` (nada mudou desde o último automático:
     a pessoa parou de postar e as métricas congelaram); ou
   - é manual (`origin <> 'automation'`) e tem menos de
     `BRIEF_MANUAL_GRACE_DAYS` (a pessoa acabou de aprovar um pelo MCP; ele vale
     até a segunda seguinte).
4. `aggregateBrief` (puro, sobre as linhas; a seleção e os filtros são SQL, a
   conta é TypeScript para testar sem banco): por dimensão, grupos com `n`,
   mediana do outlier, acertos, taxa de acerto, `small` (`n < 3`) e o melhor e
   o pior post do grupo. Dimensões:
   - `hook_structure`, `content_structure`, `format`;
   - `visual_format` (só onde houver valor);
   - `duration` em faixas `0–15`, `16–30`, `31–45`, `46–60`, `60+` s (só posts
     com `duration_seconds`; no LinkedIn só os vídeos, então costuma sumir);
   - `topic` (aparado, sem caixa; os `BRIEF_TOPICS_MAX` grupos com mais posts).
   Valor nulo não forma grupo. Também: visão geral (posts, mediana da métrica,
   acertos, `maturingCount`), `BRIEF_TOP_POSTS` do topo e do fundo por outlier.
5. `draftBrief`: uma chamada `deps.ai.structured` (contrato abaixo).
6. `renderBrief` monta o markdown (formato abaixo), até `20 000` caracteres
   (corta a tabela de evidência primeiro, nunca o bloco do topo).
7. Grava, com a conexão privilegiada, uma linha em `content_brief`:
   `platform`, `body`, `period_days = 90`, `origin = 'automation'`,
   `origin_detail = 'weekly_brief'`, `created_by = null`, `input_fingerprint`.

Cada rede grava na própria transação: a rede que já gravou não refaz se a
seguinte falhar e o pg-boss tentar de novo, porque o retry cai no "mesmo
fingerprint". Erro do Gemini lança (retry); resposta que não passa no zod lança
igual.

### Contrato do Gemini

Prompt em `packages/jobs/src/brief/prompts/weekly-brief.md` (sistema). Diz: você
recebe agregados já calculados e os posts do topo e do fundo de uma conta;
escreva o brief para roteiro em PT-BR; **não invente números** (os números do
texto vêm dos agregados); padrão com menos de 3 posts não é padrão; aponte o
grupo pouco explorado (boa mediana, poucos posts); compare hook do topo com o do
fundo; no LinkedIn o hook são as primeiras linhas antes do "ver mais" e a
métrica é engajamento, não views. Cite posts só pelos refs dados (`p1`…`pN`).

Texto do usuário (montado em `draft.ts`): rede e métrica; `businessLines` do
perfil de negócio (reaproveitado de `research/business.ts`); visão geral; um
JSON por dimensão com os grupos; os posts do topo e do fundo, um JSON por linha
com `ref`, outlier, tier, formato, estrutura do hook, hook (`spoken_hook` ??
`text_hook` ?? os 150 primeiros caracteres da `caption`), tema, duração.

```ts
export const WeeklyBriefDraft = z.object({
  hooks: z.string().describe('estruturas de hook que mais rendem, 1 linha'),
  visual_format: z.string().describe('formato visual que mais rende, 1 linha; "não se aplica" no LinkedIn sem vídeo'),
  duration: z.string().describe('duração ideal (ou tamanho/formato do post no LinkedIn), 1 linha'),
  topics: z.string().describe('temas fortes, 1 linha'),
  avoid: z.string().describe('o que evitar, 1 linha'),
  hook_templates: z
    .array(z.object({ template: z.string().describe('modelo reutilizável com lacunas: "Vou te ensinar a [X] em 30 segundos"'), ref: z.string() }))
    .describe('até 5, do melhor para o pior'),
  recommendations: z
    .array(z.object({ text: z.string(), refs: z.array(z.string()) }))
    .describe('exatamente 3, cada uma ligada a posts'),
  caveat: z.string().nullable().describe('aviso de amostra pequena ou viés; nulo se não houver'),
})
```

Depois da resposta, como no `evaluateResearch`: refs fora da lista saem;
`hook_templates` sem ref válido caem; corta em 5 modelos e 3 recomendações. O
hook real e o multiplicador ao lado de cada modelo vêm do post, não do Gemini.

### Formato do brief gravado

Mesma forma do "Brief para roteiro" de `analisar_meu_conteudo` (o bloco de até
10 linhas no topo, a evidência embaixo), para os playbooks e a pesquisa do dia
lerem igual:

```markdown
## Brief para roteiro — Instagram
_Automático, segunda 26/10/2026 · 23 posts de 90 dias (4 de fora, com menos de 14 dias) · mediana 1.240 views · 6 acertos (≥2×)_

- **Hooks que mais rendem:** …
- **Formato visual:** …
- **Duração ideal:** …
- **Temas fortes:** …
- **Evitar:** …

### Modelos de hook
- "Vou te ensinar a [X] em 30 segundos" ← "Vou te ensinar a montar um agente em 30 segundos" (4,2×, <url>)

### Recomendações
1. … (posts: 4,2× <url>; 3,1× <url>)

### Evidência
| Dimensão | Grupo | Posts | Mediana | ≥2× |
|---|---|---|---|---|
| Estrutura do hook | Choque | 6 | 2,4× | 4 de 6 |
| … | … | 2 ⚠ | … | … |

_⚠ = menos de 3 posts: não é padrão._ {caveat}
```

No LinkedIn o cabeçalho diz "mediana N de engajamento".

## 2. Resultado volta para a ideia (`packages/core`)

### Resultado de um card

`packages/core/src/actions/pipeline-results.ts` exporta o tipo e o SQL de um
`left join lateral` em `post_with_score` pelo `published_post_id`, usados por
`list_pipeline`, `get_pipeline_card` e `get_pipeline_results`:

```ts
export const RESULT_MATURE_DAYS = 14 // mesmo valor de BRIEF_MATURE_DAYS (packages/jobs)
export type CardResult = {
  post_id: string; url: string | null; posted_at: string | null
  score_metric: 'views' | 'engagement'; metric_value: number | null
  views: number | null; likes: number | null; comments: number | null; shares: number | null
  outlier_score: number | null; outlier_tier: OutlierTier | null
  maturing: boolean // posted_at há menos de 14 dias
}
```

- MCP `CardItem` ganha `result: CardResult | null` (nulo sem post ligado). A
  linha do `cardLine` ganha, quando há resultado, ` · rendeu 3,4× hit (12.300 views)`
  (LinkedIn: `(230 de engajamento)`; `medindo` no lugar do tier quando
  `maturing`; `sem multiplicador` quando o outlier é nulo).
- `get_pipeline_card`: o texto ganha a linha "Resultado: …" com o mesmo
  conteúdo e, se `maturing`, "o post tem N dias: o número ainda sobe".
- A descrição de `update_pipeline_card` passa a dizer que ligar
  `published_post_id` faz o card mostrar o resultado e entrar no
  `get_pipeline_results`.

### Consulta `getPipelineResults(deps, ctx, { platform?, periodDays? })`

Lê como o usuário (`withUser`, filtrando por `ctx.companyId`). Base: cards
`status = 'published'` da company (e da `platform`, se vier). Com post ligado,
entram os de `post.posted_at >= now − periodDays` (padrão 90, de 7 a 365); os
sem post ligado entram pela `updated_at` na mesma janela.

Totais: `published` (cards publicados), `unlinked` (sem post ligado), `maturing`
(post com menos de 14 dias), `unmeasured` (outlier nulo), `measured` (o resto,
a base das medianas).

Grupos (cada um `{ key, label, n, median_outlier, hits, hit_rate, small, best }`,
`best = { card_id, title, outlier_score } | null`), ordenados pela mediana:

| Grupo | Chave | Rótulo |
|---|---|---|
| `by_source` | `source_type` | Pesquisa do dia, Meu post, Inspiração (rival e reference juntos), Reddit, Livre |
| `by_archetype` | cada número de `research_idea.archetypes` do `source_research_idea_id` (um card com 2 arquétipos conta nos 2) | `ARCHETYPE_NAMES` |
| `by_format` | `pipeline_card.format` | rótulo do formato |
| `by_lineage` | `parent_card_id` nulo → `original`; senão `variation` | Original, Variação |

Mediana e acertos em TypeScript (`summarizeResults(rows)`, puro), sobre os
`measured`. Sem `platform`, as duas redes se misturam: o outlier é relativo à
própria conta, então dá para somar, e o texto avisa.

### Tool `get_pipeline_results` (`packages/core/src/mcp/tools/pipeline.ts`)

- Input: `platform` (`platformArg`, opcional: "Só cards desta rede; sem ela,
  as duas juntas") e `period_days` (inteiro 7–365, opcional: "Janela pela data do
  post publicado; padrão 90").
- Output: `{ period_days, platform: platform | null, totals, by_source, by_archetype, by_format, by_lineage }`.
- `annotations: { readOnlyHint: true, idempotentHint: true }`; exige company.
- Descrição: "Use para saber de onde vêm os acertos da pessoa: dos cards
  publicados com post ligado, quanto rendeu cada fonte (pesquisa do dia, posts
  próprios, inspiração, livre), cada arquétipo da pesquisa, cada formato e as
  variações contra os originais — posts, mediana do outlier e taxa de acerto
  (≥2×). Posts com menos de 14 dias ficam de fora das medianas. Só conta card com
  `published_post_id`: card publicado sem post ligado aparece em `unlinked`."
- Texto: "N cards publicados em D dias (M medidos, K medindo, U sem post
  ligado — ligue com `update_pipeline_card` e `published_post_id`)." e uma
  tabela curta por grupo; grupos `small` com "(amostra pequena)". Sem nenhum
  medido: "Ainda não há card publicado medido; ligue os posts aos cards e volte
  depois de 14 dias."
- Entra no bloco de A da lista `TOOLS` (`packages/core/src/mcp/index.ts`), logo
  depois das tools de pipeline.

### Playbook `analisar_meu_conteudo`

Novo passo entre o 4 e o 5 atuais (renumerar os seguintes):

> 5. Chame `get_pipeline_results` com a `platform` da conta e `period_days`
> {{periodo_dias}}. Ele mostra, entre os cards publicados com post ligado, quais
> fontes (pesquisa do dia, posts próprios, inspiração, livre), arquétipos da
> pesquisa, formatos e variações rendem mais. Se `unlinked` for maior que zero,
> diga quantos cards publicados estão sem post ligado e ofereça ligar (o post
> certo sai de `list_posts`; ligue com `update_pipeline_card` e
> `published_post_id`, só com o "sim").

No diagnóstico, item novo depois de "Por dimensão": **De onde vêm os acertos:**
a melhor fonte e o melhor arquétipo (com posts e taxa de acerto), e se as
variações rendem mais ou menos que os originais; sem cards medidos, diga isso
em uma linha. No passo de guardar o brief, acrescentar: "O autor.ai também
atualiza este brief sozinho toda segunda; o que você guardar agora vale até a
segunda seguinte."

### Brief: origem visível

- `ContentBrief` (`actions/content-brief.ts`) ganha `origin` e `originDetail`;
  `get_content_brief` devolve `automatic: boolean` (`origin_detail =
  'weekly_brief'`) e o texto diz "(automático, de segunda DD/MM)" ou
  "(guardado na conversa em DD/MM)".
- `get_workspace.content_briefs[]` ganha `automatic`.

## 3. Card parado

`packages/core`: `STALE_CARD_DAYS = 7`, `STALE_ITEMS_MAX = 5`.

**Card parado**: `status in ('idea','script','ready')`, `updated_at < now − 7 d`
e **não** planejado para o futuro (`planned_for is null or planned_for < now`):
card pronto agendado para daqui a duas semanas está esperando, não parado.

`get_workspace`:

- Output ganha `stale_cards: { count, threshold_days, items: [{ id, title, status, platform, days_stale }] }`,
  `items` com até 5, do mais antigo para o mais novo (`days_stale` = dias
  inteiros desde `updated_at`).
- Linha nova no texto, logo depois da linha "Pipeline: …", só com `count > 0`:
  `Cards parados há mais de 7 dias: 4 (o mais antigo: "Título" em roteiro há 19 d). Pergunte se a pessoa quer retomar, adaptar ou apagar; não mexa sem o "sim".`
- A consulta usa o índice parcial da migration.

`updated_at` muda em qualquer edição, inclusive arrastar o card no quadro:
mexer no card conta como "não parado". É intencional (sem coluna nova).

## Web (`apps/web`)

- `lib/queries/pipeline.ts`: o `published_post` passa a trazer `platform,
  score_metric, views, likes, comments, shares, outlier_score, outlier_tier,
  posted_at, url` (já é `post_with_score`); `outlier_score` vira `number`.
- `lib/pipeline.ts`: `STALE_CARD_DAYS = 7` (comentário: "mesmo valor do
  `core`") e `staleDays(card, now): number | null` com a regra acima.
- `PipelineCardBody` (quadro):
  - card publicado com post: no lugar do olho + views, o `OutlierBadge`
    (multiplicador e faixa; "medindo" com menos de 14 dias) e a métrica da rede
    (`Metric` de views no Instagram; engajamento no LinkedIn, com
    `aria-label="Engajamento"`);
  - card parado: selo `parado há N d` (`Badge` neutro com ícone de relógio) na
    linha da data, com `title="Sem edição há N dias"`.
- `CardEditor`: com post ligado, bloco **Resultado** acima do seletor de post:
  multiplicador e faixa, views (Instagram) ou engajamento com curtidas,
  comentários e compartilhamentos (LinkedIn), "publicado há N d" e, se
  `maturing`, "Ainda medindo: o número sobe até uns 14 dias". Sem
  multiplicador: "Poucos posts anteriores para comparar (precisa de 5)".
- Nenhuma escrita nova: tudo é leitura pelo PostgREST.
- `apps/web/e2e/seed.ts`: um card `script` com `updated_at` de 10 dias atrás e
  um card publicado ligado a um post com outlier, para o E2E.

## Testes

Nunca chamam o Gemini: `fakeAI({ structured })` de `packages/jobs/test/fakes.ts`
devolve um `WeeklyBriefDraft` fixo e guarda o `text` recebido para conferir.

- `@repo/jobs`
  - `brief-aggregate.test.ts` (puro): faixas de duração nas bordas (15, 16, 60,
    61 s); mediana com n par e ímpar; taxa de acerto com 2× exato; `small` com
    n < 3; nulo não forma grupo; corte de temas; fingerprint estável à ordem e
    muda com outlier ou modelo.
  - `brief-render.test.ts` (puro): formato do Instagram e do LinkedIn
    ("engajamento"), refs inválidos descartados, teto de 20 000 caracteres
    cortando a evidência.
  - `weekly-brief.test.ts` (stack local, com as próprias linhas): o cron
    enfileira só company com ≥ 8 posts elegíveis (posts de rival, com menos de
    14 dias, sem outlier ou sem análise não contam; conta `own` inativa não
    conta); o handler grava uma linha por rede elegível com `origin
    'automation'`, `origin_detail 'weekly_brief'`, `period_days 90` e
    fingerprint; segunda rodada sem mudança não grava; brief manual de 3 dias
    impede, de 8 dias não; erro do fake lança; o texto mandado ao Gemini tem os
    agregados e o perfil de negócio.
  - `boss.test.ts`: as duas filas criadas com a config (política `exclusive`,
    expiração), o `singletonKey` do `bossEnqueue` e o `schedule` do cron.
- `@repo/core`
  - `pipeline-results.test.ts`: `summarizeResults` puro; consulta com
    isolamento entre companies, janela, `unlinked`, `maturing`, `unmeasured`,
    arquétipo duplo contando nos dois grupos, variação × original.
  - `mcp/pipeline.test.ts`: `result` no `list_pipeline` e no
    `get_pipeline_card` (Instagram views, LinkedIn engajamento, medindo, sem
    multiplicador); `get_pipeline_results` com e sem `platform`, `period_days`
    fora da faixa → `invalid_args`.
  - `mcp/workspace.test.ts`: `stale_cards` (publicado não conta, planejado
    para o futuro não conta, máximo 5, mais antigo primeiro, linha no texto só
    com count > 0); `content_briefs[].automatic`.
  - `mcp/prompts.test.ts`: o texto de `analisar_meu_conteudo` cita
    `get_pipeline_results`.
- `@repo/db`: a coluna `input_fingerprint` existe e `app_user` não a atualiza.
- `@repo/mcp`: `protocol.test.ts` com uma tool a mais.
- web (vitest): `staleDays` (bordas de 7 dias, planejado no futuro);
  `PipelineCardBody` com selo e com resultado das duas redes; bloco Resultado do
  `CardEditor`. E2E: o card parado do seed mostra o selo; o publicado mostra o
  multiplicador.

## Casos de borda

- **Company sem post próprio** ou com menos de 8 medidos numa rede: o cron não
  enfileira para ela (ou pula a rede); o brief manual segue possível; o
  `get_pipeline_results` responde com zeros e a frase de "ainda não há".
- **Conta nova** (menos de 5 posts anteriores): outlier nulo; o post não entra
  no brief e o card mostra "sem multiplicador".
- **LinkedIn**: métrica é engajamento, não views, em todo texto e no web; sem
  duração para posts de texto/documento (a dimensão some); formato visual só
  onde a análise tiver.
- **Duas redes**: o brief é sempre por rede; o `get_pipeline_results` sem
  `platform` mistura as duas e avisa.
- **Post apagado**: a FK zera o `published_post_id`; o card vira `unlinked`.
- **Brief manual recente**: respeitado por 7 dias; depois o automático grava uma
  versão nova (a manual continua no histórico, nunca é sobrescrita).
- **Retry do `weekly_brief_company`**: a rede já gravada cai no "mesmo
  fingerprint"; o `exclusive` evita dois rodando para a mesma company.
- **D publicando sozinho**: quando D ligar o `published_post_id` ao publicar,
  tudo daqui passa a valer sem mudança; até lá a ligação é manual.

## Deploy e CLAUDE.md

- `supabase db push` da `20261024000100_ciclo_aprendizado.sql` (só soma; pode vir
  antes), depois redeploy da api (Fly: workers e cron novos), do mcp e do web.
- Primeira segunda depois do deploy: conferir
  `select platform, count(*) from content_brief where origin_detail = 'weekly_brief' group by 1;`
  e `fly logs -a autor-ai-api` por erro do `weekly_brief_company`.
- `CLAUDE.md`, seção nova **Ciclo de aprendizado** (na parte do MCP), com: cron
  `weekly_brief` às segundas 5h (`America/Sao_Paulo`) → `weekly_brief_company`
  por company com ≥ 8 posts próprios maduros (14 d) por rede, na janela de 90 d;
  grava `content_brief` com `origin 'automation'`/`'weekly_brief'`, pula se o
  `input_fingerprint` não mudou ou se há manual de menos de 7 dias; prompt em
  `packages/jobs/src/brief/prompts/`. Tool `get_pipeline_results`; `result` nos
  cards; `stale_cards` no `get_workspace` e selo "parado há N d" no quadro
  (7 dias, sem contar card planejado para o futuro). E, em "Pendente antes de
  produção", a migration acima.

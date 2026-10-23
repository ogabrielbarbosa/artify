# B — Configurar uma vez — design

Data: 2026-10-23 · Status: aprovado em conversa (desenho do roadmap), aguardando revisão do spec
Roadmap e contratos: [`2026-10-23-releitura-noe-roadmap-design.md`](2026-10-23-releitura-noe-roadmap-design.md).
Base: [`2026-10-21-perfil-de-negocio-design.md`](2026-10-21-perfil-de-negocio-design.md).

## Objetivo

A pessoa termina o onboarding com tudo pronto para criar no Claude/ChatGPT: o
assistente conectado ao MCP, as redes conectadas (quando D estiver no ar), o
perfil de negócio preenchido e, assim que os posts dela forem analisados, um
**guia de voz** escrito a partir do que ela já publicou. Os playbooks passam a
saber a **cota da semana** e o `descobrir_rivais` segue a regra do curso do
Noe (5 micro + 3 macro + 2 outliers).

Critérios de sucesso:

1. O onboarding tem 8 passos; os 2 novos podem ser pulados, e quem pula volta
   pelo checklist da home.
2. O passo "Seu assistente" fica verde sozinho na primeira chamada MCP da pessoa.
3. O passo "Suas redes" mostra o status das conexões oficiais de D, ou "em
   breve" se D ainda não estiver na `main`, sem quebrar.
4. Depois da primeira ingestão da conta própria, `get_business_profile` traz um
   `voice_guide` com expressões, ritmo, aberturas, fechamentos, vocabulário e
   trechos reais copiados dos posts. Se a pessoa editou o guia, o worker não
   mexe mais nele.
5. `get_workspace.week_quota` diz meta, agendados e publicados da semana (seg–dom,
   São Paulo), e o `planejar_semana` preenche só o que falta.
6. O `descobrir_rivais` sugere 10 perfis por padrão, divididos em 5/3/2, com
   pelo menos 25k seguidores, e depois da coleta confere se postam outliers com
   frequência.

Fora do escopo: o OAuth e as rotas de conexão (são de D); guia de voz separado
por "legenda" e "roteiro" (o Noe tem dois, aqui é um só, com seção por rede);
cadastrar o tipo (micro/macro/outlier) do perfil de inspiração no banco.

## Referência do curso

- `modules/01-start-here.md` e `post-content-with-claude-code.txt`: o Noe
  escreve um "brain dump" do negócio e mantém um guia de voz de legenda e outro
  de roteiro, que o Claude lê antes de escrever. Aqui o brain dump já é o perfil
  de negócio; o guia de voz é gerado a partir dos posts e a pessoa pode editar.
- `source-competitors.txt`: "5, 3, 2 em micro, macro e outlier". **Micro** é
  quem faz conteúdo exatamente no micro-nicho (o método específico); **macro** é
  quem fala do nicho amplo que contém esse micro-nicho; **outlier** é quem faz
  conteúdo como profissão (marca pessoal), em qualquer nicho, e é muito bom de
  hook. Os três precisam ter ≥25k seguidores e postar "consistent outlier
  videos" (score ≥3x em muitos vídeos). O critério de micro/macro no curso é
  **distância do nicho**, não tamanho; o tamanho entra como faixa (abaixo).

## Banco

Migration `supabase/migrations/20261024000200_configurar_uma_vez.sql` (faixa de
B). Só soma: código antigo segue funcionando depois do `db push`.

### `business_profile` (colunas novas)

| Coluna | Tipo | Regra |
|---|---|---|
| `voice_guide` | `text` | nulo = sem guia; `check (char_length(voice_guide) <= 4000)` |
| `voice_guide_source` | `text` | `check (voice_guide_source in ('auto', 'manual'))`, nulo sem guia |
| `voice_guide_updated_at` | `timestamptz` | quando o texto mudou por último (worker ou pessoa) |
| `voice_guide_post_count` | `int not null default 0` | posts próprios com texto que existiam quando o worker gerou; base do gatilho "N posts novos" |

- `grant update (voice_guide, voice_guide_source, voice_guide_updated_at) on
  public.business_profile to app_user`. O `voice_guide_post_count` não tem grant
  para `app_user`: só o worker grava (conexão privilegiada).
- As policies existentes de insert/update já valem (company do usuário).
- Drizzle: as 4 colunas em `packages/db/src/schema/domain.ts`, no bloco do
  `businessProfile`.

### `job.kind`

Recria `job_kind_check` com `'voice_guide'` somado à lista atual. **No rebase
sobre A** (que pode somar `weekly_brief_company` na mesma constraint), a lista
de B tem de incluir o kind de A: a migration de B roda depois (`2xx > 1xx`).

### Função `public.week_quota(p_company uuid)`

Uma fonte só para o MCP e o web. `language sql stable security invoker set
search_path = ''`; `grant execute ... to authenticated, app_user`. Lê só o que
a RLS do chamador deixa (company invisível → zeros e meta nula).

```sql
returns table (week_start date, week_end date, target int, planned int, published int)
-- semana: date_trunc('week', now() at time zone 'America/Sao_Paulo') (segunda 00:00 SP)
--         até + 7 dias (exclusivo); bounds convertidos de volta com at time zone 'America/Sao_Paulo'.
-- target: weekly_videos '1' → 1, '2-3' → 2, '4-6' → 4, 'daily' → 7; sem perfil ou nulo → null.
-- planned: pipeline_card da company com planned_for na semana e status <> 'published'.
-- published: pipeline_card com status = 'published' e
--            coalesce(post.posted_at (via published_post_id), planned_for) na semana.
-- week_end: domingo (week_start + 6).
```

A meta usa o **piso** da faixa ("2–3" → 2): é o compromisso mínimo, e o
`remaining` não fica negativo à toa. Card publicado sem post ligado e sem data
não conta (não há como saber a semana). Quando D somar `pipeline_card.published_at`
(merge depois de B), D põe essa coluna na frente do `coalesce` (pedido de
contrato a D via coordenador).

## Guia de voz automático (`packages/jobs`)

Arquivos novos: `src/voice/schema.ts` (zod), `src/voice/prompts/voice-guide.md`
(system prompt), `src/voice/render.ts` (markdown + corte), `src/voice/due.ts`
(gatilho) e `src/handlers/voice-guide.ts`. Fila `voice_guide` no próprio bloco
de `queues.ts`, `boss.ts` (registro do worker, política `stately`, retries
padrão) e `config.ts` (constantes abaixo).

### Constantes (`config.ts`)

```ts
export const VOICE_GUIDE_MIN_POSTS = 5        // posts com texto, por rede, para a rede entrar no guia
export const VOICE_GUIDE_POSTS_PER_PLATFORM = 30
export const VOICE_GUIDE_NEW_POSTS = 10       // posts novos desde a última geração que disparam outra
export const VOICE_GUIDE_MAX_AGE_DAYS = 30    // guia velho + ≥1 post novo → gera de novo
export const VOICE_GUIDE_DEBOUNCE_S = 900     // espera as outras análises da mesma coleta
export const VOICE_GUIDE_MAX_CHARS = 4000
```

"Post com texto" = post de conta `own`, `analysis_status = 'done'`, com legenda
de 40+ caracteres ou transcrição não vazia na análise mais recente.

### Gatilho

- No fim de `analyzePost` (depois do `incrementProgress`), se a conta do post é
  `own`: `deps.enqueue('voice_guide', { companyId })`. O `bossEnqueue` de
  `voice_guide` põe `singletonKey = companyId` e `startAfter =
  VOICE_GUIDE_DEBOUNCE_S`; com a política `stately`, a coleta de 50 posts gera
  um job na fila, não 50. Rival e referência não disparam nada.
- Nada de cron novo: o `daily_sync` traz posts novos → `analyze_post` → gatilho.
  O "refresh mensal" é a regra de idade abaixo, avaliada quando chega post novo
  (sem post novo não há o que mudar no guia).
- Manual ("Gerar de novo", web ou MCP): `enqueueVoiceGuide` cria a linha de
  `job` (`kind 'voice_guide'`, origem do `RequestContext`) e envia `{ companyId,
  jobId, force: true }` com `singletonKey = manual:${companyId}`, sem espera.

### `voiceGuideDue(sql, companyId)` (`src/voice/due.ts`)

Devolve `false` se `voice_guide_source = 'manual'`; senão conta os posts com
texto (`n`) e devolve `true` quando `n >= VOICE_GUIDE_MIN_POSTS` e
(`voice_guide is null` ou `n - voice_guide_post_count >= VOICE_GUIDE_NEW_POSTS`
ou (`voice_guide_updated_at < now() - 30 dias` e `n > voice_guide_post_count`)).

### Handler `voiceGuide(deps, { companyId, jobId?, force? })`

1. Se há job `ingest_account`/`sync_account` `queued`/`running` de conta `own` da
   company: reenvia o mesmo payload com `startAfter = VOICE_GUIDE_DEBOUNCE_S` e
   sai (o guia sai com a coleta inteira). Com `jobId`, o job fica `running` (`markJobRunning`).
2. Sem `force`, `voiceGuideDue` falso → sai. Com `force`, só respeita `manual`
   (a ação já trocou a fonte para `auto`; se a pessoa editou de novo no meio,
   termina o job como `succeeded` sem gravar).
3. Para cada rede com ≥ `VOICE_GUIDE_MIN_POSTS` posts com texto, lê os últimos
   `VOICE_GUIDE_POSTS_PER_PLATFORM` (por `posted_at desc`): id, formato, data,
   `outlier_tier` (de `post_with_score`), legenda (corte em 1 200 caracteres),
   transcrição e hook falado/texto da análise mais recente (transcrição em
   2 000). Nenhuma rede elegível: sai; com `jobId`, `failJob(..., 'not_enough_posts')`.
4. Uma chamada `deps.ai.structured({ schema: VoiceGuideOutput, system:
   VOICE_GUIDE_PROMPT, text })` com as redes elegíveis e, como contexto, tom,
   sempre/nunca fazer do perfil de negócio (o `jobs` formata as linhas, sem
   importar o `core`, como na pesquisa).
5. **Trechos reais:** cada `examples[].quote` só fica se, normalizado
   (minúsculas, espaços colapsados, sem aspas), for substring da legenda ou da
   transcrição do `post_id` citado. Expressões entram no guia só se aparecem em
   pelo menos 2 posts da rede (mesma normalização); o resto é descartado.
6. `renderVoiceGuide(output, today)` → markdown; corta até caber em 4 000:
   primeiro remove exemplos do fim, depois itens de lista do fim, nunca a seção
   de uma rede inteira.
7. Upsert condicional, numa instrução:
   `insert ... on conflict (company_id) do update set voice_guide, voice_guide_source = 'auto',
   voice_guide_updated_at = now(), voice_guide_post_count = n where
   business_profile.voice_guide_source is distinct from 'manual'`. Edição da
   pessoa entre o passo 2 e o 7 ganha. Sem linha de perfil, insere só essas
   colunas. Não mexe em `updated_at`/`updated_by` (são da pessoa).
8. Com `jobId`: `finishJob` (e `markJobRunning` no começo). Erro do Gemini lança (retry do pg-boss); esgotou,
   o `job_failed` existente fecha o job.

### Contrato com o Gemini (`src/voice/schema.ts`)

```ts
export const VoiceGuidePlatform = z.object({
  platform: z.enum(['instagram', 'linkedin']),
  rhythm: z.string().max(400).describe('Frases curtas ou longas, pausas, velocidade, listas, perguntas.'),
  openings: z.array(z.string().max(200)).max(5).describe('Como a pessoa costuma abrir (padrões, não frases soltas).'),
  closings: z.array(z.string().max(200)).max(5).describe('Como fecha e como chama para a ação.'),
  expressions: z.array(z.string().max(80)).max(12).describe('Expressões e bordões que ela repete, exatamente como escreve/fala.'),
  vocabulary_use: z.array(z.string().max(40)).max(15).describe('Palavras e termos típicos dela.'),
  vocabulary_avoid: z.array(z.string().max(40)).max(10).describe('Registro que ela não usa (ex.: formal demais, gírias que nunca aparecem).'),
  examples: z
    .array(z.object({ post_id: z.string(), quote: z.string().max(280) }))
    .max(5)
    .describe('Trechos copiados literalmente dos posts, os que mais soam como ela.'),
})
export const VoiceGuideOutput = z.object({
  summary: z.string().max(400).describe('Duas ou três frases: como essa pessoa soa.'),
  platforms: z.array(VoiceGuidePlatform).min(1).max(2),
})
```

O prompt (`voice-guide.md`) pede: descrever **como ela fala**, não o que ela
fala; copiar trechos literalmente; nada de elogio ou adjetivo vago ("autêntico",
"envolvente"); português do Brasil; LinkedIn sem transcrição é só texto escrito.

Formato renderizado (o que a pessoa vê e edita):

```md
_Gerado dos seus posts em 23/10/2026. Edite à vontade: depois de editado, o autor.ai não muda mais._

Fala direto, em frases curtas, como quem mostra a tela para um amigo.

## Instagram
**Ritmo:** …
**Como abre:**
- …
**Como fecha:**
- …
**Expressões:** "bora", "olha só isso", …
**Vocabulário:** usa …; evita …
**Exemplos reais:**
> "…" (reel de 01/10)
```

## Core (`packages/core`)

- `business-profile.ts`: `BUSINESS_LIMITS.voice_guide = 4000`; `VOICE_GUIDE_SOURCES
  = ['auto', 'manual']`; `BusinessProfilePatch` ganha `voice_guide:
  text(4000)`; `BusinessProfile` ganha `voice_guide`, `voice_guide_source`,
  `voice_guide_updated_at` (`EMPTY_BUSINESS_PROFILE` com nulos);
  `businessProfileToText` ganha a seção final `## Guia de voz` com o texto
  inteiro. `hasAnyBusinessField` ignora as 3 chaves novas (guia automático não
  conta como "a pessoa preencheu").
- `updateBusinessProfile`: com `voice_guide` no patch, grava `voice_guide_source
  = 'manual'` (texto) ou `null` (patch `null`: limpa e volta ao automático; o
  próximo gatilho gera de novo) e `voice_guide_updated_at = now()`. A fonte nunca
  vem do cliente.
- Ação nova `regenerateVoiceGuide(deps, ctx)` (`actions/business-profile.ts`):
  em `withUser`, `voice_guide_source = 'auto'` (upsert da linha se faltar) e
  `deps.jobs.enqueueVoiceGuide({ companyId, ...origem })` → `{ jobId }`.
  `JobsPort` ganha `enqueueVoiceGuide(a: { companyId } & JobOrigin): Promise<{
  jobId }>`; o `createJobsPort` de `@repo/jobs` liga.
- `getWorkspace`: `business_profile` ganha `voice_guide: z.enum(['auto',
  'manual']).nullable()`; campo novo `week_quota` (lê `select * from
  public.week_quota(cid)` na mesma transação):

```ts
week_quota: z.object({
  week_start: z.string().describe('Segunda, YYYY-MM-DD (São Paulo).'),
  week_end: z.string().describe('Domingo, YYYY-MM-DD.'),
  target: z.number().int().nullable().describe('Meta da semana (piso de weekly_videos); nulo se não informado.'),
  planned: z.number().int().describe('Cards com planned_for nesta semana, ainda não publicados.'),
  published: z.number().int().describe('Cards publicados nesta semana.'),
  remaining: z.number().int().nullable().describe('max(target − planned − published, 0); nulo sem meta.'),
})
```

  `summarizeWorkspace` ganha duas linhas: `Semana 20/10–26/10: meta 2, 1
  publicado, 1 agendado, falta 0.` (ou `meta não informada (weekly_videos)`) e
  `Guia de voz: automático` / `editado pela pessoa` / `ainda não gerado (precisa
  de 5 posts próprios analisados)`.
- `list_accounts`: cada conta ganha `outliers_3x` (posts com `outlier_score >=
  3` entre os 30 mais recentes com score) e `scored_posts` (quantos dos 30 têm
  score), via `post_with_score` no mesmo `select`. O texto da linha soma
  `· 4 de 25 posts ≥3x`. `followers` já existe.
- `prompts.ts` (`descobrir_rivais`): `quantidade` padrão 10 (1 a 20) e
  `splitRivals(q)` exportada: piso de 50/30/20%, sobra distribuída em micro →
  macro → outlier (10 → 5/3/2; 5 → 3/1/1; 3 → 2/1/0; 1 → 1/0/0). Vars novas
  `micro`, `macro`, `outlier`, `min_seguidores` (Instagram 25 mil, LinkedIn 10
  mil, ambas "25 mil no Instagram, 10 mil no LinkedIn").

## Transportes

- **api:** `PATCH /v1/business-profile` aceita `voice_guide` (mesmo schema).
  Novo `POST /v1/business-profile/voice-guide` → `regenerateVoiceGuide` → `202
  { job_id }`.
- **MCP:** `get_business_profile` devolve os 3 campos novos (descrição: "Use o
  `voice_guide` para escrever como a pessoa fala"). `update_business_profile`
  aceita `voice_guide` (descrição: "só com o 'sim' dela; grava como editado pela
  pessoa, e o autor.ai não muda mais"). Tool nova `regenerate_voice_guide`
  (sem argumentos, `idempotentHint`; "Use quando a pessoa pede para refazer o guia de voz a
  partir dos posts dela. Substitui o que ela escreveu: confirme antes.") → `{
  job_id }`, acompanhar com `get_job`. Erros: `[not_enough_posts]` chega pelo
  `get_job` (job `failed`). Na lista `TOOLS`, no bloco de B.

## Playbooks (`packages/core/src/mcp/prompts/`)

- `escrever_roteiro_reel.md`, passo 5 vira: "Pegue a voz: use o `voice_guide`
  do `get_business_profile` (ritmo, como abre e fecha, expressões, vocabulário) e
  copie o jeito dos exemplos reais, não as frases. Sem guia, chame
  `top_outliers` com `kind` `own` (`min_tier` `hit`) e `get_post` nos 2 ou 3
  melhores e anote como a pessoa fala nas transcrições; sem posts próprios, use o
  tom do perfil de negócio."
- `escrever_carrossel.md`, passo 0 ganha ao fim: "Escreva os slides e a legenda
  com o `voice_guide` (seção Instagram): abra e feche como ela, com as
  expressões dela."
- `escrever_post_linkedin.md`, passo 0 ganha: "Use a seção LinkedIn do
  `voice_guide` (sem ela, a do Instagram serve só para o vocabulário: o ritmo do
  texto escrito é outro)."
- `planejar_semana.md`, passo 0 vira: "Leia o perfil e a cota: o
  `get_workspace` traz `week_quota` (meta, agendados, publicados e o que falta
  nesta semana). Preencha só as vagas que faltam (`remaining`); se os {{dias}}
  dias entram na semana seguinte, ela tem a meta cheia (`target`). Sem meta
  (`target` nulo), pergunte quantos conteúdos por semana a pessoa consegue fazer
  e ofereça gravar em `weekly_videos` com `update_business_profile`. Os pilares
  (`pillars`) dão a mistura." O passo 5 troca "Respeite a cota" por "Respeite a
  cota (`remaining` desta semana e `target` das próximas)".
- `descobrir_rivais.md`, passos 2 a 5 reescritos:
  2. "Classifique os perfis já cadastrados (bio, `category`) em micro, macro ou
     outlier e diga quantos de cada já existem. Sugira {{micro}} **micro**
     (fazem conteúdo exatamente no micro-nicho da pessoa: o mesmo método ou
     assunto), {{macro}} **macro** (falam do nicho amplo que contém o dela) e
     {{outlier}} **outliers** (fazem conteúdo como profissão, em qualquer nicho,
     com hooks e formatos excepcionais), descontando os que já existem de cada
     tipo. Regras para todos: pelo menos {{min_seguidores}} seguidores e muitos
     posts bem acima da média deles (3x ou mais); micro e macro de preferência
     abaixo de 1 milhão (perfil gigante cresce por outros motivos), outlier sem
     teto. Comece pelos perfis que a pessoa já segue e admira: pergunte quais
     são. Para cada sugestão: tipo, {{identificador}}, seguidores estimados, por
     que vale acompanhar e quão seguro você está de que existe."
  3. (igual) aprovação.
  4. (igual) `add_account` um por vez.
  5. "Acompanhe as coletas com `get_job`. No fim, `list_accounts` com `kind`
     `rival`: confira `followers` (abaixo de {{min_seguidores}}, avise) e
     `outliers_3x` de `scored_posts` (menos de 3 posts ≥3x entre os recentes: o
     perfil não posta outliers com frequência; sugira trocar, e só chame
     `remove_account` com o 'sim' dela). `not_found`: confira o endereço."

## Web (`apps/web`)

### Onboarding: 8 passos

`ONBOARDING_STEPS = ['Conta', 'Inspiração', 'Negócio', 'Público', 'Voz',
'Momento', 'Redes', 'Assistente']` (rótulos curtos para caber no `Stepper` do
`xl`). Os 6 atuais não mudam de número (`StepBusiness` segue 3–6; o passo 6
perde o "Concluir" e ganha "Continuar"). Os novos ficam no fim: o perfil de
negócio é o que mais rende e não depende de nada externo; conectar redes e o
assistente levam a pessoa para fora do app (OAuth) e voltam por URL.
`LAST_STEP = 8`; `stepFrom` aceita 1..8. Os passos 7 e 8 têm "Pular esta etapa"
e "Continuar" sempre habilitado (o status é informativo); o 8 tem "Concluir" →
`/`.

**Passo 7 — Suas redes** (`components/onboarding/StepConnections.tsx`):
"Conecte o Instagram e o LinkedIn oficiais para o autor.ai publicar no horário e
medir alcance, saves e tempo assistido."

- Lê `platform_connection_public` pelo PostgREST (`select('*')
  .eq('company_id', companyId)`). Usa só `platform` e `status`.
- **Detecção de D:** erro `PGRST205` / `42P01` (relação inexistente) ou 404 →
  estado **em breve**: "Em breve: conexão oficial com Instagram e LinkedIn. Por
  enquanto seguimos pelo perfil que você informou no passo 1." Sem botões,
  "Continuar" leva ao 8. Qualquer outro erro → `Alert` "Não deu para carregar o
  status" com "Tentar de novo".
- Com a view: uma linha por rede (Instagram, LinkedIn) com o status (`active` →
  "Conectado"; outro valor → "Reconectar"; sem linha → "Não conectado") e o
  botão "Conectar", link para `/conectar/redes?voltar=%2Fonboarding%3Fpasso%3D7`
  (página de D). Ao voltar, a consulta refaz (`refetchOnWindowFocus`).
- Pedidos de contrato a D (via coordenador): a view expõe `company_id`,
  `platform` e `status` com `active` para conexão válida; `/conectar/redes`
  aceita `voltar` (caminho relativo, validado) e devolve a pessoa a ele depois do
  callback. Se D não aceitar `voltar`, o checklist da home traz a pessoa de volta.

**Passo 8 — Seu assistente** (`components/onboarding/StepAssistant.tsx`):
"Conecte o autor.ai ao seu Claude ou ChatGPT. É lá que você vai criar ideias e
roteiros." Reusa `McpUrl` e `ClientTabs` de `components/connect` (sem
`PromptList` e sem `ConnectedApps`). Status embaixo, por
`useAssistantStatus(userId)` (novo, em `lib/queries/oauth.ts`): `listGrants` +
`mcp_audit_log` `.eq('profile_id', userId).limit(1)` com `refetchInterval` de 5 s
enquanto não houver chamada.

| Estado | Condição | Texto |
|---|---|---|
| Aguardando | sem concessão | "Esperando a conexão. Siga o passo a passo acima." (spinner) |
| Autorizado | concessão, sem linha na auditoria | "Autorizado. Agora peça ao assistente: 'chame get_workspace do autor.ai'." |
| Conectado | linha na auditoria | "Conectado: primeira chamada recebida às 14:32." (check verde; para o polling) |

### Checklist da home (`components/home/SetupChecklist.tsx`)

Substitui o `BusinessProfileBanner`. Três itens, cada um com o link para o passo:
perfil de negócio (`isBusinessProfileFilled`; → Configurações → Meu negócio),
assistente (auditoria com linha; → `/onboarding?passo=8`), redes (alguma
conexão `active`; → `/onboarding?passo=7`; o item some no estado "em breve").
Aparece enquanto falta algum; "Fechar" lembra no `localStorage`
(`autor:setup-checklist:<companyId>`, em `try/catch`). Escondido para o
superadmin dentro de outra company (`actingAsAdmin`). Como o link leva `passo`,
o onboarding não redireciona para a home (regra atual).

### Configurações → Meu negócio: bloco "Guia de voz"

Abaixo de "Sua voz", em `BusinessSections.tsx` (`VoiceGuideSection`): textarea
(contador `n/4000`), selo e ações.

| Estado | Selo / texto | Ações |
|---|---|---|
| Sem guia, sem posts | "Assim que 5 posts seus forem analisados, montamos o guia a partir deles. Você também pode escrever o seu." | Salvar |
| Gerando | job `voice_guide` ativo (`useActiveJobs`): "Gerando a partir dos seus posts…" | textarea só leitura |
| Automático | "Gerado dos seus posts em 23/10" | Salvar, Gerar de novo |
| Editado | "Editado por você: o autor.ai não muda mais" | Salvar, Gerar de novo (confirma: "Isso substitui o que você escreveu.") |
| Falhou | job `failed` com `not_enough_posts`: "Ainda não há posts seus com texto suficiente." | Salvar |

Salvar = `PATCH` com `voice_guide` (vazio → `null`, volta ao automático; o texto
de ajuda diz isso). Gerar de novo = `POST /v1/business-profile/voice-guide`.
Passo 5 do onboarding ganha uma linha de ajuda: "Depois da primeira coleta,
montamos um guia de voz a partir dos seus posts. Ele fica em Configurações."

### Cota no quadro

O cabeçalho de `/pipeline` mostra "Semana: 1 publicado · 1 agendado · meta 2"
(`supabase.rpc('week_quota', { p_company: companyId })`); sem meta, "Defina
quantos conteúdos por semana em Meu negócio" com link.

## Casos de borda

- **Sem posts próprios** (só cadastrou o @, coleta falhou, perfil privado):
  `voiceGuideDue` falso, o guia não aparece, o MCP diz "ainda não gerado" e os
  playbooks caem no tom do perfil de negócio.
- **Só LinkedIn:** o guia tem só a seção LinkedIn, feita das legendas; post de
  vídeo do LinkedIn entra com a transcrição. `week_quota` conta os cards do
  LinkedIn (a meta vale para conteúdos, não só vídeos).
- **Duas redes, uma com menos de 5 posts com texto:** só a outra entra; a
  seção nova aparece quando ela passar de 5 e somar 10 posts novos no total.
- **Pessoa editou o guia:** `voice_guide_source = 'manual'`; o gatilho
  continua enfileirando, mas `voiceGuideDue` sai antes do Gemini (custo zero) e
  o update condicional protege a corrida. Só "Gerar de novo" ou apagar o texto
  devolvem ao automático.
- **Pessoa edita enquanto o worker gera:** o update condicional não grava; o
  texto dela fica.
- **Gemini cita um trecho que não existe:** cai na checagem de substring; se
  todos caírem, a seção fica sem "Exemplos reais".
- **Guia passou de 4 000 caracteres:** cortado pelo `render`; edição manual
  acima disso → `invalid_body` (o web limita o textarea).
- **Coleta própria ainda rodando:** o handler se reagenda; o guia sai com a
  coleta inteira.
- **Superadmin:** lê e edita o guia da company em que entrou (RLS atual). O
  passo 8 e o checklist usam o `profile_id` dele; por isso o checklist some com
  `actingAsAdmin`.
- **Virada de semana:** card às 23:30 de domingo (SP) conta na semana; às 00:10
  de segunda, na próxima. `planned_for` nulo não entra em `planned`.
- **D fora do ar:** passo 7 em "em breve", item de redes some do checklist,
  nada quebra.
- **`descobrir_rivais` com perfil novo (menos de 6 posts):** `scored_posts` 0; o
  playbook diz que ainda não dá para medir e não sugere remover.

## Testes (fakes; Gemini nunca chamado)

- `@repo/db` (`test/voice-guide.test.ts`, `test/week-quota.test.ts`): `app_user`
  edita `voice_guide` da própria company e não da outra; `authenticated` não
  escreve; `app_user` não grava `voice_guide_post_count`; check de 4 000;
  `week_quota` com os limites de domingo/segunda em SP, piso de cada
  `weekly_videos`, publicado por `posted_at` e por `planned_for`, outra company
  → zeros.
- `@repo/core`: patch com `voice_guide` grava `manual`; `null` limpa a fonte;
  4 001 caracteres → `invalid_body`; `regenerateVoiceGuide` troca para `auto` e
  chama o `JobsPort` fake; `getWorkspace.week_quota` e as linhas do resumo;
  `businessProfileToText` com o guia; `splitRivals` (1, 3, 5, 10, 20);
  `list_accounts` com `outliers_3x`/`scored_posts`; teste de prompts com as vars
  novas.
- `@repo/jobs` (fixture `test/fixtures/voice-guide.json` com a saída do Gemini,
  incluindo uma citação inventada): grava com fonte nula e `auto`; não grava com
  `manual`, inclusive trocada no meio (fake do AI que muda a fonte antes de
  responder); menos de 5 posts → nada (manual → job `failed`
  `not_enough_posts`); só LinkedIn; citação inventada descartada; expressão de
  um post só descartada; corte em 4 000; `analyzePost` de conta `own` enfileira
  com `singletonKey`/`startAfter`, de `rival` não; reagenda com coleta própria
  ativa; `voiceGuideDue` nos limites (5 posts, +10, 30 dias).
- `@repo/mcp`: contagem de tools +1 (`protocol.test.ts`); `get_business_profile`
  com o guia; `regenerate_voice_guide` isolado entre companies.
- web (vitest): `StepConnections` nos estados em breve / erro / conectado /
  reconectar; `StepAssistant` nos três estados; `SetupChecklist` (itens,
  fechar, `actingAsAdmin`); `VoiceGuideSection` nos cinco estados. E2E:
  onboarding de 8 passos pulando 7 e 8, checklist na home, voltar pelo checklist
  para o passo 8.

## Rollout

1. Rebase sobre A (ordem C1 → A → B → D): somar o kind de A ao `job_kind_check`
   da migration de B; regerar `database.types.ts`.
2. `supabase db push` da `20261024000200_configurar_uma_vez.sql` antes do merge
   em `main` (a Vercel publica a `main`): só soma, o código antigo ignora as
   colunas e a função.
3. Redeploy de api (Fly), mcp e web. Na subida do worker, as companies com posts
   próprios já analisados ganham o guia no próximo post analisado (o
   `daily_sync` das 4h). Para não esperar: `POST
   /v1/business-profile/voice-guide` por company, ou o botão.
4. Conferir na nuvem: `select count(*) from business_profile where voice_guide
   is not null` sobe no dia seguinte ao deploy.
5. Avisar D (via coordenador): `voltar` em `/conectar/redes`, colunas mínimas da
   view e `published_at` no `week_quota`.

## Seção do `CLAUDE.md`

```md
- **Configurar uma vez** (spec `2026-10-23-b-configurar-uma-vez-design.md`):
  onboarding de 8 passos (os 6 do perfil + "Redes", status de
  `platform_connection_public` de D ou "em breve" sem a view, e "Assistente",
  verde na primeira linha do `mcp_audit_log` da pessoa); checklist na home para
  quem pulou. **Guia de voz:** `business_profile.voice_guide` (≤4 000) com
  `voice_guide_source` `auto`/`manual`; o job `voice_guide` (Gemini, prompt em
  `packages/jobs/src/voice/prompts/`) roda depois da análise de posts `own`
  (debounce de 15 min, singleton por company) e grava só se a pessoa nunca
  editou; trechos citados são conferidos contra os posts. Tools:
  `get_business_profile` traz o guia, `update_business_profile` aceita
  `voice_guide` (vira `manual`), `regenerate_voice_guide` (job). **Cota:**
  `public.week_quota(company)` (seg–dom SP, meta = piso de `weekly_videos`)
  alimenta `get_workspace.week_quota` e o quadro. `descobrir_rivais` segue o
  5/3/2 (micro/macro/outlier, ≥25k no Instagram e ≥10k no LinkedIn) e
  `list_accounts` traz `outliers_3x`/`scored_posts`.
```

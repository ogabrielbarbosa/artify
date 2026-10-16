# Multiplataforma e LinkedIn

**Data:** 2026-10-16
**Status:** em revisão
**Base:** [`2026-10-12-autor-ai-mvp-design.md`](2026-10-12-autor-ai-mvp-design.md) (§5 schema, §6 coleta),
[`2026-10-14-mcp-design.md`](2026-10-14-mcp-design.md),
[`2026-10-16-perfil-da-conta-design.md`](2026-10-16-perfil-da-conta-design.md)
**Pré-requisito:** o branch `perfil-da-conta` concluído e mergeado (o
`sync_profile`, o avatar no Storage e o snapshot completo do perfil são a base
do perfil do LinkedIn).

## 1. Problema

O autor.ai só entende Instagram. A coluna `platform` existe em `account` e
`post`, mas o enum só tem `instagram`, e todas as camadas acima do schema
assumem isso:

- **Uma conta própria por company**, sem olhar a rede
  (`account_one_own_per_company`). Não dá para ter o próprio Instagram e o
  próprio LinkedIn.
- **Coleta fixa no Instagram:** `deps.instagram`, `store/posts.ts` grava
  `platform: 'instagram'`, `normalize.ts` só reconhece links do Instagram.
- **Formatos do Instagram:** `post_format` e `card_format` só têm
  reel/carrossel/imagem; o `content` do card é de Reel ou carrossel.
- **Outlier por views:** o LinkedIn não expõe visualizações publicamente, então
  o `post_with_score` daria nulo.
- **Telas, tools e prompts** falam de "@ do Instagram" e não recebem rede.

O Gabriel quer produzir para Instagram **e** LinkedIn agora, e para YouTube e X
depois, usando o mesmo fluxo: a própria conta e os rivais coletados e
analisados, e o assistente (via MCP) gerando conteúdo para a rede pedida.

## 2. Objetivo

1. **LinkedIn no mesmo nível do Instagram:** a própria conta (foto, headline,
   sobre, experiências, formação, skills, seguidores, posts) e os rivais, com
   a análise de cada post pelo caminho da mídia (vídeo, slides ou texto).
2. **Base multiplataforma:** rede nova = um adaptador em
   `packages/integrations` + um valor de enum. Tabelas, consultas, telas e
   tools continuam únicas, com filtro por rede.
3. **Pessoa com várias redes:** você e cada rival são um `creator` que agrupa
   uma conta por rede.
4. **Um seletor global** no web (Todas · Instagram · LinkedIn) filtra
   dashboard, biblioteca e pipeline.
5. **Uma pipeline**, com card = uma rede + um formato, e **cards irmãos** para
   a mesma ideia em redes diferentes.
6. **MCP sabe a rede:** "quero produzir conteúdo do meu LinkedIn" leva o
   modelo aos dados, ao perfil e às regras de formato do LinkedIn.

### Fora desta etapa

- YouTube e X (cada um terá spec própria; esta só garante que caibam).
- Páginas de empresa no LinkedIn (só perfis de pessoa, `/in/...`).
- Comentários e lista de quem reagiu.
- Publicar no LinkedIn ou usar a API oficial.
- Reposts como conteúdo próprio (são ignorados na coleta).

## 3. Decisões

| Decisão | Escolha |
|---|---|
| Arquitetura | Adaptador por rede (`PlatformSource`) + tabelas comuns com `platform_data jsonb` |
| Formatos do LinkedIn | texto, imagem, documento (carrossel PDF) e vídeo |
| Navegação no web | Seletor global no topo, em `?rede=`, com opção "Todas" |
| Rivais | Pessoa (`creator`) com uma conta por rede |
| Pipeline | Uma só; card = 1 rede + 1 formato; irmãos por `sibling_group_id` |
| Caminho da análise | Pela mídia (vídeo / slides / texto), não pela rede |
| Outlier no LinkedIn | Engajamento ponderado ÷ mediana dos 20 posts anteriores |
| Fonte do LinkedIn | Apify `harvestapi/linkedin-profile-scraper` e `harvestapi/linkedin-profile-posts` (sem cookie) |

## 4. Modelo de dados

Tudo em migrations novas em `supabase/migrations/`, espelhado no Drizzle.

### 4.1 `creator` (a pessoa)

```
creator
  id uuid pk
  company_id uuid not null → company
  kind creator_kind not null      -- enum: own | rival
  display_name text not null
  notes text
  origin, origin_detail, created_by, created_at, updated_at
```

- RLS como as demais tabelas de domínio (`current_company_ids()`); select
  `to authenticated, app_user`, escrita `to app_user`, `grant update
  (display_name, notes) to app_user`.
- **Um `creator` próprio por company:** unique parcial `(company_id) where
  kind = 'own'`.

### 4.2 `account`

- `creator_id uuid → creator on delete cascade`. **Nulo só** quando
  `kind = 'reference'` (check).
- `account.kind` continua (consultas, views e RLS dependem dele). Trigger
  `account_kind_matches_creator` recusa insert/update em que `account.kind`
  difere de `creator.kind`.
- Sai `account_one_own_per_company`. Entram:
  - unique parcial `(company_id, platform) where kind = 'own'`;
  - unique `(creator_id, platform)`.
- Enum `platform` ganha `linkedin`.
- `handle` do LinkedIn = identificador público da URL (`/in/gabrielbarbosa` →
  `gabrielbarbosa`), minúsculo, sem `@` (a check atual continua valendo).
- `platform_data jsonb not null default '{}'`: cópia atual do que é só da rede.
- **Migração de dados:** cada `account` own/rival existente ganha um `creator`
  com `display_name = coalesce(display_name, handle)` e o mesmo `kind`,
  `origin` e `created_by`.

### 4.3 Perfil

Reaproveita as colunas do `perfil-da-conta` em `account` e `account_snapshot`
(`bio`, `external_url`, `is_verified`, `category`, `avatar_path`…). No
LinkedIn:

| Campo | Origem no actor |
|---|---|
| `display_name` | `firstName` + `lastName` |
| `bio` | `about` |
| `category` | `headline` |
| `is_verified` | `verified` |
| `external_url` | primeiro de `companyWebsites` / `services`, se houver |
| `followers` | `followerCount` |
| `following` | nulo |
| `post_count` | nulo |
| avatar | `profilePicture` / `photo` (baixado para o Storage, como no Instagram) |

`account_snapshot` ganha `platform_data jsonb not null default '{}'`. No
LinkedIn guarda `experience[]` (cargo, empresa, período, descrição),
`education[]`, `topSkills`, `skills[]` (só nome), `featured`,
`connectionsCount`, `location`, `creator` e `influencer`. Cada coleta grava um
snapshot novo; `account.platform_data` é a cópia do último.

### 4.4 `post`

- Enum `post_format` ganha `text`, `document` e `video`. Instagram usa
  `reel | carousel | image`; LinkedIn usa `text | image | document | video`.
- `platform_data jsonb not null default '{}'`: no LinkedIn, `reactions`
  (contagem por tipo), `article` (link, título), `document_title`,
  `page_count`.
- No LinkedIn: `external_id` = id da atividade (`urn:li:activity:<id>` →
  `<id>`), `likes` = total de reações, `comments`, `shares`, `views` nulo,
  `duration_seconds` só no vídeo, `is_pinned` false.
- Função `public.post_media_kind(platform, format) returns text`
  (`video | slides | text`): `reel`, `video` → `video`; `carousel`, `image`,
  `document` → `slides`; `text` → `text`. É o roteador da análise e da tela.

### 4.5 `post_with_score`

A métrica do score passa a depender da rede:

- `instagram`: `views` (como hoje).
- `linkedin`: `likes + 2 * comments + 3 * shares`.

Score = métrica ÷ mediana da mesma métrica nos 20 posts anteriores da mesma
conta (regra atual). A view expõe `score_metric` (`views` | `engagement`) para
o web e o MCP explicarem o número.

### 4.6 `post_analysis`

Sem colunas novas. No caminho **texto**: `text_hook` = as primeiras linhas
antes do "ver mais" (até ~210 caracteres ou 3 quebras de linha, o que vier
primeiro), `spoken_hook`/`visual_*`/`audio_*` nulos, demais campos
(`hook_framework`, `hook_structure`, `topic`, `topic_summary`,
`content_structure`, `cta`, `embedding`) iguais.

### 4.7 `pipeline_card`

- `platform platform not null`; cards existentes → `instagram`.
- `card_format` passa a `reel | carousel | text | image | document | video`.
  Check de combinação: Instagram aceita `reel`, `carousel`; LinkedIn aceita
  `text`, `image`, `document`, `video`.
- `sibling_group_id uuid null`, com índice. Irmãos compartilham o valor.
- `content` por formato (`parseContent` em `actions/pipeline-content.ts`):

| Formato | `content` |
|---|---|
| `reel`, `video` | `spoken_hook`, `on_screen_hook`, `beats[]`, `cta`, `recording_notes` |
| `carousel`, `document` | `slides[{title, body}]`, `cta` (`document` aceita também `caption`) |
| `text` | `hook`, `body`, `cta`, `hashtags[]` |
| `image` | `hook`, `body`, `cta`, `hashtags[]`, `image_brief` |

- `grant update (platform, sibling_group_id) to app_user`.

### 4.8 Funções do frontend

`dashboard_summary`, `followers_series`, `posting_heatmap`, `rivals_summary`
e `search_posts` ganham `p_platform platform default null` (nulo = todas).
`followers_series` devolve uma série por `(account_id, platform)`.
`admin_companies` passa a somar seguidores das contas próprias de todas as
redes.

`job` não muda de tipos; a rede sai da conta.

## 5. Coleta e análise

### 5.1 `PlatformSource` (`packages/integrations`)

```ts
interface PlatformSource {
  platform: Platform
  parseHandle(input: string): string | null      // @, URL de perfil ou handle
  parsePostUrl(url: string): { externalId: string; url: string } | null
  fetchProfile(handle: string): Promise<Profile | null>
  fetchPosts(handle: string, opts: { limit: number; since?: Date }): Promise<Post[]>
  fetchPost(url: string): Promise<Post | null>
}
```

- `Profile` e `Post` são neutros (substituem `IgProfile`/`IgPost` na API
  pública); `Post.media = { videoUrl?, slideUrls?, text }` continua
  transitório (só no payload do job).
- `createInstagramSource` passa a implementar a interface (comportamento
  igual).
- `createLinkedInSource`:
  - perfil: `harvestapi/linkedin-profile-scraper`, modo sem e-mail;
  - posts: `harvestapi/linkedin-profile-posts` com `includeReposts: false`,
    `includeQuotePosts: false`, `postedLimit` para o `since`;
  - formato: `document` se houver `document`; `video` se houver vídeo;
    `image` se `postImages` não vazio; senão `text`;
  - documento: lê `document.manifestUrl` e devolve a URL de cada página em
    `slideUrls` (até 20 páginas), para os jobs só verem slides;
  - `fetchPost(url)`: roda o actor de posts com a URL do post.
- `createPlatforms(env)` devolve o registro `Record<Platform, PlatformSource>`.

### 5.2 Jobs (`packages/jobs`)

- `deps.instagram` → `deps.platforms`; o handler pega
  `deps.platforms[account.platform]`.
- `store/posts.ts` grava `platform` e `platform_data` vindos do `Post`;
  `insertAccountSnapshot` grava `platform_data`.
- `analyzePost` decide por `post_media_kind`:
  - `video` → fluxo atual do reel;
  - `slides` → fluxo atual de slides (o texto do post vai junto como legenda);
  - `text` → novo `prompts/text.md`, com o texto e as imagens quando houver.
- Os prompts de análise recebem a rede (`{{platform}}`), com uma linha de
  contexto por rede ("no LinkedIn o gancho é o que aparece antes do 'ver
  mais'").
- `analyze-url` e `reanalyze-post` usam o registro e a rede do post.
- `daily_sync` e `daily_profiles` varrem todas as redes.
- Vídeo do LinkedIn: o adaptador só preenche `videoUrl` se o actor trouxer uma
  URL baixável. Sem ela, o post cai no caminho de **texto** e
  `platform_data.video_unavailable = true`. As fixtures reais (§8) confirmam
  qual dos dois acontece.

### 5.3 Normalização (`packages/core/normalize.ts`)

- `detectPlatform(input)`: domínio `linkedin.com` → `linkedin`;
  `instagram.com` ou `@handle`/handle solto → `instagram`.
- `normalizeHandle` e `normalizePostUrl` delegam para o `parseHandle` /
  `parsePostUrl` da rede detectada (o `core` usa só as funções puras, sem
  chamar Apify).

## 6. App web

### 6.1 Seletor global

- No topo do layout `(app)`: **Todas · Instagram · LinkedIn**. Só mostra as
  redes com ao menos uma conta (própria ou rival); com uma rede só, o seletor
  some.
- Fica em `?rede=` (ausente = Todas) e é repassado nos links internos.
  Dashboard, Biblioteca e Pipeline leem dele.
- Em "Todas", cada post, card e conta leva o ícone da rede.

### 6.2 Dashboard

- **Todas:** um card de audiência por rede + o total somado; gráfico de
  seguidores com uma linha por rede.
- **Uma rede:** as métricas dela. No LinkedIn o destaque é engajamento (não há
  views).
- Sem conta própria na rede escolhida: convite para conectar, como hoje.

### 6.3 Conexões

- **Minha marca:** um bloco por rede com o preview do perfil. O do LinkedIn
  mostra foto, nome, headline, seguidores, "sobre" e as experiências
  (recolhidas, as 3 mais recentes abertas). Botão "Conectar LinkedIn" quando
  falta.
- **Rivais:** um cartão por pessoa com as redes ligadas e os números de cada
  uma. Criar rival aceita nome + uma ou mais URLs/@. Dá para ligar outra rede
  depois ("+ LinkedIn") e desligar uma conta.
- Remover uma pessoa remove as contas dela (com os posts, como hoje).

### 6.4 Biblioteca

- Os filtros de formato mostram os formatos da rede selecionada (em Todas, os
  de todas).
- Detalhe de post do LinkedIn: o texto é a peça principal; a mídia, quando
  existe, vem abaixo; "Abrir no LinkedIn"; a análise mostra os blocos do
  caminho (`AnalysisSections` decide por `post_media_kind`).
- "Analisar link" aceita URL de post do LinkedIn.
- O score mostra a métrica usada (views ou engajamento).

### 6.5 Pipeline

- Novo card pede rede (pré-preenchida pelo seletor) e formato (os da rede).
- Editor por formato. No `text`, contador de caracteres e uma linha marcando
  onde cai o "ver mais".
- **"Adaptar para outra rede"**: escolhe rede e formato, cria um card irmão em
  `idea` com o título e as notas do original. Os irmãos aparecem como chips no
  card ("também no Instagram").
- Kanban único; o seletor global filtra.

### 6.6 Onboarding

O passo 1 vira "Conecte suas redes": Instagram e/ou LinkedIn (ao menos uma).
O passo 2 (rivais) aceita URL de qualquer rede.

## 7. MCP

### 7.1 Contexto

`get_workspace` passa a trazer:

- `platforms`: as redes com conta própria;
- `me`: o `creator` próprio e, por rede, o resumo do perfil (no LinkedIn:
  headline, sobre e as experiências);
- `rivals`: agrupados por pessoa, com as redes de cada uma.

### 7.2 Tools

- `platform` opcional (filtro): `list_accounts`, `list_posts`,
  `search_posts`, `top_outliers`, `posting_time_performance`,
  `get_account_overview`, `list_pipeline`.
- `platform` obrigatório: `create_pipeline_card`, `create_pipeline_cards`
  (com `format` validado para a rede).
- `add_account`: aceita URL do LinkedIn; `creator_id` opcional para ligar a
  uma pessoa existente (sem ele, cria a pessoa).
- `get_post` e `analyze_post_url` aceitam URL do LinkedIn.
- Novas:
  - `list_creators` — pessoas (você e rivais) com as contas por rede;
  - `link_account_to_creator` — move uma conta para outra pessoa;
  - `adapt_pipeline_card` — cria o irmão em outra rede (mesma regra do web).
- Saídas de post e conta trazem `platform`; posts trazem `score_metric`.
- `mcp/refs.ts` resolve handle pela rede (`platform` + `handle`); textos de
  erro deixam de citar só Instagram.

### 7.3 Prompts

- Ganham o argumento `plataforma`: `gerar_ideias`, `analisar_meu_conteudo`,
  `analisar_rivais`, `descobrir_rivais`.
- Novo `escrever_post_linkedin` (texto ou documento): gancho de 2 linhas antes
  do "ver mais", parágrafos curtos, CTA, usando o perfil (experiências) como
  fonte de autoridade.
- Cada prompt traz as regras de formato da rede escolhida.

Fluxo esperado de "quero produzir conteúdo do meu LinkedIn": `get_workspace` →
`top_outliers(platform: linkedin)` (seus e dos rivais) → leitura do perfil →
`create_pipeline_cards(platform: linkedin, …)`.

### 7.4 Web e core

Todas as ações novas (criar/editar/remover `creator`, ligar conta, adaptar
card) vivem em `packages/core/src/actions` e são expostas pelo `apps/api`
(`/v1`) e pelo `apps/mcp`, como as demais.

## 8. Erros e testes

### Erros

- Perfil do LinkedIn inexistente ou fechado → conta `not_found`.
- Post sem mídia baixável → caminho texto.
- Documento ou vídeo acima de `DOWNLOAD_MAX_BYTES` → post `failed`.
- Segunda conta própria na mesma rede → `[own_exists] já existe uma conta
  própria no LinkedIn; remova-a antes`.
- Rede/formato inválidos no card → `[invalid_format] no LinkedIn os formatos
  são text, image, document, video`.
- URL de rede não suportada → `[unsupported_platform]`.

### Testes

- **Fixtures:** sintéticas do LinkedIn (perfil, post de texto, imagem,
  documento, vídeo) com os nomes de campo reais dos actors.
  `scripts/record-fixtures.ts` ganha `LI_HANDLE=...` para gravar reais (confirma
  o vídeo).
- **db:** RLS e tenancy do `creator`; uma conta própria por rede; uma conta
  por pessoa por rede; trigger de `kind`; migração de dados cria um creator por
  conta; `post_with_score` por rede.
- **integrations:** normalização do LinkedIn (formato, ids, métricas,
  documento → slides).
- **jobs:** roteamento por `post_media_kind`; coleta do LinkedIn com fakes;
  `daily_*` em todas as redes.
- **core:** `detectPlatform`; criar pessoa com várias URLs; adaptar card;
  validação rede/formato.
- **mcp:** tools com `platform`; `get_workspace` com duas redes.
- **web:** vitest dos componentes por formato; e2e do seletor global
  (Todas → LinkedIn filtra dashboard, biblioteca e pipeline).

Nenhum teste chama Apify ou Gemini.

## 9. Ordem de construção

Cada fatia termina testada e com o Instagram funcionando igual.

1. **Base multiplataforma:** migrations (`creator`, constraints, enums,
   `platform_data`, `pipeline_card.platform`, `post_media_kind`, score por
   rede, `p_platform`), `PlatformSource` + registro, Instagram migrado para a
   interface, jobs usando o registro.
2. **LinkedIn na coleta e análise:** adaptador, fixtures, `prompts/text.md`,
   normalização no core.
3. **Web:** seletor global, Conexões por pessoa, dashboard por rede,
   biblioteca e pipeline com formatos do LinkedIn, onboarding.
4. **MCP:** tools, `get_workspace`, prompts.
5. **Entrega:** migration na nuvem, gravar fixtures reais, testar com o
   LinkedIn do Gabriel e um rival, atualizar o `CLAUDE.md`.

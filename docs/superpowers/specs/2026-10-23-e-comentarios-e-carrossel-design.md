# E — Comentários como fonte de ideia e carrossel desenhado por template

Data: 2026-10-23 · Status: desenho aprovado em conversa, aguardando revisão do spec
Roadmap: [`2026-10-23-releitura-noe-roadmap-design.md`](2026-10-23-releitura-noe-roadmap-design.md) (onda 2, depende de D)

## Por quê

Duas peças do sistema do Noe ainda faltam no autor.ai:

1. **O público como fonte de ideia.** O que o público pergunta, pede e rebate nos
   comentários dos posts da própria pessoa é a pauta mais certeira que existe, e
   hoje ninguém lê isso de forma sistemática. Com a conexão oficial do Instagram
   (D) e a permissão `instagram_business_manage_comments`, o autor.ai lê os
   comentários sozinho, agrupa em perguntas do público e entrega isso para a
   pesquisa do dia, para o MCP e para a Biblioteca.
2. **O carrossel pronto para postar.** No curso ("The Carousel Machine",
   "Twitter Designed Carousels", "Create IG Designed Carousels") o Noe roteiriza
   slide a slide (título + subtítulo por slide, CTA com palavra-gatilho) e depois
   troca o texto num **template fixo** do Canva: o fundo, a posição dos textos e
   a marca nunca mudam, só a cópia. O formato "tweet" é o que ele chama de fácil
   e escalável (rende um pouco menos que o desenhado, mas sai em minutos). O
   autor.ai já guarda os slides do card (`content.slides[{title, body}]`, `cta`,
   `caption`); falta desenhar as imagens. Sem IA de imagem: layout fixo com a
   marca da pessoa.

Sucesso = (1) toda manhã a pessoa com Instagram conectado vê as perguntas
abertas do público, com quantas vezes apareceram e exemplos, e a pesquisa do dia
já as considera; (2) num card de carrossel com slides escritos, "Gerar imagens"
entrega em menos de 1 minuto os JPEGs 1080×1350 prontos para o D publicar (e o
PDF, no documento do LinkedIn).

## Decisões

- **Só Instagram nos comentários.** A leitura de comentários de posts de membro
  no LinkedIn exige a Community Management API (acesso restrito, aprovação de
  parceiro), que o app do autor.ai não tem. Fica fora; a tela diz "Disponível só
  para Instagram".
- **Só contas `own` com conexão ativa** (D) e com o escopo de comentários
  concedido. Quem não conectou não tem a funcionalidade (o Apify não traz
  comentários de forma confiável e custaria por comentário).
- **Comentário cru guardado no mínimo, por 90 dias.** Texto, ids, curtidas e
  data; **sem username nem id do autor em claro** (só um hash para contar
  pessoas distintas). Apagado depois de 90 dias. As perguntas agregadas ficam.
- **Agrupamento pelo Gemini** (`structured`, texto só), uma chamada por company
  por dia em lotes de até 300 comentários. A contagem de menções é calculada por
  nós a partir das referências, nunca confiada ao modelo.
- **Cron `daily_comments` às 3h** (`America/Sao_Paulo`), uma hora antes da
  pesquisa das 4h, para a pesquisa do dia já usar as perguntas da madrugada. O
  desenho conversado dizia "4h, depois do sync"; a leitura de comentários não
  depende do sync do Apify (a mídia vem da API oficial), então rodar antes não
  perde nada e deixa a pesquisa mais fresca. Post novo ainda sem linha em `post`
  tem os comentários guardados assim mesmo e ligados ao post na rodada seguinte.
- **Carrossel por template, renderizado no servidor** com **satori** (layout
  flexbox → SVG, texto convertido em curvas) + **sharp** (SVG → JPEG). Sem IA,
  sem navegador.
- **Dois templates:** `classico` (título + texto, capa grande, CTA no último
  slide) e `tweet` (o carrossel estilo post do X do Noe).
- **Marca da pessoa** em Configurações → "Visual do carrossel": fundo, cor de
  destaque e fonte escolhidos de **listas fechadas** (contraste garantido), nome
  e @ da conta própria da rede do card e a foto do bucket `avatars`.
- **Documento do LinkedIn vira PDF**: os mesmos slides em JPEG, montados num PDF
  (pdf-lib), uma página por slide. O card `image` do LinkedIn fica fora.
- **Um conjunto de mídia por card.** Gerar imagens substitui as imagens (e o
  PDF) do card, inclusive as que a pessoa subiu à mão, com confirmação.
- **Regra do CLAUDE.md muda**: "não gera vídeo nem imagem" vira "não gera vídeo
  nem imagem com IA; slides por template" (texto exato no fim).

## O que E precisa de D (contrato)

E trata como dado e só consome. Se no rebase o nome de D for outro, E se adapta
ao de D (D é dono).

| De D | Uso em E |
|---|---|
| `platform_connection` com `account_id`, `platform`, `status` (`active` …), `scopes text[]`, `external_user_id` (id do usuário IG da conexão) | selecionar contas com conexão ativa e escopo `instagram_business_manage_comments`; reconhecer comentário da própria pessoa |
| `getConnectionToken(sql, accountId, platform): Promise<{ token: string; connectionId: string } \| null>` em `packages/jobs` (`null` = sem conexão ativa ou expirada) | token do Graph em `collect_comments` |
| Função para marcar a conexão como inválida quando o token é recusado (ex.: `markConnectionError(sql, connectionId, reason)`) | erro 190/OAuthException na leitura |
| `createInstagramOfficial(token)` em `packages/integrations` (host `graph.instagram.com`), com fetch injetável e erro tipado `OfficialAuthError` para token recusado | E **soma dois métodos** a esse cliente (abaixo) |
| `card_media` (`id`, `company_id`, `card_id`, `kind`, `position`, `storage_path`, `content_type`, `bytes`, `width`, `height`, `created_at`) + bucket privado `card-media` com path `{company_id}/{card_id}/…` e leitura para membros da company | destino das imagens e do PDF |
| Port de Storage do bucket `card-media` nos jobs (`put(path, bytes, contentType)`, `remove(paths)`) | upload e limpeza; se D não tiver `remove`, E soma |
| `pipeline_card.publish_status` | não renderizar card `scheduled`/`publishing` |
| Rota web `/conectar/redes` | link "Conecte o Instagram" nos estados vazios |

Métodos que E soma ao cliente oficial do Instagram
(`packages/integrations/src/instagram-official/`, no arquivo de D, bloco próprio):

```ts
type OfficialMedia = { id: string; shortcode: string | null; permalink: string; timestamp: Date; commentsCount: number }
type OfficialComment = {
  id: string; text: string; timestamp: Date; likeCount: number; hidden: boolean
  fromId: string | null; username: string | null  // só para filtrar o dono e gerar o hash; nunca gravados
  parentId: string | null                          // preenchido nas respostas
}
listMedia(o: { since: Date }): Promise<OfficialMedia[]>
  // GET /me/media?fields=id,shortcode,permalink,timestamp,comments_count&limit=50, segue paging.next
  // até a primeira mídia mais antiga que `since`; teto de 200 mídias
listComments(mediaId: string): Promise<OfficialComment[]>
  // GET /{media_id}/comments?fields=id,text,timestamp,like_count,hidden,from{id,username},username,
  //   replies{id,text,timestamp,like_count,hidden,from{id,username},username}&limit=50
  // segue paging.next; achata respostas com parentId; teto de 500 por mídia
```

`fetch` injetável; testes só com fixtures (`ig-official-media.json`,
`ig-official-comments.json`, sintéticas com os nomes de campo reais da Graph).

## E1 — Comentários como fonte de ideia

### Fluxo

1. **Cron `daily_comments`** (`DAILY_COMMENTS_CRON = '0 3 * * *'`, `CRON_TZ`):
   handler `dailyComments` seleciona (conexão de serviço) as contas `own`,
   `platform = 'instagram'`, `status = 'active'`, com `platform_connection`
   ativa e o escopo de comentários; para cada uma, `enqueueCollectComments`
   (origem `automation`, `origin_detail = 'daily_comments'`), try/catch por
   conta (padrão do `dailySync`). Conta com `collect_comments`
   `queued`/`running` é pulada. No mesmo handler, a **retenção**:
   `delete from audience_comment where commented_at < now() - interval '90 days'`.
2. **Job `collect_comments`** (`job.kind` novo, `account_id` preenchido,
   handler `packages/jobs/src/handlers/collect-comments.ts`, passos em
   `packages/jobs/src/comments/` para teste isolado):
   1. `getConnectionToken`; `null` → job `failed`, `error = 'not_connected'`.
   2. `listMedia({ since: now − 30 dias })` (`COMMENTS_WINDOW_DAYS = 30`).
   3. Para cada mídia, compara `commentsCount` com `comment_media_state`; igual
      e coletada nas últimas 24 h → pula (incremental). Senão
      `listComments(mediaId)`.
   4. **Filtro** (antes de gravar): fora `hidden`, fora os da própria pessoa
      (`fromId = external_user_id` ou `username = account.handle`), fora os que
      não têm 2 palavras com letras depois de tirar menções e emoji, fora os com
      link, fora os que são só a palavra-gatilho do CTA (`business_profile`
      `cta_kind = 'dm_keyword'`: `cta_detail` normalizado sem acento e
      minúsculo; é o "comenta PAID" do Noe, que é lead, não pergunta). Os
      descartados não são gravados; a contagem vai para o log do job.
   5. **Gravação** (`audience_comment`, on conflict `(company_id, platform,
      external_id)` atualiza `like_count`): `post_id` pelo `shortcode` =
      `post.external_id` da conta (é o `shortCode` do Apify); sem post ainda →
      `post_id` nulo e `media_id` guardado, e o passo 2 da próxima rodada liga
      os nulos. `author_hash` = sha256(`company_id` + `fromId ?? username`), em
      hex, 16 primeiros caracteres. Texto cortado em 1000 caracteres.
      `comment_media_state` atualizado.
   6. **Agrupamento** (`clusterComments`): comentários da company com
      `clustered_at` nulo, mais recentes primeiro, em lotes de
      `COMMENTS_CLUSTER_BATCH = 300`. Cada lote vai ao Gemini com as perguntas
      existentes da company (todas as `open`, mais as `used`/`dismissed` com
      `last_seen` nos últimos 90 dias, até 200, para o modelo não recriar o
      que a pessoa já descartou). Aplica a saída (abaixo) numa transação por
      lote e marca `clustered_at` em todos os comentários do lote (inclusive os
      ignorados).
   7. Job `succeeded`; `progress`/`total` = mídias lidas / mídias da janela.
   - `OfficialAuthError` → marca a conexão (função de D) e job `failed`,
     `error = 'connection_invalid'` (sem retry). Erro de rede/5xx/429 → `throw`
     (retry do pg-boss). Erro do Gemini → `throw`; como os comentários já foram
     gravados e o agrupamento só marca `clustered_at` depois de aplicar, o
     retry não duplica nada.
3. **Ler agora:** `POST /v1/audience-questions/collect` (web) chama a ação
   `collectComments` do `core`, que enfileira pelo `JobsPort`; já existe
   `queued`/`running` da conta → devolve esse job. Sem tool no MCP (a rotina
   diária basta para o assistente).

### Contrato do Gemini (`packages/jobs/src/comments/prompts/cluster.md`)

Entrada (texto): nicho e perfil de negócio (`businessLines`), a lista de
perguntas existentes com `ref` (`q1…`, texto, tipo, status) e os comentários do
lote com `ref` (`c1…`, texto cortado em 300 caracteres, curtidas, título curto
do post: tópico da `post_analysis` ou os 80 primeiros caracteres da legenda).

Prompt, em PT-BR: o trabalho é achar **o que o público quer saber ou receber**.
Junte comentários que pedem a mesma coisa, mesmo com palavras diferentes;
reescreva cada grupo como uma frase curta na voz do público ("Como conectar o
Claude no WhatsApp?"); prefira juntar a uma pergunta existente (`existing`)
quando é a mesma dúvida; `objection` é discordância ou descrença ("isso não
funciona no plano grátis"); `praise` só para elogio sem pedido; comentário sem
conteúdo útil vai em `ignored_refs`; nunca invente o que não está escrito;
português do Brasil.

```ts
export const CommentClusters = z.object({
  questions: z.array(z.object({
    existing: z.string().nullable().describe('ref da pergunta existente (q1…) ou null para nova'),
    text: z.string().describe('a pergunta, pedido, objeção ou elogio, em uma frase curta na voz do público'),
    kind: z.enum(['question', 'request', 'objection', 'praise']),
    comment_refs: z.array(z.string()).describe('refs dos comentários do grupo (c1…), pelo menos um'),
  })),
  ignored_refs: z.array(z.string()),
})
```

Validação: refs inexistentes saem; grupo sem ref válido sai; um comentário em
dois grupos fica no primeiro; `existing` inexistente vira pergunta nova; texto
aparado e cortado em 300 caracteres. Pergunta existente **mantém texto e tipo**
originais (só soma menções). `mentions += n` comentários válidos, `likes +=`
curtidas deles, `last_seen = max(commented_at)`, `first_seen = min` na criação,
`post_ids` união, `examples` mantém os 5 comentários de mais curtidas
(`{ comment_id, post_id, excerpt (200 caracteres), like_count }`). Pergunta
`used`/`dismissed` recebe menções e **não muda de status**.

### Dados (migration `20261024000500_comentarios.sql`)

**`audience_comment`** (cru, privado): `id uuid pk`, `company_id` (FK,
cascade), `account_id` (FK composta, cascade), `platform` (`platform`, check
`instagram`), `external_id text not null`, `parent_external_id text`,
`media_id text not null`, `post_id uuid` (FK composta, `set null`), `text text
not null` (≤ 1000), `like_count integer not null default 0`, `author_hash text
not null`, `commented_at timestamptz not null`, `collected_at timestamptz not
null default now()`, `clustered_at timestamptz`, `question_id uuid` (FK
`audience_question`, `set null`). Unique `(company_id, platform, external_id)`;
índices `(company_id, clustered_at) where clustered_at is null`,
`(commented_at)`, `(post_id)`. **RLS ligada e sem policy**: só os workers leem
e escrevem (nem o web nem o `core` veem comentário cru).

**`comment_media_state`**: `account_id` + `media_id` (pk), `company_id`,
`shortcode`, `post_id` (`set null`), `comments_count integer`, `collected_at`.
RLS sem policy (só workers).

**`audience_question`**:

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | `uuid` pk | |
| `company_id` | `uuid` | not null, FK, cascade |
| `platform` | `platform` | not null (hoje só `instagram`) |
| `text` | `text` | not null, ≤ 300 |
| `kind` | `text` | check `question|request|objection|praise` |
| `mentions`, `likes` | `integer` | not null default 0 |
| `first_seen`, `last_seen` | `timestamptz` | not null |
| `examples` | `jsonb` | not null default `'[]'` |
| `post_ids` | `uuid[]` | not null default `'{}'` |
| `status` | `text` | check `open|used|dismissed`, default `open` |
| `used_card_id` | `uuid` | FK composta `pipeline_card`, `set null`; só com `used` |
| `status_changed_at`, `status_changed_by` | | `status_changed_by` FK `profile` `set null` |
| `created_at`, `updated_at` | `timestamptz` | |

Índice `(company_id, status, mentions desc, last_seen desc)`. RLS por
`current_company_ids()`: select `to authenticated, app_user`; update `to
app_user` com `grant update (status, used_card_id, status_changed_at,
status_changed_by)`; insert/delete só workers. Os `examples` guardam trecho sem
autor e sobrevivem à retenção dos 90 dias (dado agregado).

`job_kind_check` ganha `collect_comments` (a lista é a do último check na `main`
no rebase: A e D também somam kinds). Drizzle em `packages/db/src/schema/domain.ts`
(bloco de E).

### Pesquisa do dia

- `loadResearchContext` soma `audienceQuestions`: até 10 `open`, `kind <>
  'praise'`, `last_seen` nos últimos 30 dias, por `mentions desc, likes desc`
  (`{ text, kind, mentions }`). Não muda a regra do `no_context`.
- Novo bloco `audienceLines(ctx.audienceQuestions)` em `business.ts`, entra no
  texto do plano e da avaliação:
  `Perguntas do seu público (comentários dos últimos 30 dias):` + `- [pergunta] Como … (12 menções)`;
  vazio → `Perguntas do seu público: (sem comentários lidos)`.
- `plan.md`: "quando houver perguntas do público, pelo menos 2 das buscas do X e
  1 de notícia procuram o que responde a elas".
- `evaluate.md`, critério Alcance: "ideia que responde a uma pergunta do
  público com 3+ menções sobe; diga isso no `why`". Schema da avaliação não
  muda.

### Core e transportes

- `packages/core/src/actions/audience.ts`:
  `listAudienceQuestions(deps, ctx, { status = 'open', kind?, limit = 20 (1–50) })`
  → `{ connection: { connected, has_comments_scope, last_collected_at }, questions }`
  (`connection` pela `platform_connection_public` de D e pelo último
  `collect_comments` `succeeded`); `updateAudienceQuestion(deps, ctx, { questionId,
  status, cardId? })` (`cardId` só com `used`, card da company → senão
  `invalid_args`/`not_found`; `open` limpa `used_card_id`);
  `collectComments(deps, ctx)` (sem conexão ativa com o escopo →
  `ActionError('conflict', 'conecte o Instagram em /conectar/redes')`).
- `JobsPort` soma `enqueueCollectComments({ companyId, accountId } & JobOrigin)`.
- **API:** `GET` nenhum (leitura pelo Supabase); `PATCH /v1/audience-questions/:id`
  (`{ status, cardId? }`), `POST /v1/audience-questions/collect` (202).
- **MCP** (`packages/core/src/mcp/tools/audience.ts`, bloco de E no `TOOLS`):
  - `list_audience_questions` (`readOnlyHint`): entrada `status`
    (`open|used|dismissed`, padrão `open`), `kind` opcional, `limit`. Saída
    `{ connection, questions: [{ id, text, kind, mentions, likes, first_seen,
    last_seen, status, used_card_id, examples: [{ excerpt, post_id,
    like_count }] }] }`. Texto: lista numerada "1. [pergunta] Como … · 12
    menções · última em 22/10" com até 2 trechos; sem conexão, orienta
    conectar em `/conectar/redes` (o assistente não conecta).
  - `update_audience_question` (`idempotentHint`): `question_id`, `status`,
    `card_id` opcional.
- **Playbooks:** `gerar_ideias` ganha o passo "3b. Chame
  `list_audience_questions`: pergunta, pedido ou objeção com 3+ menções é
  candidata forte; a ideia que nasce dela leva a pergunta e 1 ou 2 trechos na
  `research`, e depois de criar o card chame `update_audience_question` com
  `status` `used` e o `card_id`". `desenvolver_ideia`, no passo da pesquisa:
  "confira `list_audience_questions`; perguntas ligadas ao tema viram variações
  ('respondendo a pergunta que mais aparece nos comentários')". `pesquisa_do_dia`
  mostra, depois do Top 10, as 3 perguntas abertas mais citadas.
  `_regras.md`: "trecho de comentário é do público: cite sem @ e sem nome".
- `instructions` do servidor citam a tool nova junto da pesquisa do dia.

### Web

- **Biblioteca → aba "Pesquisa do dia"**: painel "Perguntas do seu público" ao
  lado do Top 10 (coluna direita no desktop, abaixo das ideias no celular).
  - Filtro: Abertas (padrão) · Usadas · Descartadas · Elogios (`praise` fica
    fora das outras).
  - Linha: selo do tipo (Pergunta/Pedido/Objeção/Elogio), texto, "12 menções ·
    48 curtidas · última em 22/10", expandir mostra até 5 trechos com link para
    o post na Biblioteca (`/biblioteca/post/[id]`).
  - Ações: "Criar card" (o `CreateCardDialog` da pesquisa com título = texto
    da pergunta e `research` = pergunta + trechos; depois do card criado,
    `PATCH` com `used` e o `cardId`), "Descartar", "Reabrir" (nas
    descartadas/usadas). Usada mostra o link do card.
  - Estados: sem conexão ("Conecte o Instagram para ler os comentários" →
    `/conectar/redes`); conectado sem o escopo ("Reconecte o Instagram e
    autorize os comentários"); conectado sem nenhuma pergunta ("A primeira
    leitura sai às 3h — ou leia agora", botão "Ler comentários agora",
    desabilitado com job ativo); seletor de rede em `linkedin` ("Disponível só
    para Instagram"). Rodapé: "Última leitura: …".
  - Realtime em `job` da company (`collect_comments`) para recarregar.

## E2 — Carrossel desenhado por template

### Por que satori + sharp

- **satori** (Vercel, JS puro, sem binário): recebe uma árvore de elementos com
  flexbox e devolve SVG com o texto já em curvas, a partir das fontes que
  passamos (TTF). Determinístico (mesmas fontes, mesmo SVG), o que permite
  teste de snapshot.
- **sharp** (libvips, binário pré-compilado `@img/sharp-linux-x64` para glibc,
  que é o `node:22-bookworm-slim` do Fly, e `darwin-arm64` no Mac; sem script
  de instalação, então o pnpm 10 não bloqueia): rasteriza o SVG e grava JPEG.
  Dispensa o `@resvg/resvg-js` (o SVG do satori só tem curvas e imagens embutidas,
  que o librsvg do sharp desenha bem), um binário a menos.
- **Descartados:** Chromium/Puppeteer (300–400 MB de RAM numa máquina de 1 GB
  que também roda os workers; imagem Docker bem maior); `node-canvas` (Cairo
  por apt, quebra de linha à mão sem flexbox).
- **pdf-lib** (JS puro) monta o PDF do documento embutindo os JPEGs.
- **opentype.js** mede o texto com as mesmas fontes para quebrar as linhas antes
  do satori (abaixo).

Versões exatas fixadas no `package.json` na implementação, com pelo menos duas
semanas de publicação (satori ≥ 0.12, sharp ≥ 0.33, pdf-lib 1.17.1,
opentype.js 1.3.4, `@twemoji/svg` 15.x).

### Pacote novo `packages/render` (`@repo/render`)

Puro (sem banco, sem rede): usado pelos jobs (render) e pela api (prévia do
visual). O `core` só importa o subpath `@repo/render/hash` (JS puro).

```ts
export type CarouselTemplate = 'classico' | 'tweet'
export type CarouselStyle = { background: Background; accent: Accent; font: FontKey }
export type Brand = { displayName: string; handle: string; avatarPng: Uint8Array | null; isVerified: boolean }
export type SlideInput = { title: string; body: string }
export type RenderInput = { template: CarouselTemplate; style: CarouselStyle; brand: Brand; slides: SlideInput[]; cta: string | null }
export type SlideWarning = { slide: number; code: 'title_truncated' | 'body_truncated' | 'cta_truncated' | 'unsupported_chars' }

export function renderSlideSvgs(input: RenderInput): Promise<{ svgs: string[]; warnings: SlideWarning[] }>
export function svgToJpeg(svg: string): Promise<Uint8Array>   // 1080×1350, sRGB, quality 90, mozjpeg, chroma 4:4:4
export function jpegsToPdf(jpegs: Uint8Array[]): Promise<Uint8Array>  // página 1080×1350 pt por slide
export function renderHash(input: Omit<RenderInput, 'brand'>): string // FNV-1a 64 do JSON canônico; também exportado em `@repo/render/hash` (sem dependência de Node, o web usa)
export const BACKGROUNDS, ACCENTS, FONTS // listas fechadas com os hex
```

Listas fechadas (contraste AA do texto sobre o fundo conferido em teste):

- **Fundo:** `branco` #FFFFFF, `creme` #F6F1E7, `grafite` #1F2328, `preto` #0B0B0C.
  Texto `#111111`/`#5B5B5B` nos claros, `#F5F5F5`/`#A8A8A8` nos escuros.
- **Destaque:** `azul` #1D9BF0, `verde` #16A34A, `laranja` #F97316, `rosa`
  #EC4899, `roxo` #7C3AED, `vermelho` #DC2626, `amarelo` #EAB308, `turquesa`
  #0D9488. O texto sobre o destaque (pílula do CTA) é preto ou branco, o de maior
  contraste.
- **Fonte:** `inter` (sans neutra), `montserrat` (geométrica), `lora` (serifada).
  TTF estáticos 400 e 700 do Google Fonts (OFL) em `packages/render/fonts/` com o
  `OFL.txt`; o build copia para `dist/fonts` (como os prompts). Inter é a
  fonte de reserva das outras duas.
- **Emoji:** SVGs do Twemoji (`@twemoji/svg`, CC-BY 4.0, atribuição no
  `fonts/README.md`) pelo `loadAdditionalAsset` do satori.

### Layout (px, quadro 1080×1350, 4:5)

**Clássico.** Margem lateral 96, topo e base 112.

- Cabeçalho em todos os slides: foto 72 (círculo; sem foto, iniciais no
  destaque), nome 28/700, @ 24/400 secundário.
- **Slide 1 (capa):** título em escada 120→64 (passo 8, altura de linha 1.05,
  700) e texto 40→28 (1.3, 400) abaixo; "Arrasta →" no destaque, base direita.
- **Slides do meio:** número "02" 40/700 no destaque; título 80→48 e texto
  44→30 em pares descendentes (80/44, 72/40, 64/36, 56/32, 48/30) numa caixa de
  900 de altura; contador "3/8" na base direita.
- **Último slide:** como os do meio e, se `cta` não vazio, pílula no destaque na
  base com o CTA (40→28, até 2 linhas). O `cta` não vira slide a mais (o
  playbook já escreve o último slide como CTA).
- `**trecho**` no título ou texto sai em 700 na cor de destaque; o resto é
  literal. Linha que começa com `- ` vira `• `.

**Tweet.** Coluna de 920 centralizada na vertical; fundo claro ou escuro conforme
o fundo escolhido.

- Cabeçalho: foto 96, nome 40/700, selo de verificado **só se**
  `account.is_verified`, @ 34 secundário.
- Texto: título (700) + linha em branco + texto (400), mesmo tamanho, escada
  64→36 (passo 4, 1.3), caixa de 860 de altura.
- Sem curtidas, retweets nem data (nada de métrica inventada). Contador discreto
  "3/8" na base. CTA, se houver, entra como último parágrafo do último slide.

### Texto que não cabe, acentos e emoji

- O texto é normalizado em NFC; espaços repetidos viram um; mais de uma linha em
  branco vira uma.
- **Quebra de linha feita por nós** (`layoutText`, opentype.js com a mesma TTF):
  palavra a palavra, respeitando `\n`; palavra maior que a largura (URL) quebra
  por caractere; emoji mede 1 em. As linhas vão prontas ao satori (uma `div`
  por linha, `white-space: pre`), então a medida e o desenho nunca divergem.
- **Escada de tamanhos:** usa o maior degrau em que tudo cabe na caixa. No menor
  degrau, se ainda não cabe: corta o texto no limite de palavra da última linha
  que cabe e põe "…" (`body_truncated`); título com mais de 4 linhas no menor
  degrau corta em 4 (`title_truncated`); CTA em 2 (`cta_truncated`). Os avisos
  voltam por slide e aparecem no web e no MCP.
- Caractere sem glifo na fonte, na reserva e no Twemoji (CJK, árabe) é removido
  com `unsupported_chars`. Acentos do português e Latin estendido são cobertos
  pelas três fontes (teste com "Ação, não é opção: ç ã õ é ü").
- Slide com título vazio usa só o texto (e o contrário). Slide com os dois
  vazios é recusado antes de enfileirar.

### Visual do carrossel (migration `20261024000501_carrossel.sql`)

**`carousel_style`** (1:1 com company): `company_id` pk (FK cascade),
`default_template` (`classico|tweet`, padrão `classico`), `background`
(padrão `branco`), `accent` (padrão `azul`), `font` (padrão `inter`), checks com
as listas, `updated_at`, `updated_by`. Select `to authenticated, app_user`;
insert/update `to app_user` com grant das colunas (upsert do `core`). Sem linha
= padrões.

**`carousel_render`**: `id`, `company_id`, `card_id` (FK composta, cascade),
`job_id` (`set null`), `template`, `style jsonb` (o visual usado), `content_hash
text`, `slide_count smallint`, `warnings jsonb default '[]'`, `origin`,
`origin_detail`, `created_by`, `created_at`. Único por `card_id` (só o último
existe). Select `to authenticated, app_user`; escrita só workers. Na publicação
`supabase_realtime`.

**`card_media`** (de D) ganha `render_id uuid` (FK `carousel_render`, cascade;
nulo = subida à mão). Se o check de `kind` de D não aceitar `document`, E soma.
**`job`** ganha `card_id uuid` (FK composta `pipeline_card`, `set null`, índice)
para o dedupe; se D já tiver criado a coluna para a publicação, E reaproveita.
`job_kind_check` ganha `render_carousel`.

### Job `render_carousel`

Fila `render_carousel` (`retries`, `expireInSeconds: 300`,
`localConcurrency: 1`, dead letter `job_failed`), handler
`packages/jobs/src/handlers/render-carousel.ts`, payload `{ jobId, companyId,
cardId, template }`.

1. Lê (serviço) o card, o `carousel_style` e a conta `own` da rede do card
   (`display_name ?? handle`, `handle`, `avatar_path`, `is_verified`). Conteúdo
   pelo `CarouselContent`/`DocumentContent` (mesma regra do `core`, que o jobs
   não importa: schema copiado em `packages/jobs/src/render/content.ts`). Card
   mudou de formato ou ficou sem slides → `failed`, `error = 'invalid_content'`.
2. Foto: `deps.avatars.download(urlPública)` → sharp 192×192 PNG; falhou →
   iniciais (aviso no log, não falha o job).
3. `renderSlideSvgs` → `svgToJpeg` slide a slide (`progress` = slides prontos);
   `document` → `jpegsToPdf`.
4. Upload no `card-media`: `{company_id}/{card_id}/render-{renderId}-{nn}.jpg`
   (`nn` com dois dígitos) e `…/render-{renderId}.pdf`. Erro no meio → remove o
   que subiu e `throw`.
5. Transação: apaga o `carousel_render` anterior do card (cascade nas mídias dele)
   e as `card_media` `image`/`document` subidas à mão do card; grava
   `carousel_render` e as `card_media` (`image`, `position` = índice do slide a
   partir de 0, 1080×1350, `image/jpeg`; no documento também `document`,
   `position` 0, `application/pdf`); job `succeeded`.
6. Depois do commit, remove do Storage os objetos das linhas apagadas (falha só
   loga).

`JobDeps` ganha `cardMedia` (o port de D). Memória: um slide por vez, pico
estimado < 150 MB.

### Core e transportes

- `packages/core/src/actions/carousel.ts`:
  - `renderCarousel(deps, ctx, { cardId, template?, replace = false })`: card da
    company (`not_found`); formato `carousel` ou `document` (senão
    `invalid_format`); ao menos 1 slide, no máximo 20 no Instagram (limite do
    carrossel) e 50 no documento, nenhum slide com título e texto vazios,
    título ≤ 200 e texto ≤ 1200 caracteres (`invalid_content` com o caminho);
    `publish_status` `scheduled`/`publishing` → `conflict`; card com mídia
    subida à mão e `replace` falso → `conflict` com detalhe "o card tem N
    imagens enviadas; gere com replace para substituir"; já existe
    `render_carousel` `queued`/`running` do card → devolve esse job. Sem
    `template` usa o `default_template`. Enfileira por
    `enqueueRenderCarousel({ companyId, cardId, template } & JobOrigin)`.
  - `getCarouselStyle` / `updateCarouselStyle(deps, ctx, patch)` (upsert,
    valores das listas, senão `invalid_body`).
- `getPipelineCard` (core) soma `render: { template, created_at, slide_count,
  stale, warnings } | null`; `stale` compara `content_hash` com o
  `renderHash` do conteúdo e visual atuais (o `core` recebe o hash pronto de
  `@repo/render/hash`, que é JS puro sem dependência; é a exceção de import do
  `core`, só esse subpath).
- **API:** `POST /v1/pipeline/:id/render` (`{ template?, replace? }`, 202 com o
  job); `PATCH /v1/carousel-style`; `GET /v1/carousel-style/preview?template=&background=&accent=&font=`
  → JPEG de um slide de exemplo com o nome, @ e foto da conta própria
  (renderiza na hora com `@repo/render`, `Cache-Control: private, max-age=300`;
  até 30 por minuto por usuário).
- **MCP:** tool `render_carousel` (`card_id`, `template` opcional, `replace`
  opcional): enfileira e responde "Gerando N imagens (template clássico).
  Acompanhe com `get_job`; a pessoa vê e baixa as imagens no card do app." Sem
  URL de imagem no MCP (bucket privado; o assistente não precisa dos bytes).
  `get_pipeline_card` mostra `render` e os avisos ("slide 3: texto cortado,
  encurte o texto").
- **Playbooks:** `escrever_carrossel` e `escrever_post_linkedin` (documento)
  ganham as medidas que cabem sem corte (título até ~60 caracteres, texto até
  ~280 no clássico e ~400 no tweet) e o passo final "ofereça `render_carousel`
  (pergunte o template se a pessoa não tiver um padrão) e, se voltar aviso de
  corte, proponha encurtar o slide". O `_regras.md` ganha "o autor.ai desenha os
  slides por template; nunca gere ou peça imagem por IA".

### Web

- **Configurações → "Visual do carrossel"** (`CarouselStyleForm`, depois de
  "Meu negócio"): template padrão (Clássico/Tweet), fundo (4 amostras), destaque
  (8 amostras), fonte (3, cada uma escrita nela mesma), prévia ao lado pelo
  `GET /v1/carousel-style/preview` (debounce de 400 ms). Salvar → `PATCH`.
- **Editor do card** (carrossel do Instagram e documento do LinkedIn), seção
  "Imagens" logo depois de `CarouselFields`/`DocumentFields`:
  - seletor de template (padrão da company), botão "Gerar imagens" ("Gerar de
    novo" quando já há); com mídia subida à mão, confirmação "Isto substitui as
    N imagens do card" e envio com `replace`; desabilitado sem slides, com card
    não salvo ou com publicação agendada (explica o porquê);
  - estado do job ("Gerando 3/8…", erro do job) por Realtime em `job` e
    `carousel_render`;
  - grade de miniaturas 4:5 (URL assinada do `card-media` pelo Supabase com o
    JWT), clique abre a prévia em tamanho cheio com ← →; botão baixar por imagem
    e "Baixar PDF" no documento;
  - selo "Desatualizadas: o texto mudou depois de gerar" quando o
    `renderHash` calculado no navegador (`@repo/render/hash`) difere do
    `content_hash`; avisos de corte por slide, com link para o slide no editor.
- `pnpm --filter web gen:types` depois das migrations.

## Testes (nada chama Meta, Gemini ou Storage de verdade)

- **`packages/render`:** snapshot do SVG (`toMatchFileSnapshot` em
  `test/__snapshots__/*.svg`) para: capa clássica curta; slide do meio com
  `**destaque**`; texto longo que desce a escada; texto que corta com "…";
  acentos; emoji; URL comprida; tweet claro e escuro com e sem verificado; sem
  foto (iniciais); CTA no último. Unidade: `layoutText` (quebras, `\n`, palavra
  longa), escada e corte, `renderHash` estável e sensível a slide/visual,
  contraste das listas ≥ 4,5:1. `svgToJpeg` → metadados do sharp 1080×1350 JPEG
  sRGB; `jpegsToPdf` → pdf-lib relê com N páginas de 1080×1350.
- **`packages/integrations`:** `listMedia` (paginação, corte por `since`),
  `listComments` (respostas achatadas com `parentId`, tetos), erro 190 →
  `OfficialAuthError`, com `fetch` falso e as fixtures.
- **`packages/jobs`:** `collectComments` com cliente oficial falso e `fakeAI`
  (agrupamento por fixture): caminho feliz (comentários, perguntas, menções);
  segunda rodada não duplica e atualiza curtidas; dono, oculto, link, emoji puro
  e palavra-gatilho filtrados; mídia sem post liga depois; sem conexão →
  `not_connected`; token recusado → conexão marcada e `connection_invalid`;
  refs inválidos descartados; pergunta existente soma menções e mantém texto;
  `dismissed` continua `dismissed`; `dailyComments` só enfileira contas com
  conexão e escopo, e aplica a retenção de 90 dias. `renderCarousel` com
  `cardMedia` falso: imagens na ordem, PDF no documento, substitui render
  anterior e uploads, falha no upload remove o que subiu. `loadResearchContext`
  traz as perguntas e o bloco entra nos dois prompts. Crons registrados.
- **`packages/db`:** RLS de `audience_question`, `carousel_style`,
  `carousel_render` (company A não vê B; `app_user` só atualiza as colunas
  liberadas); `audience_comment` e `comment_media_state` invisíveis a
  `authenticated` e `app_user`.
- **`packages/core`:** `renderCarousel` (cada erro acima, dedupe de job,
  template padrão), `updateAudienceQuestion` (card de outra company, `cardId`
  sem `used`), tools novas; contagem de tools em `apps/mcp/test/protocol.test.ts`
  (+3).
- **`apps/api`:** rotas novas; a prévia devolve `image/jpeg`.
- **`apps/web`:** vitest do painel (estados, criar card marca `used`) e da seção
  Imagens (desatualizadas, avisos, confirmação de substituir); E2E: "Gerar
  imagens" deixa o job "na fila" (sem workers). Seed: 4 perguntas (uma de cada
  tipo) e um `carousel_render` com mídias de exemplo.

## Custo

Comentários: chamadas à Graph sem custo; uma chamada Gemini de texto por company
por dia (~300 comentários × 300 caracteres ≈ 30 mil tokens) ≈ US$0,01. Carrossel:
CPU do Fly, ~2–4 s por carrossel de 8 slides; armazenamento ~300 KB por slide.

## Fora deste corte

Comentários do LinkedIn; DMs; responder comentário pelo app; webhooks de
comentários (a leitura diária basta); card `image` do LinkedIn; imagens dentro
do slide (fotos, prints, personagem do Noe), templates editáveis ou subidos pela
pessoa; cor livre (hex) e fontes fora da lista; exportar para o Canva.

## Rollout

1. Só depois de D na `main`. Branch `ogabrielbarbosa/e-comentarios`, worktree em
   `autoria-worktrees/e-comentarios`.
2. `supabase db push` de `20261024000500` e `20261024000501` antes do merge (só
   somam).
3. Deploy da api no Fly (`fly deploy --remote-only`): confere no log do build
   que `@img/sharp-linux-x64` entrou e roda um "Gerar imagens" de um card real.
   O MCP (Vercel) só enfileira e não importa `@repo/render` (o `core` usa só o
   subpath `hash`).
4. Gabriel confirma que o app da Meta pede `instagram_business_manage_comments`
   (ação 1 do roadmap) e reconecta a própria conta; roda "Ler comentários agora"
   e confere as perguntas.

## CLAUDE.md (seção e trocas de E)

Troca no "O que é": "não gera vídeo nem imagem" →
**"não gera vídeo nem imagem com IA; slides por template (os slides de carrossel
e documento saem de um layout fixo com a marca da pessoa, em `packages/render`)"**
(o resto da frase segue como D deixar).
Troca na regra "IA é Gemini": "Nunca gera roteiro." → "Nunca gera roteiro nem
imagem."
Linha nova na tabela de Arquitetura: `packages/render/` | "Slides do carrossel
por template (satori + sharp → JPEG 1080×1350; pdf-lib → PDF do documento),
fontes e Twemoji embutidos; puro, sem banco".

Seção nova, depois da pesquisa do dia:

> - **Perguntas do público** (`audience_question`, spec
>   `docs/superpowers/specs/2026-10-23-e-comentarios-e-carrossel-design.md`): cron
>   `daily_comments` às 3h enfileira `collect_comments` por conta `own` do
>   Instagram com conexão oficial e escopo de comentários; lê os comentários dos
>   posts dos últimos 30 dias (`listComments` do cliente oficial), guarda o
>   mínimo em `audience_comment` (sem autor, 90 dias, só workers veem) e o
>   Gemini agrupa em perguntas/pedidos/objeções/elogios. Entram na pesquisa do
>   dia ("Perguntas do seu público"), na tool `list_audience_questions` /
>   `update_audience_question` e no painel da aba Pesquisa do dia. LinkedIn
>   fora (sem API de comentários).
> - **Carrossel desenhado:** `render_carousel` (tool, `POST
>   /v1/pipeline/:id/render`, botão "Gerar imagens") renderiza os slides do card
>   nos templates `classico` ou `tweet` com o visual de `carousel_style`
>   (Configurações → Visual do carrossel) e grava os JPEGs (e o PDF do documento
>   do LinkedIn) em `card_media`, substituindo os anteriores. Texto que não cabe
>   desce a escada de tamanhos e, no fim, corta com aviso. Nunca IA de imagem.

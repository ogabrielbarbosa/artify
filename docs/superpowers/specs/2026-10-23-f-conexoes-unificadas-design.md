# F — Conexões unificada (redes oficiais, assistente e inspiração numa tela só)

Data: 2026-10-23 · Status: **aprovado pelo Gabriel** em 2026-10-23 com todas
as recomendações (ver "Decisões do Gabriel") · Depende de D, C2 e
E (já na `main`) · Paralelo a G (Meu negócio enxuto) e H (Editor de carrossel).

## Por quê

O pedido do Gabriel (2026-10-23), nas palavras dele:

> "Sobre conectar assistente, a gente tem uma tela de conectar e isso é ruim.
> Isso deveria existir dentro de Conexões, em uma outra aba. Essas redes
> deveriam estar na tela de Conexões. Quando ele colocar a conta, hoje a gente
> não faz mais conexão via API não oficial, que seria pelo Apify. A gente vai
> pela oficial. A partir do momento que ele conectar a conta no Instagram de
> maneira oficial, a gente vai puxar as informações e apenas vai enriquecer os
> dados através da Apify. Outra coisa: quando a gente conectar tudo do
> LinkedIn, também deve ser feita a mesma coisa. Ele vai puxar tudo, vai
> enriquecer os dados e vai fazer o cruzamento de dados para fazer a conexão do
> Instagram e do LinkedIn de maneira completa. Isso deve ficar dentro de
> Conexões."

Hoje a mesma coisa vive em três lugares, e nenhum conta a história inteira:

| Rota | O que tem | Problema |
|---|---|---|
| `/conexoes` | conta própria **por @/link** (Apify), perfis de inspiração, histórico de coletas | a entrada da conta própria é o @, não a conexão oficial |
| `/conectar` (aba "Assistente") | URL do MCP, passo a passo, prompts, apps conectados | tela separada, com CTA fixo na sidebar |
| `/conectar/redes` (aba "Redes") | OAuth oficial (D): conectar, reconectar, desconectar | a mesma conta aparece em dois lugares com estados diferentes; LinkedIn manda "cadastre em Conexões antes" |

E no backend a conta própria conectada no Instagram continua sendo coletada
pelo Apify (`collectAccount` → `deps.platforms.instagram.fetchPosts`); o
oficial só entra nas métricas de C2 e nos comentários de E.

## O que entendi (o que o Gabriel disse × o que estou supondo)

**Disse:**

1. Uma tela só, **Conexões**, com abas; o assistente vira uma aba; as redes
   oficiais ficam nela; `/conectar` deixa de existir.
2. A conta própria entra **pela conexão oficial**, não pelo @.
3. Instagram conectado: **o oficial é a fonte**; o Apify só **enriquece**.
4. LinkedIn: "a mesma coisa", e **cruzar** Instagram e LinkedIn para a conexão
   ficar "completa".

**Suponho (e documento abaixo o porquê):**

- "Não faz mais via Apify" vale para a **porta de entrada** e para a **coleta
  da conta própria conectada**. Os perfis de inspiração seguem no Apify (a API
  oficial só cobre a conta conectada; decisão do roadmap).
- Um caminho secundário pelo @ continua existindo, rotulado "modo limitado":
  o app da Meta está em **modo de desenvolvimento** (só testadores conseguem o
  OAuth até o App Review), conta pessoal de Instagram não conecta, e sem a
  conta própria o app inteiro fica preso no onboarding. Ver decisão aberta 1.
- No LinkedIn, "puxar tudo pela oficial" **não existe** hoje (detalhe na
  seção 4); o desenho é honesto sobre isso.
- "Cruzamento" = as duas redes na mesma pessoa (`creator` own), com identidade
  conferida entre a rede oficial e o que o Apify encontrou, e entre as duas
  redes. Ver decisão aberta 3.

**Critérios de sucesso:**

1. Não existe mais tela `/conectar`; links antigos e favoritos caem na aba
   certa de `/conexoes`, inclusive com `?returnTo=` do onboarding.
2. Em "Minhas redes", cada rede é **um cartão só** com conta, conexão oficial,
   coleta e ações; a pessoa conecta o Instagram com um botão, sem digitar @.
3. Com o Instagram conectado e ativo, nenhum run do Apify de **lista de
   posts** roda para a conta própria; o Apify roda só para o perfil (bio, link,
   categoria, catálogo) e, post a post, para o vídeo que a Meta não entrega.
4. O LinkedIn entra num passo só (link + OAuth no mesmo cartão), e a tela avisa
   quando o nome do OIDC não bate com o perfil do link.
5. Conexão caiu → a coleta volta sozinha para o Apify no mesmo dia, sem buraco,
   e o cartão pede para reconectar.

## Fora do escopo

- Perfis de inspiração pela API oficial (não existe).
- LinkedIn com leitura oficial de posts (`r_member_social`/Community
  Management, restrito a parceiros; decisão aberta 4).
- Mudar o perfil de negócio a partir das bios (é de G; decisão aberta 3).
- Comparar o desempenho da mesma pauta nas duas redes (spec própria depois).
- Tabela nova: **F não tem migration** (seção 7). A faixa `202610250001xx`
  fica reservada caso a revisão do Gabriel peça algo que precise.

## 1. Telas e rotas

### 1.1 Mapa novo

`app/(app)/conexoes/layout.tsx` (novo, client) desenha o `PageHeader`
"Conexões" e as abas (`components/connections/ConnectionsTabs.tsx`, mesmo
estilo do `ConnectTabs` atual, que sai). Cada aba é uma rota, para o link
direto, o voltar do navegador e o `returnTo` funcionarem:

| Aba | Rota | Conteúdo |
|---|---|---|
| Minhas redes | `/conexoes` | cabeçalho da pessoa + um cartão por rede (seção 2) |
| Inspiração | `/conexoes/inspiracao` | `RivalsSection` atual, sem mudança de comportamento |
| Assistente | `/conexoes/assistente` | o corpo atual de `/conectar` (`McpUrl`, `ClientTabs`, `PromptList`, `ConnectedApps`) |
| Coletas | `/conexoes/coletas` | `JobHistory` atual (todas as contas) |
| (sem aba) | `/conexoes/retorno` | volta do OAuth (o `ConnectReturn` atual, movido) |

O `useRefreshOnJobChanges` e o `useActiveJobs` sobem para o layout (as três
primeiras abas usam os jobs ativos). O `JobIndicator` do shell passa a levar a
`/conexoes/coletas` ("Ver coletas"). O seletor de rede (`?rede=`) continua
valendo na Inspiração e nas Coletas; "Minhas redes" mostra sempre as duas.

**Por que abas como rotas e não `?aba=`:** o OAuth volta para um caminho fixo
(lista fechada na api) e os links das outras telas (Dashboard, Biblioteca,
Pipeline, MCP) apontam para um lugar; rota é mais simples que parâmetro e o
Next 16 compartilha o `layout.tsx` sem recarregar o cabeçalho.

**Por que "Coletas" virou aba:** hoje o histórico fica no fim da página e mistura
conta própria e inspiração; com abas, deixá-lo no fim de "Minhas redes" esconde
as coletas dos rivais. Ver decisão aberta 5.

### 1.2 Redirects (`apps/web/next.config.ts`)

`redirects()` (roda antes do `proxy.ts`; a query segue junto, doc em
`next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/redirects.md`),
todos `permanent: false` (307) por um ciclo, para nada ficar em cache se
precisar voltar atrás:

| De | Para |
|---|---|
| `/conectar` | `/conexoes/assistente` |
| `/conectar/redes` | `/conexoes` (o `?returnTo=` e o `?rede=&resultado=` seguem) |

`/conectar/redes/retorno` **não** vira redirect: a URL traz `code`/`state` e um
307 do Next não leva o `Referrer-Policy: no-referrer` que o `proxy.ts` põe.
Ela continua como página (um `page.tsx` que reexporta o mesmo componente de
`/conexoes/retorno`) até a api nova estar no ar, e sai no passo 5 do rollout.
O `proxy.ts` troca `OAUTH_RETURN_PATH` por uma lista com os dois caminhos, e
o `?next=` de sessão vencida no retorno passa a ser `/conexoes`.

Saem: `app/(app)/conectar/page.tsx`, `app/(app)/conectar/redes/page.tsx`,
`components/networks/ConnectTabs.tsx`, `NetworksPanel.tsx` e `NetworkCard.tsx`
(substituídos pelo cartão da seção 2). `components/connect/*` fica onde está
(só muda quem importa).

### 1.3 Sidebar

`ConnectAssistantLink` ("Conectar assistente", rodapé da sidebar e do menu
mobile via `FooterNav`) **sai**. `MAIN_NAV` não muda ("Conexões" já está lá e
`isActivePath` já cobre as subrotas). Motivo: o pedido é justamente não ter uma
tela de conectar à parte; o assistente é cobrado no onboarding (passo
"Seu assistente") e no checklist da home. Ver decisão aberta 2.

### 1.4 Links que mudam de destino

| Onde | Hoje | Passa a |
|---|---|---|
| `pipeline/page.tsx`, `CardEditor.tsx` ("Gerar no assistente") | `/conectar` | `/conexoes/assistente` |
| `PublishBlock.tsx`, `AudienceQuestions.tsx`, `OfficialMetrics.tsx` | `/conectar/redes` | `/conexoes` |
| `SetupChecklist.tsx` (B) | `/onboarding?passo=8` e `?passo=7` | `/conexoes/assistente` e `/conexoes` |
| `JobIndicator.tsx` | `/conexoes` | `/conexoes/coletas` |
| Textos de erro e guidance (core, jobs, MCP): "Conectar → Redes", "/conectar/redes", "cadastre … em Conexões antes" | | "Conexões → Minhas redes" (lista na seção 6) |

O checklist apontar para Conexões, e não para um número de passo, também
desacopla F de G (seção 9).

## 2. "Minhas redes"

### 2.1 Cabeçalho da pessoa

Uma linha com a foto e o nome da `creator` own (o nome vem da regra de 3.3) e,
ao lado, as redes que ela tem: "Instagram @gabarbosa · LinkedIn in/gabriel".
Abaixo, quando houver, o aviso de cruzamento da seção 5 (não bloqueia nada).
Sem conta própria nenhuma, o cabeçalho não aparece e os dois cartões mostram o
estado "nada".

### 2.2 Um cartão por rede (`components/connections/NetworkAccountCard.tsx`)

Junta o que hoje está em `OwnAccountSection` (linha da conta, coleta,
Sincronizar, Trocar) e em `NetworkCard` (conexão, permissões, validade). O
`OwnAccountSection.tsx` vira só a lista dos dois cartões; a lógica de "Trocar"
fica num hook (`useSwapOwnAccount`) para o arquivo não crescer.

**Instagram**

| Estado | Mostra | Ação principal | Outras |
|---|---|---|---|
| Nada, oficial disponível | "Conecte sua conta profissional: o autor.ai lê seus posts e métricas direto do Instagram e publica no horário." | **Conectar com Instagram** (OAuth) | link "Conta pessoal ou sem acesso? Acompanhar pelo @" abre o campo do @ (modo limitado) |
| Nada, oficial indisponível (ambiente sem chaves) | o campo do @, como hoje | Adicionar | — |
| Conectado e ativo | linha da conta (foto, nome, @, posts coletados, progresso da coleta), selo **Oficial**, "Conectado por Fulano em 23/10 · vale até 22/12", permissões (Publicar, Métricas, Comentários) | Sincronizar perfil | menu: Coletar histórico completo, Reconectar, Trocar conta, Desconectar |
| Pelo @ (sem conexão; inclui as contas antigas) | linha da conta, selo **Limitado** e "Sem a conexão oficial: sem alcance, salvamentos, comentários nem publicação." | **Conectar com Instagram** | Sincronizar perfil; menu: Coletar histórico, Trocar @ |
| Conexão vencida, revogada ou com erro | linha da conta, faixa vermelha com o motivo e quantos agendados vão falhar, "Enquanto isso seguimos pelo @." | **Reconectar** | menu: Trocar conta, Desconectar |
| Vence em menos de 7 dias | faixa âmbar "Reconecte até 22/12" | Reconectar | as do ativo |
| Sem a permissão de publicar | faixa âmbar (texto atual do `NetworkCard`) | Reconectar | as do ativo |
| `not_found` (só pelo @) | alerta atual "Não encontramos @x ou a conta é privada" | Conectar com Instagram | Trocar @ |

**LinkedIn**

| Estado | Mostra | Ação principal | Outras |
|---|---|---|---|
| Nada, oficial disponível | campo "Link do seu perfil" + "Conectamos sua conta para publicar e lemos seus posts pelo link público." | **Conectar LinkedIn** (valida o link e vai ao OAuth, seção 4) | link "Só acompanhar pelo link, sem publicar" (grava só a conta, modo limitado) |
| Nada, oficial indisponível | o campo do link, como hoje | Adicionar | — |
| Conectado e ativo | linha da conta (nome e foto do perfil coletado, `in/handle`, posts), selo **Conectado**, "Publicar ✓", validade | Sincronizar perfil | menu: Coletar histórico, Reconectar, Trocar perfil, Desconectar |
| Pelo link (sem conexão) | linha, selo **Limitado**, "Sem a conexão: o autor.ai não publica por você." | **Conectar LinkedIn** (sem pedir o link de novo) | Sincronizar; menu: Coletar histórico, Trocar perfil |
| Vencido / vence em breve / erro | como no Instagram | Reconectar | |
| Nome não bate (seção 5) | faixa âmbar "O perfil in/x é de *Fulano*, mas você entrou no LinkedIn como *Gabriel Barbosa*. Confira o link." | Trocar perfil | Ignorar (some até o próximo OAuth) |

**Trocar conta / Trocar perfil** com conexão ativa = desconectar
(`DELETE /v1/connections/:platform`) + remover a conta (`removeAccount`, que já
apaga a conexão por cascade) + recomeçar no estado "nada". O diálogo de hoje
("os posts serão apagados…") ganha a linha "e a conexão oficial é desfeita; N
agendados vão falhar". Sem conexão, segue o fluxo atual de troca.

**Desconectar** mantém a conta e os posts e cai em "Pelo @" (coleta pelo
Apify). O diálogo atual continua.

O "Ignorar" do aviso de nome guarda em `localStorage`
(`autorai_namecheck_ignored:<connectionId>`, com try/catch): é conveniência de
quem está vendo, não estado do produto.

A faixa do superadmin ("Você está no workspace de X…") vai para o topo da aba.

### 2.3 Volta do OAuth

`/conexoes/retorno` é o `ConnectReturn` atual com os destinos trocados
(`/conexoes`). O toast de resultado (`?rede=&resultado=&motivo=`) passa a ser
tratado num hook (`useConnectionResult`) usado por "Minhas redes" e pelo passo 1
do onboarding. `CONNECTION_ERRORS` troca "cadastre … em Conexões antes" por
textos que fazem sentido dentro da própria tela (ex.: `own_account_required` →
"Informe o link do seu perfil do LinkedIn para conectar.") e ganha
`invalid_handle` e `own_exists`.

## 3. Instagram: o oficial é a fonte, o Apify enriquece

### 3.1 O que cada lado traz (Instagram API with Instagram Login)

| Dado | Oficial (`graph.instagram.com`) | Apify (`apify/instagram-scraper`) | Fica com |
|---|---|---|---|
| Lista de posts, legenda, data, permalink, shortcode, tipo | `/<IG_ID>/media` (paginado, histórico inteiro) | grid + aba Reels (2 runs) | **oficial** |
| Curtidas, comentários | `like_count`, `comments_count` | sim | **oficial** |
| Views, shares, alcance, saves, tempo assistido | insights por mídia (C2) | views e plays | **oficial** |
| Arquivo do vídeo / slides para a análise | `media_url` (e `children{media_url}`); **omitido em vídeo com áudio licenciado** | URL do vídeo | oficial; **Apify quando falta** |
| Seguidores, seguindo, nº de posts, nome, foto | `/me` | sim | **oficial** |
| Bio, link externo, categoria, verificado | não está nos campos de `/me` documentados para o Instagram Login | sim | **Apify** |
| `external_id` do catálogo de perfis e sugestões | (o `user_id` oficial é outro id) | `pk` | **Apify** |
| Duração do vídeo | não | sim | Apify quando vier; a análise (Gemini) já mede |

O que a doc da Meta não confirma (bio no `/me`, legenda e tipo de produto
pelo Instagram Login) já é pedido pelo cliente de D; o passo 2 do rollout grava
fixtures reais e confere. Campo que não vier fica com o Apify pela mesma regra:
o oficial preenche o que trouxer, o Apify completa o resto.

### 3.2 Fonte de posts da conta própria conectada

Em `packages/integrations/src/official/instagram-source.ts` (novo, no bloco de
F):

```ts
/** Lê a conta conectada como uma fonte de posts. Sem `fetchProfile`: o perfil é o `refreshProfile` (3.3). */
export type InstagramOfficialSource = {
  fetchPosts(opts: { limit: number; newerThan?: Date }): Promise<Post[]>
  fetchPost(mediaId: string): Promise<Post | null>
}
export function createInstagramOfficialSource(ig: InstagramOfficial, igUserId: string): InstagramOfficialSource
```

- Usa um método novo de `InstagramOfficial`, no bloco de F do mesmo arquivo:
  `listMedia(igUserId, { limit, since? }): Promise<IgMedia[]>`, que pagina pelo
  cursor `after` e para no primeiro item mais antigo que `since`, com
  `children{id,media_type,media_url}` nos campos. `IgMedia` ganha `likeCount`
  e `children`. `listRecentMedia` (D, E, C2) não muda.
- Mapa para o `Post` de sempre: `externalId = shortcode` (o mesmo id do Apify,
  então a troca de fonte não duplica post), `format` = `REELS` ou `VIDEO` →
  `reel`, `CAROUSEL_ALBUM` → `carousel`, `IMAGE` → `image`; `likes`,
  `comments`; `views`/`shares` nulos (vêm em 3.4); `durationSeconds` nulo;
  `isPinned` falso; `platformData = { source: 'official', ig_media_id }`;
  `media = { videoUrl: media_url (vídeo), slideUrls: children[].media_url
  (imagens) }`.
- Story e anúncio (`media_product_type` `STORY`/`AD`) ficam de fora.

### 3.3 Quem decide a fonte (`packages/jobs/src/connections/own-source.ts`)

```ts
export type OwnSource =
  | { kind: 'official'; connectionId: string; source: InstagramOfficialSource; ig: InstagramOfficial }
  | { kind: 'apify' }
/** Conta own + instagram + conexão `active` com `instagram_business_basic` + deps.connections.instagram → oficial; senão Apify. */
export function ownSourceFor(deps: JobDeps, account: { id: string; kind: string; platform: Platform }): Promise<OwnSource>
```

**`collectAccount`** (ingestão e sync diário, `handlers/ingest-account.ts`):

1. `ownSourceFor`. Apify → exatamente o caminho de hoje.
2. Oficial → `fetchPosts` com o mesmo `limit`/`newerThan` de hoje.
3. Para cada post novo sem `media.videoUrl` sendo `reel` (áudio licenciado),
   **enriquecimento**: `deps.platforms.instagram.fetchPost(post.url)` e usa o
   `media` que voltar; falhou ou nulo → segue o caminho atual de mídia ausente
   da análise. Um run do Apify por vídeo nessa situação, nunca para a lista.
4. Métricas dos posts novos (3.4), `upsertPosts` com `source: 'official'` no
   snapshot, `analyze_post` para os novos como hoje.
5. Erro da rede: `auth`/`permission` → `reportConnectionFailure` e **o mesmo
   run continua pelo Apify** (critério 5); `rate_limited` → Apify nesta rodada;
   `transient` → lança (retry do pg-boss, que volta a tentar o oficial).

**`refreshProfile`** (`handlers/profile.ts`, usado por ingestão e
`sync_profile`):

- Oficial → `ig.getProfileStats()` + `ig.me()` (foto) dão nome, seguidores,
  seguindo, nº de posts e foto; `username` diferente do `account.handle` →
  atualiza o `handle` primeiro (troca de @, seção 10); depois `deps.platforms.instagram.fetchProfile`
  dá bio, link, categoria, verificado, `externalId` e o catálogo. Junta os dois
  num `Profile` (oficial vence nos campos que tem) e grava o `account_snapshot`
  com `source = 'official'`.
- Apify devolveu nulo ou falhou com a conexão ativa → **não** marca
  `not_found` (a conexão prova que a conta existe): grava só o oficial e loga.
- Foto: a `profile_picture_url` oficial entra no `resolveAvatar` de sempre
  (`avatarSourceId` = nome do arquivo na URL).
- Nome da pessoa: `nameCreatorFromProfile` já troca o @ pelo nome; com o
  oficial, o nome vem do `name` do Instagram.

**`reanalyzePost`**: post de conta própria conectada com
`platform_data.ig_media_id` → `source.fetchPost(mediaId)` para pegar um
`media_url` novo; sem ele, Apify como hoje.

`analyze_url`, perfis de inspiração e referências não mudam.

### 3.4 Views logo na entrada

As views (base do score e do outlier) não vêm na lista de mídias. Para não
deixar post novo sem score até o `official_insights` do dia seguinte:
`collectAccount` oficial chama `ig.getMediaInsights(id, ['views', 'shares'])`
**só para os posts novos** (até `INGEST_POST_LIMIT` = 50 chamadas na primeira
ingestão, poucas por dia depois) e preenche `views`/`shares` do `Post`.
Mídia que responde `unsupported` (anterior à conta profissional) fica com
`views` nulo, como no C2. O `official_insights` diário segue igual e cuida dos
posts já existentes e das outras métricas.

`upsertPosts` ganha o parâmetro `source: 'apify' | 'official'` (padrão
`'apify'`) para o `post_snapshot`, e, com `'official'`, grava também
`official_metrics_at` (a regra de 72 h de C2 passa a proteger também esses
números contra um sync do Apify de fallback).

### 3.5 Contas próprias já cadastradas pelo @

Nada migra. Elas aparecem como "Pelo @" com **Conectar com Instagram**. Ao
conectar, `linkOwnAccountForConnection` casa pelo @ (D); a partir do próximo
sync a fonte vira o oficial, e como o `external_id` é o mesmo shortcode, posts,
análises e séries continuam na mesma linha. @ diferente → `account_mismatch`
(D), com o texto atualizado para "Entre com @x ou use Trocar @ aqui em Minhas
redes".

### 3.6 Custo

Conta própria conectada deixa de gastar os dois runs diários do
`instagram-scraper` de posts e a ingestão de 50 posts; passa a gastar um run de
perfil por dia (já existia) e um `fetchPost` por reel com áudio licenciado.
Meta: dentro da cota (o `official_insights` já para em 90% de uso).

## 4. LinkedIn: o que dá para ser oficial

### 4.1 O que existe

O app do LinkedIn tem *Sign In with LinkedIn using OpenID Connect* e *Share on
LinkedIn* (D). Isso dá:

| Dado | Oficial | Apify (`harvestapi/*`) |
|---|---|---|
| Identidade: `sub`, nome, foto, e-mail | sim (`/v2/userinfo`) | nome e foto |
| @ público (`in/handle`) | **não** | sim |
| Posts, texto, mídia, métricas | **não** (`r_member_social` é restrito a parceiros aprovados) | sim |
| Perfil (headline, sobre, experiência) | não | sim |
| Publicar | sim (`w_member_social`) | não |

Então, no LinkedIn, o **Apify continua sendo a fonte dos posts e do perfil**; a
conexão oficial identifica a pessoa (e confere o link, seção 5) e publica.
Não existe hoje "puxar tudo pela oficial" no LinkedIn, e o spec não finge que
existe. Se o Gabriel quiser buscar a aprovação do Community Management API
(leitura de posts e analytics do membro), é outro projeto (decisão aberta 4).

### 4.2 Como a pessoa entra (link + OAuth no mesmo cartão)

Opções consideradas:

- **A. Link antes, OAuth logo em seguida, no mesmo clique** (recomendada). O
  cartão pede o link; "Conectar LinkedIn" valida o link (core
  `detectProfile`), leva o handle no `state` assinado e vai ao OAuth. A conta
  própria só é criada **depois** do OAuth dar certo. Um formulário, um
  redirect.
- B. OAuth primeiro, link depois na volta: a pessoa vê o nome/foto do OIDC e
  depois cola o link. Exige guardar uma conexão sem conta (`account_id` hoje é
  `not null`) ou segurar o code na página de retorno; dois passos e uma
  migration para pouco ganho.
- C. Achar o perfil pelo nome do OIDC no Apify: busca por nome erra com nomes
  comuns e custa run; descartada.

Contrato (A):

- `POST /v1/connections/linkedin/start` aceita `{ returnTo?, profileUrl? }`.
  `prepareConnection(deps, ctx, platform, { profileUrl? })` passa a devolver
  `{ ownAccount, handle }`: sem conta own de LinkedIn, `profileUrl` é
  obrigatório (`own_account_required`, 409, sem ele; `invalid_handle`, 400, se
  não for um perfil do LinkedIn); com conta own, `profileUrl` ausente ou do
  mesmo handle, senão `own_exists` (409, "troque o perfil antes").
- O `state` (`packages/jobs/src/connections/oauth-state.ts`) ganha o campo
  opcional `h` (handle normalizado). Opcional e assinado: states em voo sem ele
  continuam válidos.
- `linkOwnAccountForConnection(deps, ctx, identity, { linkedinHandle? })`:
  LinkedIn com conta own → ela (como hoje); sem conta own e com
  `linkedinHandle` → `addAccount({ input: linkedinHandle, kind: 'own',
  displayName: identity.displayName })` (mesma pessoa own; ingestão de
  sempre); sem nenhum dos dois → `own_account_required`.
- A rota `complete` passa `state.h` adiante.

"Só acompanhar pelo link, sem publicar" é o `addAccount own` de hoje.

## 5. Cruzamento de dados

Interpretação (decisão aberta 3 para o Gabriel confirmar):

1. **Uma pessoa, duas redes.** As duas contas `own` ficam na mesma `creator`
   own (já é a regra do `addAccount own`; a conexão nunca cria outra pessoa).
   O cabeçalho de "Minhas redes" mostra essa pessoa.
2. **Nome e foto da pessoa** vêm, na ordem: nome dado à mão, `name` do
   Instagram oficial, nome do OIDC do LinkedIn, nome do perfil coletado. A
   regra atual (`nameCreatorFromProfile`: só troca quando o nome ainda é o @)
   ganha o nome oficial e o do OIDC (no `linkOwnAccountForConnection`).
3. **Conferência de identidade**, calculada no web com o que já é legível (sem
   migration): `sameName(a, b)` normaliza (sem acento, minúsculas, só letras e
   espaço), quebra em palavras de 3+ letras e diz que bate se houver ao menos
   uma em comum. Dois avisos, nenhum bloqueia:
   - LinkedIn: `platform_connection_public.display_name` (OIDC) × `account.display_name`
     (perfil do link coletado pelo Apify) → a faixa do cartão (2.2). É o que
     pega o link errado.
   - Entre redes: o nome da conta própria do Instagram × o do LinkedIn → no
     cabeçalho: "Seu Instagram é de *X* e seu LinkedIn de *Y*. São a mesma
     pessoa?" com "Sim" (some, `localStorage`) e "Trocar perfil".
4. **O que já cruza e continua cruzando:** guia de voz (B) por rede, os cards
   irmãos (`sibling_group_id`), `adapt_pipeline_card`, o brief semanal e o
   dashboard com "Todas" as redes da pessoa. Nada novo aqui.

## 6. Core, api, jobs e MCP

### 6.1 Core (`packages/core`)

- `actions/connections.ts`: `prepareConnection` e `linkOwnAccountForConnection`
  como na seção 4.2; mensagens com "Minhas redes".
- `mcp/format.ts` (`GUIDANCE`), `mcp/tools/{publishing,workspace,audience}.ts`,
  `actions/{publishing,audience}.ts`: "Conectar → Redes" e "/conectar/redes" →
  "Conexões → Minhas redes".
- `add_account` (MCP) com `kind: 'own'` continua (é o modo limitado); a
  descrição diz que a conexão oficial se faz no app, em Conexões → Minhas redes.
- Cada item de `get_workspace.me.profiles` ganha `source: 'official' |
  'apify'` (a fonte que `ownSourceFor` escolheria hoje: conexão ativa com o
  escopo básico no Instagram → `official`; LinkedIn é sempre `apify`), para o
  assistente explicar por que não há alcance numa conta limitada. Os testes que contam tools não mudam.

### 6.2 Api (`apps/api/src/routes/connections.ts`)

- `RETURN_PAGE = '/conexoes/retorno'`.
- `RETURN_TO = /^(\/conexoes|\/conectar\/redes|\/onboarding(\?passo=\d{1,2})?)$/`
  e `DEFAULT_RETURN_TO = '/conexoes'`. `/conectar/redes` fica aceito um ciclo
  (states em voo e web antigo); o redirect do web leva para `/conexoes`.
- `StartBody` ganha `profileUrl` (string, até 300).
- `COMPLETE_STATUS` ganha `invalid_handle: 400` e `own_exists: 409`.

### 6.3 Jobs (`packages/jobs`)

- `connections/own-source.ts` (3.3), uso em `collectAccount`,
  `refreshProfile` e `reanalyzePost`; `upsertPosts` com `source`.
- `oauth-state.ts`: campo `h` opcional.
- Textos de `publishing/{publish-due,publish-card}.ts` com "Minhas redes".
- Nenhuma fila, cron ou `job.kind` novo.

### 6.4 Integrations

- `official/instagram.ts` (bloco de F): `listMedia`, `IgMedia.likeCount` e
  `children`, `children{…}` nos campos.
- `official/instagram-source.ts` (novo).
- Fixtures em `fixtures/official/`: `ig-media-page-1.json` (com
  `paging.cursors.after`), `ig-media-page-2.json` (cruza o `since`),
  `ig-media-licensed-audio.json` (reel sem `media_url`), `ig-media-carousel.json`
  (com `children`).

## 7. Dados

Sem migration. Tudo cabe no que existe: `platform_connection` e a view de D,
`post_snapshot.source` e `post.official_metrics_at` de C2,
`account.platform_data`/`post.platform_data` para `source` e `ig_media_id`. O
`database.types.ts` não muda.

## 8. Onboarding

O passo 1 ("Conecte suas redes") passa a ser **os mesmos dois cartões** de
"Minhas redes" em versão compacta (`components/onboarding/StepNetworks.tsx`
usando `NetworkAccountCard` com `compact`): Instagram com **Conectar com
Instagram** (o botão "em breve" de hoje vira o principal) e o @ como link
secundário; LinkedIn com link + Conectar. O OAuth volta com
`returnTo=/onboarding?passo=1`; o passo lê o resultado (`useConnectionResult`)
e libera "Continuar" quando há ao menos uma conta própria (oficial ou
limitada), como hoje.

O passo de redes ("Suas redes", `StepConnections.tsx`) **sai**: a conexão já
aconteceu no passo 1, e repetir a pergunta depois é o problema que o Gabriel
apontou. G mergeia antes e entrega 6 passos (… 5 Redes, 6 Assistente) com a
constante `ONBOARDING_STEP` em `OnboardingShell.tsx`; F faz rebase no branch de
G e só remove o passo de redes. **Final: 5 passos** — 1 Conectar redes, 2
Inspiração, 3 Negócio, 4 Conteúdo, 5 Assistente. `CONNECT_NETWORKS_HREF` sai. `usePlatformConnections` continua (o
checklist usa).

## 9. Contratos com G e H (rodam em paralelo)

| Ponto | F faz | G/H |
|---|---|---|
| `app/onboarding/page.tsx` | troca o conteúdo do passo 1, tira o passo 7, renumera "Seu assistente" (`LAST_STEP`) | G mexe nos passos de negócio (3–6) e pode mudar a contagem. **Quem mergear depois renumera**; nenhum dos dois usa número de passo fora do `page.tsx` (por isso o checklist passa a apontar para `/conexoes*`) |
| `components/onboarding/StepOwnAccount.tsx` | vira o modo limitado (campo do @/link) dentro do `NetworkAccountCard`; o `StepNetworks` novo é do F | G não toca |
| `components/home/SetupChecklist.tsx` | só os dois `href` (1.4) | G/B: o resto |
| `BusinessForm`/`BusinessSections`/`StepBusiness` | não toca | G |
| `AppSidebar.tsx` / `MobileTopMenu.tsx` | tira `ConnectAssistantLink` do `FooterNav` (e o import de `Sparkles` se sobrar sem uso) | H soma o item dele em `MAIN_NAV`; F não toca `MAIN_NAV` |
| `apps/web/e2e/mobile.spec.ts` | troca a rota/título de Conexões se preciso | H soma o item novo; no rebase, soma por cima |
| Migrations | nenhuma (faixa `202610250001xx` reservada) | — |

## 10. Erros e casos de borda

| Caso | Comportamento |
|---|---|
| App da Meta em modo de desenvolvimento, pessoa não é testadora | o Instagram devolve erro no OAuth → `exchange_failed`/`access_denied`; o toast sugere "Acompanhar pelo @" |
| Conta pessoal no Instagram | `not_professional` (D), mesmo texto, com o link do modo limitado ao lado |
| Conexão cai (token vencido, app removido) | o próximo sync detecta, marca a conexão e coleta pelo Apify no mesmo run; o cartão mostra "Reconectar" e "seguimos pelo @" |
| Reconectou | o sync seguinte volta ao oficial; nada duplica (shortcode) |
| Troca de @ no Instagram com conexão ativa | a coleta oficial segue (é por id); o `refreshProfile` oficial vê o `username` novo no `/me`, atualiza `account.handle` antes de chamar o Apify (o trigger do catálogo religa o `social_profile`) e o enriquecimento já usa o @ novo |
| Reel com áudio licenciado | vídeo pelo Apify (`fetchPost`); sem ele, caminho atual de mídia ausente |
| Snapshot mais recente da faixa de um marco com a métrica nula (qualquer conta: `official_basic` sem views, curtidas ocultas, coleta parcial) | `post_growth`/`post_value_at_day` preferem, dentro da fonte preferida, o snapshot com a métrica do score (migration `20261025000101`); antes o marco ficava nulo (`metric_null`). Mudança de comportamento também para contas do Apify e LinkedIn |
| Post fixado/desafixado com a conta conectada | a API oficial não diz se o post está fixado: `is_pinned` congela no último valor do Apify (limitação aceita na revisão, 2026-10-23) |
| LinkedIn: link de outra pessoa | conecta (o OAuth é dela), aviso de nome no cartão com "Trocar perfil" |
| LinkedIn: cancelou o OAuth | nenhuma conta criada (só nasce no `complete`) |
| Superadmin no workspace do cliente | faixa atual; pode conectar e desconectar (D) |
| Link antigo `/conectar/redes?returnTo=/onboarding?passo=7` | 307 para `/conexoes?returnTo=…`; o OAuth volta para `/onboarding?passo=7`, que depois do F é "Seu assistente" (ou o que o merge com G definir); aceitável para um link de onboarding antigo |
| Ambiente sem chaves (dev local) | cartões caem no campo do @/link, como hoje |

## 11. Testes

Nada chama Meta, LinkedIn, Apify ou Gemini.

- **integrations:** `listMedia` pagina e para no `since`; `children` mapeado;
  `createInstagramOfficialSource` mapeia formatos, `external_id = shortcode`,
  `media_url` ausente vira `videoUrl` nulo, story/anúncio fora.
- **jobs:** conta own conectada → `collectAccount` não chama
  `platforms.instagram.fetchPosts` (spy) e grava snapshot `official` com views
  dos novos; reel sem `media_url` → um `fetchPost` do Apify; `auth` no meio →
  `reportConnectionFailure` e os posts vêm do Apify no mesmo run; `transient`
  lança; sem conexão → caminho de hoje (testes atuais verdes);
  `refreshProfile` junta oficial e Apify, não marca `not_found` com Apify nulo,
  troca o `handle` quando o `/me` mudou; `reanalyzePost` usa `ig_media_id`;
  state com e sem `h`.
- **core:** `prepareConnection` com `profileUrl` (válido, inválido, conta já
  existente com outro handle); `linkOwnAccountForConnection` cria a conta
  LinkedIn do `state.h` com o nome do OIDC na mesma pessoa; textos novos.
- **api:** `start` com `profileUrl`; `RETURN_TO` aceita `/conexoes` e
  `/conectar/redes`; callback redireciona a `/conexoes/retorno`; `complete`
  mapeia `invalid_handle`/`own_exists`.
- **web (vitest):** estados do `NetworkAccountCard` (tabelas de 2.2);
  `sameName`; abas ativas por rota; `useConnectionResult`.
- **web (E2E, stack local):** `/conectar` → `/conexoes/assistente`;
  `/conectar/redes?returnTo=…` → `/conexoes?returnTo=…`; abas navegam; "Minhas
  redes" mostra a conta do seed com selo "Limitado" e "Conectar com Instagram"
  (sem seguir o OAuth); Inspiração e Coletas com o conteúdo de hoje; onboarding
  passo 1 com o botão do Instagram e o link do @; `connections.spec`,
  `publishing.spec`, `mobile.spec` e `onboarding.spec` ajustados.

## 12. Rollout

1. Merge na `main` (a Vercel publica o web): o web novo funciona com a api
   antiga (api antiga devolve `returnTo=/conectar/redes`, que o redirect leva a
   `/conexoes`; o callback antigo manda a `/conectar/redes/retorno`, que ainda
   existe).
2. Gravar fixtures reais do Instagram oficial com a conta do Gabriel
   (`/me`, `/me/media` com reel de áudio licenciado e carrossel) e conferir os
   campos de 3.1 (bio, `caption`, `media_product_type`); ajustar o mapa se
   algum não vier.
3. `fly deploy --remote-only` da api (callback passa a mandar a
   `/conexoes/retorno`; `start` aceita `profileUrl`).
4. Conferir com a conta do Gabriel: no dia seguinte, `select source, count(*)
   from post_snapshot where captured_at > now() - interval '1 day' group by 1`
   da conta própria só tem `official`, e o console do Apify não mostra run de
   posts dela.
5. Depois de uma semana: tirar `/conectar/redes/retorno` do web e
   `/conectar/redes` do `RETURN_TO` da api; trocar os redirects para
   `permanent: true`.

## 13. Seção para o `CLAUDE.md`

```md
### Conexões unificada (F)

- `/conexoes` tem abas por rota (`layout.tsx`): Minhas redes (`/conexoes`),
  Inspiração (`/conexoes/inspiracao`), Assistente (`/conexoes/assistente`, o
  antigo `/conectar`) e Coletas (`/conexoes/coletas`); volta do OAuth em
  `/conexoes/retorno`. `/conectar` e `/conectar/redes` são redirects no
  `next.config.ts`. Não há mais CTA "Conectar assistente" na sidebar.
- A conta própria entra pela conexão oficial (um cartão por rede); o @/link é o
  "modo limitado" (sem conexão). LinkedIn: link + OAuth no mesmo clique (o
  handle vai no `state`, `h`); a conta só nasce no `complete`.
- Instagram conectado e ativo: `ownSourceFor` faz `collectAccount`,
  `refreshProfile` e `reanalyzePost` lerem o oficial (`listMedia`, views dos
  posts novos por insights); o Apify só enriquece (bio, link, categoria,
  catálogo, vídeo com áudio licenciado). Conexão caiu → Apify no mesmo run.
  LinkedIn: posts e perfil seguem no Apify; o oficial identifica e publica.
```

## Decisões do Gabriel, 2026-10-23

Aprovou o spec com todas as recomendações abaixo:

1. **Modo limitado fica**, como caminho secundário (link no cartão).
2. **"Conectar assistente" sai da sidebar.** A tela de apps conectados é
   `/conexoes/assistente` (H linka para lá).
3. **Cruzamento = a mesma `creator` own + os avisos de nome** da seção 5.
   Preencher o perfil de negócio pelas bios fica para depois.
4. **Não pedir o Community Management API** do LinkedIn agora.
5. **Coletas é a 4ª aba.**
6. **Onboarding enxuto, 5 passos** (seção 8), depois do merge de G.

## Decisões abertas (já respondidas acima)

1. **Manter o modo limitado (entrar pelo @/link sem conexão)?** Recomendo
   **manter, como link secundário**: o app da Meta está em modo de
   desenvolvimento (só testadores conectam até o App Review), conta pessoal não
   conecta, e o LinkedIn não tem leitura oficial. Tirar de vez trava todo
   cliente novo no onboarding até a Meta aprovar.
2. **CTA "Conectar assistente" na sidebar:** recomendo **tirar** (o pedido é
   não ter tela de conectar à parte; onboarding e checklist já cobram). Opção:
   mostrar só enquanto a pessoa não tem nenhum app conectado.
3. **O que é "cruzamento"?** Recomendo o da seção 5 agora (uma pessoa com as
   duas redes, nome/foto unificados, conferência de nome entre OIDC, perfil
   coletado e as duas redes). Fica para depois, se for isso que você quis
   dizer: preencher o perfil de negócio pelas bios (é de G) e comparar a mesma
   pauta nas duas redes.
4. **Pedir acesso ao Community Management API do LinkedIn** (ler posts e
   analytics oficialmente)? Recomendo **não agora**: exige empresa verificada e
   caso de uso aprovado, e o Apify cobre os posts. Reavaliar depois do App
   Review da Meta.
5. **Coletas como quarta aba** ou no fim de "Minhas redes"? Recomendo **aba**
   (mostra as coletas de inspiração também, e o indicador do shell tem para
   onde levar).
6. **Onboarding de 8 para 7 passos** (o passo "Suas redes" some porque o passo 1
   já conecta). Recomendo **sim**; o número final depende do merge com G.

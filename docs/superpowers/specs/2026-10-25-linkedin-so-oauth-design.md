# LinkedIn só com o botão (OAuth), sem colar o link

Data: 2026-10-25. Decisão do Gabriel: no LinkedIn, "Conectar" é um botão só, igual ao Instagram.

## Problema

O OIDC do LinkedIn (`openid profile email w_member_social`) devolve `sub`, nome, sobrenome, e-mail e
foto, mas **não** o endereço público do perfil (`vanityName`, `linkedin.com/in/<handle>`): esse campo
exige `r_basicprofile`, escopo de parceiro aprovado. A coleta de posts e perfil é pelo Apify
(`harvestapi/linkedin-profile-*`), que precisa do handle. Até aqui a tela pedia o link antes do OAuth.

## O que muda para a pessoa

1. Cartão do LinkedIn em Minhas redes (e no passo 1 do onboarding): só o botão **Conectar LinkedIn**.
2. OAuth → volta → "LinkedIn conectado". O cartão mostra a foto e o nome do OAuth.
3. Em segundo plano, sem tela de busca, o servidor acha o perfil e começa a coletar os posts; o cartão
   passa a mostrar a conta (seguidores, posts) como no Instagram.
4. Só se não achar com certeza: aviso discreto no cartão, **"É um destes?"**, com até 3 candidatos
   (foto, nome, cargo, cidade) e "Não sou nenhum desses → colar link".

## Dados (migration `20261027000200_linkedin_so_oauth.sql`, só soma)

`platform_connection`:

| Coluna | Tipo | Para quê |
|---|---|---|
| `account_id` | passa a aceitar nulo | conexão do LinkedIn antes de achar o perfil |
| `picture_url` | `text` | foto do OAuth (o cartão mostra enquanto não há conta) |
| `profile_status` | `text` check `searching`/`matched`/`needs_confirmation`, nulo | estado da busca do perfil |
| `profile_candidates` | `jsonb` | até 3 `{ handle, name, headline, location, photo }` quando `needs_confirmation` |

Grant de select das colunas novas para `authenticated`/`app_user`; a view `platform_connection_public`
ganha `picture_url`, `profile_status`, `profile_candidates`. Check: `account_id` nulo só com
`platform = 'linkedin'`.

## Fluxo

### `start`

`POST /v1/connections/linkedin/start` deixa de exigir `profileUrl` (continua aceitando, por um ciclo,
para web antigo em cache: se vier, segue o caminho de hoje). `prepareConnection` sem conta própria e
sem link devolve `handle: null` em vez de `own_account_required`.

### `complete`

- `ConnectionIdentity` ganha `pictureUrl` (o `pictureUrl` que `LinkedInOfficial.me()` já devolve; nulo no Instagram).
- `resolveAccount` pode devolver `{ accountId: null }` (só LinkedIn, sem conta própria e sem handle no
  state). Aí `completeConnection` grava a conexão com `account_id` nulo, `picture_url`,
  `profile_status = 'searching'`, `profile_candidates = null`, e enfileira `match_linkedin_profile`
  (`{ connectionId, companyId }`, `singletonKey` = conexão, sem linha em `job`).
- Com conta própria (ou handle no state), igual a hoje, com `profile_status = 'matched'`.

### Job `match_linkedin_profile` (`packages/jobs/src/connections/match-linkedin.ts`)

1. Lê a conexão; se não está `searching` ou já tem `account_id`, sai.
2. `deps.platforms.linkedin.searchProfiles({ firstName, lastName })` → Apify
   `harvestapi/linkedin-profile-search-by-name` (`profileScraperMode: 'Short'`, `maxPages: 1`,
   `strictSearch: true`, `maxItems: 10`). Nome e sobrenome vêm de `display_name` da conexão
   (primeira palavra / resto), já que o token não é usado de novo para isso.
3. **Foto:** `linkedinImageId(url)` = segmento depois de `/dms/image/(v2/)?` na URL do
   `media.licdn.com`. Candidato bate se o id da foto dele é igual ao da `picture_url`.
4. Exatamente um bateu → `deps.attachLinkedInProfile({ companyId, userId: connected_by, handle })`
   (o mesmo caso de uso do passo manual, abaixo). Se der `account_exists` (handle em Inspiração) ou
   `own_exists`, cai em `needs_confirmation`.
5. Senão (zero ou mais de um, Apify falhou, sem foto) → `needs_confirmation` com até 3 candidatos
   (os que bateram primeiro, depois a ordem do Apify).

### Caso de uso `attachLinkedInProfile` (`packages/core/src/actions/connections.ts`)

`attachLinkedInProfile(deps, ctx, { handle | profileUrl })`: normaliza com `detectProfile`; exige
conexão do LinkedIn da company sem conta (`not_found` se não há; `own_exists` se já tem conta);
`addAccount own` (mesma pessoa, `displayName` da conexão; enfileira `ingest_account`); liga pelo
`JobsPort.attachConnectionAccount({ companyId, platform: 'linkedin', accountId })` (privilegiado:
`account_id`, `profile_status = 'matched'`, `profile_candidates = null`).

- App: `POST /v1/connections/linkedin/profile { handle? , profileUrl? }` (JWT).
- Job: `JobDeps.attachLinkedInProfile`, ligado no `apps/api/src/server.ts` com
  `resolveRequestContext(userId = connected_by, company)` + o caso de uso, `origin 'automation'`,
  `origin_detail 'linkedin_match'`.
- MCP: fora (só o app confirma).

### Quem lê a conexão

- Publicação: segue exigindo a conta própria (o job de publicação leva o `accountId`). Enquanto o
  perfil não está ligado (`searching`, cerca de 1 min, ou `needs_confirmation`), publicar no LinkedIn
  dá `not_connected` com "confirme seu perfil do LinkedIn em Conexões → Minhas redes".
- `/v1/me` ganha `hasConnection` (alguma conexão ativa); a trava do onboarding no `AppShell` e o
  "já passou do onboarding" contam conta própria **ou** conexão ativa.
- `get_workspace.connections` traz `profile_status`.
- Desconectar uma conexão sem conta apaga a conexão (nada mais muda).

## Web

`NetworkAccountCard` (LinkedIn):

- Sem conta e sem conexão: só o botão "Conectar LinkedIn" (sai o campo do link; o modo limitado sem
  chaves continua igual).
- Conexão ativa sem conta: foto (`picture_url`) e nome da conexão, menu ⋮ com Desconectar;
  `searching` → linha "Lendo seus posts em instantes"; `needs_confirmation` → `Alert` "Não achamos
  seu perfil para ler os posts. É um destes?" com os candidatos (botão "Sou eu") e "colar link"
  (campo + Confirmar) → `POST /v1/connections/linkedin/profile`.
- Atualiza sozinho: `useNetworks` refaz a consulta a cada 5 s enquanto houver `searching`.

## Erros

| Caso | Resultado |
|---|---|
| Apify fora/erro/timeout | `needs_confirmation` sem candidatos (só "colar link") |
| Nome com uma palavra | sobrenome vazio, `strictSearch: false` |
| Handle escolhido já está em Inspiração | `account_exists` no `/profile`, mensagem no campo |
| Conexão desconectada durante o job | o job vê que não está `searching` e sai |

## Testes

- integrations: `searchProfiles` com fixture sintética (`fixtures/linkedin-search-by-name.json`, nomes
  de campo reais do actor); `linkedinImageId`.
- jobs: `completeConnection` LinkedIn sem conta grava `account_id` nulo; o job com foto que bate (chama
  `attachLinkedInProfile`), que não bate (3 candidatos), Apify falhando.
- core: `attachLinkedInProfile` (cria conta, liga, erros); `prepareConnection` sem link.
- api: `/start` sem `profileUrl`, `/profile`.
- web: cartão sem link, conexão sem conta, "É um destes?", trava do onboarding com conexão.
- Apify e LinkedIn nunca são chamados em teste.

## Deploy

1. `supabase db push` da migration (só soma; código antigo segue funcionando).
2. `fly deploy --remote-only` (api + workers: job novo).
3. Merge em `main` (Vercel: web e MCP).

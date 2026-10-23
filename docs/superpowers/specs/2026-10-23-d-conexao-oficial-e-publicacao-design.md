# D — Conexão oficial e publicação (Instagram e LinkedIn)

Data: 2026-10-23 · Status: desenho aprovado em conversa pelo Gabriel; spec
aguardando revisão · Roadmap: `2026-10-23-releitura-noe-roadmap-design.md`
(sub-projeto D, onda 1; C2 e E dependem dos contratos da seção 12).

## Por quê

Hoje o autor.ai lê a conta própria pelo Apify e para no card "pronto": a pessoa
baixa o roteiro, grava, abre o app da rede e publica na mão. O sistema do Noe
fecha o ciclo: a pessoa sobe a mídia no card e a plataforma publica no
horário. Para isso o autor.ai precisa (1) de uma conexão oficial com cada rede,
com token guardado com segurança, (2) de mídia anexada ao card e (3) de um
publicador que nunca publica duas vezes.

## Decisões (Gabriel, 2026-10-23, e as fechadas neste spec)

- **Instagram pela *Instagram API with Instagram Login*** (host
  `graph.instagram.com`, token de usuário do Instagram, sem Página do Facebook).
  Só contas profissionais (Business ou Creator). **LinkedIn por OAuth 2.0**
  (authorization code) com OpenID Connect + `w_member_social`, publicando pela
  Posts API versionada (`/rest/posts`).
- **Escopos pedidos de uma vez**, já pensando em C2 e E: Instagram
  `instagram_business_basic`, `instagram_business_content_publish`,
  `instagram_business_manage_insights`, `instagram_business_manage_comments`;
  LinkedIn `openid profile email w_member_social`. Quem conecta agora não
  precisa reconectar quando C2 e E chegarem.
- **Token só dentro de `packages/jobs`**: criptografado com AES-256-GCM no
  banco; nenhuma tool, rota ou tela vê o segredo; nunca vai para log, payload de
  fila ou mensagem de erro. Escrita da conexão só pela conexão privilegiada.
- **Uma conexão por company e rede**, ligada à conta `own` daquela rede.
  Instagram: casa pelo @ (ou cria a conta própria se não houver). LinkedIn: o
  OIDC não devolve o @ público, então **exige a conta própria cadastrada antes**.
- **Mídia no bucket privado `card-media`**, enviada pelo navegador direto ao
  Storage com URL assinada emitida pela api. Meta busca a mídia por URL pública
  assinada de 1 h; LinkedIn recebe os bytes enviados pelo worker.
- **Formatos aceitos na publicação (D):** Instagram `reel` (1 vídeo mp4/mov,
  capa JPEG opcional) e `carousel` (2–20 imagens JPEG; vídeo dentro de
  carrossel fica para depois). LinkedIn `text`, `image` (1–20 imagens JPEG/PNG;
  2+ vira multiImage), `video` (1 mp4) e `document` (1 PDF). Imagem que não é
  JPEG num card do Instagram é convertida para JPEG **no navegador** antes do
  upload; o servidor recusa outro tipo.
- **MCP não anexa mídia.** Lista a mídia do card e manda a pessoa subir pelo app
  (evita o worker buscar URL arbitrária, que é vetor de SSRF). Agendar, publicar
  e cancelar existem no MCP, sempre com confirmação na conversa.
- **Publicação é estado do worker:** as transições de `publish_status` passam
  só pelo `JobsPort` (conexão privilegiada, `update` condicional); o
  `app_user` não recebe grant nas colunas de publicação.
- **Atrasou mais de 6 h** (servidor fora do ar), o card agendado vira `failed`
  com `missed_schedule` em vez de sair fora de hora; a pessoa decide.
- **Limite do Instagram desenhado para 50 publicações por 24 h** (a doc de
  carrossel diz 50, a geral diz 100): conferimos o nosso contador e o
  `content_publishing_limit` antes de criar container.
- **Notificação só no app** (quadro, editor do card e `/conectar/redes`). Sem
  e-mail neste corte.

## 1. Visão do fluxo

```
Conectar:  web ──POST /start (JWT)──▶ api ──ticket assinado──▶ web
           web ──navega GET /authorize?ticket──▶ api (cookie nonce) ──302──▶ Instagram/LinkedIn
           rede ──302 GET /callback?code&state──▶ api ──completeConnection (jobs: troca, cifra, grava)──▶ 302 web /conectar/redes?resultado=ok

Mídia:     web ──POST /v1/pipeline/:id/media──▶ api ─core (app_user) insere card_media pending─▶ URL de upload assinada
           web ──PUT direto no Storage (card-media)──▶ web ──POST …/complete──▶ api confere tamanho/tipo ─▶ ready

Publicar:  web/MCP ──publish_now | schedule──▶ core valida ──JobsPort (privilegiado)──▶ card publishing|scheduled
           cron publish_due (5 min) ──▶ job publish_card (exclusivo por card) ──▶ rede ──▶ post + card published
```

## 2. Dados

Três migrations, todas só somam (código antigo segue funcionando depois do
`db push`):

- `20261024000400_conexoes.sql` — `platform_connection`, view
  `platform_connection_public`, grants e policies.
- `20261024000401_card_media.sql` — `card_media`, `card_media_trash`, trigger,
  bucket `card-media` e policy de leitura do Storage.
- `20261024000402_publicacao.sql` — enum `card_publish_status`, colunas de
  publicação no `pipeline_card`, `job.kind = 'publish_card'`.

`packages/db/src/schema/domain.ts` ganha as tabelas e colunas no bloco de D;
`apps/web/src/lib/database.types.ts` é regerado no fim.

### 2.1 `platform_connection`

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | `uuid` pk | `gen_random_uuid()` |
| `company_id` | `uuid` not null | FK company, cascade |
| `platform` | `public.platform` not null | `instagram`/`linkedin` |
| `account_id` | `uuid` not null | FK `(company_id, account_id)` → `account`, **cascade** (tirar a conta própria apaga a conexão e o token) |
| `external_user_id` | `text` not null | Instagram: `user_id` do `/me` (id da conta profissional, o `<IG_ID>` das chamadas); LinkedIn: `sub` do OIDC (`urn:li:person:{sub}`) |
| `app_scoped_user_id` | `text` | Instagram: `user_id` da troca do code (app-scoped; é o que chega no deauthorize/exclusão de dados). LinkedIn: nulo |
| `username` | `text` | @ do Instagram; nulo no LinkedIn |
| `display_name` | `text` | nome exibido |
| `scopes` | `text[]` not null | permissões concedidas de fato |
| `token_ciphertext` | `text` | `v1.<keyId>.<iv>.<ct>.<tag>` (base64url); nulo depois de desconectar |
| `token_key_id` | `text` | id da chave que cifrou (rotação) |
| `refresh_token_ciphertext` | `text` | só LinkedIn, se a rede devolver (parceiros aprovados) |
| `expires_at` | `timestamptz` | validade do token de acesso |
| `refresh_expires_at` | `timestamptz` | validade do refresh token do LinkedIn |
| `last_refreshed_at` | `timestamptz` | última renovação |
| `status` | `text` not null | check `active|expired|revoked|error` |
| `revoked_reason` | `text` | `user` (desconectou), `provider` (removeu o app na rede / deauthorize), `data_deletion` |
| `last_error` | `text` | texto curto, sem segredo |
| `last_error_at`, `revoked_at` | `timestamptz` | |
| `connected_by` | `uuid` | FK profile, set null |
| `connected_at` | `timestamptz` not null | última conexão bem-sucedida |
| `origin`, `origin_detail`, `created_by` | | como nas outras tabelas (origem `web`, detalhe `instagram_oauth`/`linkedin_oauth`) |
| `created_at`, `updated_at` | `timestamptz` | |

Constraints: `unique (company_id, platform)`, `unique (company_id, id)`; índice
`(status, expires_at)` para a rotina de renovação; índice
`(platform, app_scoped_user_id)` para o deauthorize. A mesma conta de rede pode
estar conectada em duas companies (mentoria: a company do cliente e a de
teste); não há unique global.

**Grants (o ponto de segurança):**

```sql
revoke all on public.platform_connection from anon, authenticated, app_user;
-- Só as colunas sem segredo; token_ciphertext, refresh_token_ciphertext e token_key_id ficam fora.
grant select (id, company_id, platform, account_id, external_user_id, username, display_name,
  scopes, expires_at, refresh_expires_at, last_refreshed_at, status, revoked_reason, last_error,
  last_error_at, revoked_at, connected_by, connected_at, created_at, updated_at)
  on public.platform_connection to authenticated, app_user;
alter table public.platform_connection enable row level security;
create policy platform_connection_select on public.platform_connection
  for select to authenticated, app_user
  using (company_id in (select public.current_company_ids()));
-- Sem insert/update/delete para ninguém além da conexão privilegiada (packages/jobs).
```

Um `select *` na tabela por `authenticated`/`app_user` dá `permission denied`
(privilégio por coluna): mesmo o token OAuth do MCP no PostgREST não chega ao
ciphertext. A tabela **não** entra na publicação `supabase_realtime` (o
Realtime não respeita privilégio por coluna).

### 2.2 View `platform_connection_public`

`create view public.platform_connection_public with (security_invoker = true)`,
`grant select ... to authenticated, app_user`. Colunas (contrato para B, C2, E e
o web):

| Coluna | Tipo | Origem |
|---|---|---|
| `id`, `company_id`, `platform`, `account_id` | | direto |
| `external_user_id`, `username`, `display_name`, `scopes` | | direto |
| `status` | `text` | `case when status = 'active' and expires_at <= now() then 'expired' else status end` (o web não espera a rotina) |
| `expires_at`, `last_refreshed_at`, `last_error`, `last_error_at` | | direto |
| `expiring_soon` | `boolean` | ativo e `expires_at < now() + interval '7 days'` |
| `can_publish` | `boolean` | ativo, não vencido, e escopo `instagram_business_content_publish` / `w_member_social` |
| `can_read_insights` | `boolean` | Instagram ativo com `instagram_business_manage_insights` (C2) |
| `can_manage_comments` | `boolean` | Instagram ativo com `instagram_business_manage_comments` (E) |
| `connected_by`, `connected_by_name` | | `connected_by` e `profile.name` (join; `profile` já é legível pelos membros) |
| `connected_at`, `updated_at` | | direto |

### 2.3 `card_media`

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | `uuid` pk | gerado pelo core antes do upload (entra no caminho) |
| `company_id` | `uuid` not null | |
| `card_id` | `uuid` not null | FK `(company_id, card_id)` → `pipeline_card`, cascade |
| `kind` | `public.card_media_kind` | enum `video|image|document` |
| `path` | `text` not null unique | `<company_id>/<card_id>/<id>.<ext>` no bucket `card-media` |
| `mime` | `text` not null | check em `video/mp4, video/quicktime, image/jpeg, image/png, application/pdf` |
| `bytes` | `bigint` not null | > 0 |
| `width`, `height` | `integer` | do navegador ou do renderizador (E) |
| `duration_seconds` | `numeric` | vídeo |
| `position` | `smallint` not null | ordem (0 = primeira); capa do reel = a imagem |
| `status` | `text` not null default `'pending'` | check `pending|ready` |
| `origin`, `origin_detail`, `created_by` | | `web` no upload, `automation` quando E renderiza |
| `created_at` | `timestamptz` | |

Índice `(card_id, position)`. Grants: `select` para `authenticated, app_user`;
`insert, delete` para `app_user`; `update (position, status, bytes, width,
height, duration_seconds)` para `app_user`. Policies no padrão da casa (select
`to authenticated, app_user`; escrita `to app_user` com `current_company_ids()` e
`created_by` nulo ou `current_profile_id()` no insert).

`card_media_trash (path text primary key, deleted_at timestamptz)`: sem grants
para ninguém; trigger `after delete on card_media` (`security definer`, `search_path`
fixo) insere o `path`. Assim o objeto do Storage sai mesmo quando a linha some
por cascade (card ou company apagados).

### 2.4 Bucket `card-media`

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('card-media', 'card-media', false, 314572800,
  array['video/mp4','video/quicktime','image/jpeg','image/png','application/pdf'])
on conflict (id) do nothing;

-- Leitura (pré-visualização no web com URL assinada pelo próprio usuário); escrita só service role.
create policy card_media_read on storage.objects for select to authenticated
  using (bucket_id = 'card-media'
    and (storage.foldername(name))[1] in (select c::text from public.current_company_ids() as c));
```

Privado, sem policy de escrita: só a service role (packages/jobs) assina uploads
e apaga. O web gera a URL de pré-visualização com `createSignedUrl` usando o JWT
(precisa da policy de select).

### 2.5 `pipeline_card` (publicação)

Enum `public.card_publish_status` = `none|scheduled|publishing|published|failed`.

| Coluna | Tipo | Nota |
|---|---|---|
| `publish_status` | `card_publish_status` not null default `'none'` | |
| `auto_publish` | `boolean` not null default false | true enquanto agendado |
| `publish_error` | `text` | texto para a pessoa |
| `publish_error_code` | `text` | `not_connected`, `connection_expired`, `not_publishable`, `media_rejected`, `container_error`, `container_expired`, `processing_timeout`, `rate_limited`, `missed_schedule`, `publish_unconfirmed`, `retries_exhausted`, `internal` |
| `external_container_id` | `text` | Instagram: container de topo (reel ou carrossel) |
| `publish_state` | `jsonb` not null default `'{}'` | checkpoints do worker (seção 6.3) |
| `publish_lease_until` | `timestamptz` | trava contra dois workers no mesmo card |
| `publish_job_id` | `uuid` | FK `(company_id, publish_job_id)` → `job`, set null |
| `publish_requested_by` | `uuid` | FK profile, set null; quem agendou ou mandou publicar |
| `publish_requested_at` | `timestamptz` | |
| `published_at` | `timestamptz` | |
| `published_external_id` | `text` | media id do Instagram ou URN do post do LinkedIn |
| `published_url` | `text` | permalink do Instagram; `https://www.linkedin.com/feed/update/<urn>/` |

Check `publish_status <> 'scheduled' or (auto_publish and planned_for is not null)`.
Índice parcial `(planned_for) where publish_status = 'scheduled'`. **Nenhum grant
de update** dessas colunas ao `app_user`. `published_post_id` (já existe) é o
link para o `post`. `job_kind_check` ganha `'publish_card'`.

### 2.6 Regras compartilhadas (`@repo/db/publishing`)

Código puro, exportado no subpath `@repo/db/publishing` (sem importar o
postgres.js), porque `core`, `jobs` e `web` precisam da mesma regra e nenhum dos
três importa o outro:

- `CARD_MEDIA_RULES: Record<Platform, Partial<Record<CardFormat, MediaRule>>>`
  com `MediaRule = { video: [min, max], image: [min, max], document: [min, max] }`
  e os limites: reel `video [1,1]`, `image [0,1]`; carousel `image [2,20]`;
  LinkedIn text `nenhuma`; image `image [1,20]`; video `video [1,1]`;
  document `document [1,1]`.
- `MEDIA_LIMITS`: vídeo ≤ 300 MB (`mp4`/`mov` no Instagram, só `mp4` no
  LinkedIn), Instagram reel 3–900 s; imagem ≤ 8 MB (Instagram só JPEG, LinkedIn
  JPEG/PNG); PDF ≤ 100 MB.
- `composePublishText(platform, format, content)`: reel/carousel/document/video →
  `caption`; LinkedIn text/image → `hook`, `body`, `cta` em parágrafos e
  `hashtags` com `#` no fim.
- `PUBLISH_TEXT_MAX`: Instagram 2 200 caracteres e no máximo 30 hashtags;
  LinkedIn 3 000.
- `checkPublishable(card, media, platform) → { ok: boolean; problems: string[]; warnings: string[] }`
  (problemas em PT: "o reel precisa de 1 vídeo", "legenda acima de 2 200
  caracteres"; avisos: "legenda vazia").

## 3. Segurança dos tokens

### 3.1 Cifra (`packages/jobs/src/connections/crypto.ts`)

- AES-256-GCM (`node:crypto`), IV aleatório de 12 bytes por cifra, tag de 16
  bytes. Formato `v1.<keyId>.<iv>.<ciphertext>.<tag>` em base64url; `keyId` =
  8 primeiros hex do SHA-256 da chave.
- **AAD** = `platform_connection:<company_id>:<platform>:<access|refresh>`: um
  ciphertext copiado para outra linha ou trocado entre access e refresh não
  decifra.
- `CONNECTION_ENCRYPTION_KEY` (32 bytes em base64; outro tamanho derruba a
  subida da api com mensagem clara). Opcional
  `CONNECTION_ENCRYPTION_KEY_PREVIOUS` só durante rotação.
- `configureConnectionKeys({ current, previous? })` é chamado uma vez no
  `server.ts` da api; sem ele, `getConnectionToken` lança
  `ConnectionKeyError('not_configured')`.
- **Rotação:** gerar a nova, pôr a antiga em `..._PREVIOUS`, a nova em
  `CONNECTION_ENCRYPTION_KEY`, deploy. A rotina `refresh_connections` recifra
  toda linha com `token_key_id` diferente do atual e loga só a contagem; quando
  o log disser `0 com chave antiga`, tirar a `_PREVIOUS` e deploy. Perder a
  chave = todas as conexões viram `error` (`decrypt_failed`) e a pessoa
  reconecta; nada mais se perde.

### 3.2 Estado do OAuth (anti-CSRF e anti-"conectar a conta errada")

- **Ticket** (resposta do `POST /start`): payload `{ v:1, kind:'ticket', p,
  c: companyId, u: userId, n: nonce (16 bytes), r: returnOrigin, exp: +120 s }`
  assinado com HMAC-SHA256 (chave HKDF da chave de cifra, `info = 'autor.ai
  oauth v1'`), base64url.
- `GET /authorize?ticket=` valida o ticket, grava cookie `autorai_oauth=<nonce>`
  (`HttpOnly`, `Secure` fora de localhost, `SameSite=Lax`, `Path=/v1/connections`,
  `Max-Age=600`) e redireciona com `state` = mesmo payload com `kind:'state'` e
  `exp: +600 s`.
- `GET /callback` exige assinatura válida, `exp` no futuro, plataforma igual à
  da rota **e** cookie igual ao `n` do state (comparação em tempo constante);
  apaga o cookie. Sem cookie = alguém mandou o link de autorização para outra
  pessoa → recusa (`state_invalid`). Depois confere de novo, com
  `resolveRequestContext`, que o usuário ainda tem acesso à company.
- `returnOrigin` vem do `Origin` do `POST /start` e só vale se estiver em
  `WEB_ORIGIN`; senão, a primeira origem de `WEB_ORIGIN`.

### 3.3 Regras

- O segredo existe em memória só dentro de funções de `packages/jobs`
  (`completeConnection`, `getConnectionToken`, handlers). A api chama essas
  funções, mas nenhuma devolve o token.
- Token nas chamadas à rede: Instagram por parâmetro `access_token` (como na
  doc), LinkedIn por `Authorization: Bearer`. `OfficialApiError` nunca guarda
  URL nem corpo da requisição; `redactSecrets(text)` tira `access_token=...`,
  `client_secret=...`, `code=...` e `Bearer ...` de qualquer texto que vá para
  log, `job.error`, `last_error` ou `publish_error`.
- Payload de fila só com ids. URL assinada de mídia não vai para o banco nem
  para log (só para a Meta).
- Auditoria: `job` (`origin`, `origin_detail`, `created_by`) de cada
  publicação; `admin_access_log` para o superadmin (middleware atual, toda
  rota não-GET); `connected_by`/`publish_requested_by` nas linhas.

## 4. Integrações (`packages/integrations/src/official/`)

Clientes HTTP com `fetch` injetável (`opts.fetch`) para teste; nunca chamados
em teste (fixtures em `packages/integrations/fixtures/official/`).

### 4.1 Erro comum

```ts
export type OfficialErrorKind = 'auth' | 'permission' | 'rate_limited' | 'invalid' | 'not_found' | 'transient'
export class OfficialApiError extends Error {
  readonly platform: 'instagram' | 'linkedin'
  readonly status: number            // HTTP
  readonly kind: OfficialErrorKind
  readonly code: string | null       // Instagram error.code / LinkedIn serviceErrorCode ou code
  readonly subcode: string | null    // Instagram error_subcode
  readonly userMessage: string | null // error_user_msg do Instagram / message do LinkedIn, já redigido
}
```

Mapa Instagram: `190` → `auth` (subcódigos `458`/`460` = removeu o app ou trocou
a senha, viram `revoked`; `463`/`467` = vencido, viram `expired`); `10`, `200`–`299`
→ `permission`; `4`, `17`, `32`, `613`, `9` e subcódigo `2207042` (limite de
publicação) → `rate_limited`; `100` e `2207xxx` de mídia → `invalid`; `1`, `2`,
HTTP 5xx e falha de rede → `transient`. LinkedIn: 401 → `auth`, 403 →
`permission`, 404 → `not_found`, 429 → `rate_limited`, 400/422 → `invalid`,
409/5xx/rede → `transient`.

### 4.2 Instagram

```ts
export const IG_GRAPH_VERSION = 'v24.0'
export const INSTAGRAM_SCOPES = ['instagram_business_basic', 'instagram_business_content_publish',
  'instagram_business_manage_insights', 'instagram_business_manage_comments'] as const
export const INSTAGRAM_PUBLISH_SCOPE = 'instagram_business_content_publish'

export type InstagramOAuth = {
  /** https://www.instagram.com/oauth/authorize?client_id&redirect_uri&response_type=code&scope&state&enable_fb_login=false */
  authorizeUrl(state: string): string
  /** POST https://api.instagram.com/oauth/access_token (tira o "#_" do code). */
  exchangeCode(code: string): Promise<{ shortLivedToken: string; appScopedUserId: string; permissions: string[] }>
  /** GET graph.instagram.com/access_token?grant_type=ig_exchange_token → 60 dias. */
  exchangeLongLived(shortLivedToken: string): Promise<{ accessToken: string; expiresIn: number }>
  /** GET graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token (token com 24 h+ e válido). */
  refresh(longLivedToken: string): Promise<{ accessToken: string; expiresIn: number }>
}
export function createInstagramOAuth(o: { appId: string; appSecret: string; redirectUri: string; fetch?: typeof fetch }): InstagramOAuth

export type IgIdentity = { userId: string; username: string; name: string | null;
  accountType: 'BUSINESS' | 'MEDIA_CREATOR' | 'PERSONAL' | string; profilePictureUrl: string | null }
export type IgContainerStatus = 'IN_PROGRESS' | 'FINISHED' | 'ERROR' | 'EXPIRED' | 'PUBLISHED'
export type IgContainerInput =
  | { kind: 'reel'; videoUrl: string; caption: string; coverUrl?: string; shareToFeed?: boolean }
  | { kind: 'carousel_image'; imageUrl: string }
  | { kind: 'carousel'; children: string[]; caption: string }
export type IgMedia = { id: string; shortcode: string; permalink: string; timestamp: Date; caption: string | null;
  mediaType: string; mediaProductType: string | null; thumbnailUrl: string | null; mediaUrl: string | null }

export type InstagramOfficial = {
  me(): Promise<IgIdentity>                         // GET /me?fields=user_id,username,name,account_type,profile_picture_url
  createContainer(igUserId: string, input: IgContainerInput): Promise<{ containerId: string }>  // POST /<IG_ID>/media
  getContainer(containerId: string): Promise<{ status: IgContainerStatus; detail: string | null }> // fields=status_code,status
  publishContainer(igUserId: string, containerId: string): Promise<{ mediaId: string }>          // POST /<IG_ID>/media_publish
  getMedia(mediaId: string): Promise<IgMedia>
  listRecentMedia(igUserId: string, limit: number): Promise<IgMedia[]>  // GET /<IG_ID>/media?fields=…
  getPublishingLimit(igUserId: string): Promise<{ used: number; total: number }> // content_publishing_limit?fields=quota_usage,config
  /** Chamada crua autenticada para C2 (insights) e E (comentários); mesmo mapa de erro. */
  request<T>(method: 'GET' | 'POST' | 'DELETE', path: string, params?: Record<string, string | number | boolean>): Promise<T>
}
export function createInstagramOfficial(token: string, opts?: { fetch?: typeof fetch; baseUrl?: string }): InstagramOfficial
```

Reel: `media_type=REELS`, `video_url`, `caption`, `share_to_feed=true`,
`cover_url` se houver capa. Carrossel: um container por imagem com
`is_carousel_item=true` e `image_url`; depois `media_type=CAROUSEL`,
`children=<ids separados por vírgula>`, `caption`. O carrossel é cortado na
proporção da primeira imagem (aviso no editor).

### 4.3 LinkedIn

```ts
export const LINKEDIN_API_VERSION = '202610'   // header LinkedIn-Version; revisar a cada 6 meses (a 202511 sai em 2026-11-16)
export const LINKEDIN_SCOPES = ['openid', 'profile', 'email', 'w_member_social'] as const

export type LinkedInOAuth = {
  /** https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id&redirect_uri&state&scope */
  authorizeUrl(state: string): string
  /** POST https://www.linkedin.com/oauth/v2/accessToken */
  exchangeCode(code: string): Promise<{ accessToken: string; expiresIn: number; scopes: string[];
    refreshToken: string | null; refreshTokenExpiresIn: number | null }>
  refresh(refreshToken: string): Promise<{ accessToken: string; expiresIn: number; refreshToken: string | null; refreshTokenExpiresIn: number | null }>
}
export function createLinkedInOAuth(o: { clientId: string; clientSecret: string; redirectUri: string; fetch?: typeof fetch }): LinkedInOAuth

export type LiIdentity = { sub: string; personUrn: string; name: string | null; email: string | null; pictureUrl: string | null }
export type UploadSource = { bytes: number; mime: string; open(range?: { start: number; end: number }): Promise<ReadableStream<Uint8Array>> }
export type LiAssetStatus = 'WAITING_UPLOAD' | 'PROCESSING' | 'AVAILABLE' | 'PROCESSING_FAILED'
export type LiPostInput = { authorUrn: string; commentary: string;
  content?: { media: { id: string; title?: string } } | { multiImage: { images: { id: string; altText?: string }[] } } }

export type LinkedInOfficial = {
  me(): Promise<LiIdentity>                                    // GET https://api.linkedin.com/v2/userinfo
  uploadImage(ownerUrn: string, file: UploadSource): Promise<{ urn: string }>    // /rest/images?action=initializeUpload + PUT
  uploadVideo(ownerUrn: string, file: UploadSource): Promise<{ urn: string }>    // /rest/videos initialize, PUT por parte (ETag), finalizeUpload
  uploadDocument(ownerUrn: string, file: UploadSource): Promise<{ urn: string }> // /rest/documents?action=initializeUpload + upload
  getAssetStatus(urn: string): Promise<LiAssetStatus>         // GET /rest/{images|videos|documents}/<urn codificada>
  createPost(input: LiPostInput): Promise<{ postUrn: string }> // POST /rest/posts → header x-restli-id
  request<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T>
}
export function createLinkedInOfficial(token: string, opts?: { fetch?: typeof fetch; baseUrl?: string }): LinkedInOfficial
```

`createPost` manda `visibility: 'PUBLIC'`, `distribution: { feedDistribution:
'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] }`,
`lifecycleState: 'PUBLISHED'`, `isReshareDisabledByAuthor: false`, headers
`LinkedIn-Version` e `X-Restli-Protocol-Version: 2.0.0`. `commentary` passa por
`escapeLittleText` (escapa `\ | { } @ [ ] ( ) < > * _ ~`; `#` fica, para virar
hashtag). Documento: título = título do card (corte em 200 caracteres).

**Risco conhecido:** a Posts API está documentada no produto Community
Management; a doc self-serve do *Share on LinkedIn* ainda mostra `/v2/ugcPosts`.
Na prática `/rest/posts` aceita `w_member_social` para post de membro, e é a
única que publica documento. O teste manual do passo 9.3 confirma; se a
`/rest/*` responder 403 para o app self-serve, `createPost` de text/image/video
cai para `/v2/ugcPosts` + `/v2/assets?action=registerUpload` e `document` fica
indisponível (o editor mostra o motivo). As duas rotas ficam implementadas
atrás de `LinkedInOfficial`, escolhidas por `opts.api: 'rest' | 'ugc'`
(padrão `rest`).

## 5. `packages/jobs`: conexões e mídia

### 5.1 Conexões (`src/connections/`)

```ts
export type ConnectionToken = {
  connectionId: string; companyId: string; accountId: string; platform: Platform
  externalUserId: string; username: string | null; scopes: string[]
  accessToken: string; expiresAt: Date | null
}
/** Token decifrado da conexão ativa da conta; null se não há conexão, se não está ativa ou se venceu (aí marca `expired`). */
export function getConnectionToken(sql: Sql, accountId: string, platform: Platform): Promise<ConnectionToken | null>
/** Chamada à rede falhou: `auth` vira expired/revoked (pelo subcódigo), o resto só grava last_error. Não lança. */
export function reportConnectionFailure(sql: Sql, connectionId: string, err: unknown): Promise<void>
export function configureConnectionKeys(k: { current: string; previous?: string }): void
export class ConnectionKeyError extends Error { readonly code: 'not_configured' | 'decrypt_failed' }

export type ConnectionIdentity = { platform: Platform; externalUserId: string; appScopedUserId: string | null;
  username: string | null; displayName: string | null; accountType: string | null }
export type ConnectionDeps = { sql: Sql; now: () => Date
  instagram?: { oauth: InstagramOAuth; client: (token: string) => InstagramOfficial }
  linkedin?: { oauth: LinkedInOAuth; client: (token: string) => LinkedInOfficial } }
export class ConnectionFlowError extends Error {
  readonly code: 'not_configured' | 'exchange_failed' | 'not_professional' | 'missing_scopes' }
/** Troca o code, busca a identidade, chama `resolveAccount` (regra do core, como o usuário), cifra e faz upsert em (company_id, platform). */
export function completeConnection(deps: ConnectionDeps, a: {
  platform: Platform; companyId: string; userId: string; code: string
  resolveAccount: (identity: ConnectionIdentity) => Promise<{ accountId: string }>
}): Promise<{ connectionId: string; accountId: string; username: string | null; displayName: string | null }>
export function disconnectConnection(sql: Sql, a: { companyId: string; platform: Platform; by: string | null;
  reason: 'user' | 'provider' | 'data_deletion' }): Promise<{ disconnected: boolean }>
export function signConnectionTicket / verifyConnectionTicket / signConnectionState / verifyConnectionState  // seção 3.2
```

`completeConnection` (Instagram): `exchangeCode` → `exchangeLongLived` →
`client(token).me()`; `accountType` fora de `BUSINESS`/`MEDIA_CREATOR` →
`not_professional`; sem `instagram_business_content_publish` nas
`permissions` → grava a conexão mesmo assim (`can_publish` falso na view) e o
web avisa "você desmarcou a permissão de publicar". LinkedIn: `exchangeCode` →
`me()` (userinfo); sem `w_member_social` → idem. Upsert zera `last_error`,
`revoked_*`, põe `status='active'`, `connected_by`, `connected_at`.

### 5.2 Mídia (`src/card-media.ts`)

```ts
export const CARD_MEDIA_BUCKET = 'card-media'
export const CARD_MEDIA_UPLOAD_TTL_SECONDS = 7200     // o Storage fixa 2 h para upload assinado
export const CARD_MEDIA_FETCH_TTL_SECONDS = 3600      // URL que a Meta busca
export type CardMediaStore = {
  createUploadUrl(path: string): Promise<{ url: string; token: string; expiresAt: Date }>
  createDownloadUrl(path: string, ttlSeconds: number): Promise<string>
  stat(path: string): Promise<{ bytes: number; mime: string } | null>
  open(path: string, range?: { start: number; end: number }): Promise<ReadableStream<Uint8Array>>
  put(path: string, bytes: Uint8Array, mime: string): Promise<void>
  remove(paths: string[]): Promise<void>
}
export function createCardMediaStore(o: { supabaseUrl: string; serviceRoleKey: string; fetch?: typeof fetch }): CardMediaStore
export function cardMediaPath(companyId: string, cardId: string, mediaId: string, mime: string): string
/** Para E: sobe os bytes e grava a linha já `ready` (conexão privilegiada). */
export function storeCardMedia(deps: { sql: Sql; cardMedia: CardMediaStore }, a: {
  companyId: string; cardId: string; kind: 'video' | 'image' | 'document'; mime: string; bytes: Uint8Array
  position: number; width?: number; height?: number; durationSeconds?: number
} & JobOrigin): Promise<{ mediaId: string; path: string }>
```

Implementação pela API REST do Storage com `fetch` (padrão do `avatars.ts`):
`POST /storage/v1/object/upload/sign/card-media/<path>`,
`POST /storage/v1/object/sign/card-media/<path>`, `HEAD`/`info` para o `stat`,
`DELETE /storage/v1/object/card-media` com `prefixes`.

### 5.3 `JobDeps` e `JobsPort`

`JobDeps` ganha `connections?: ConnectionDeps` e `cardMedia?: CardMediaStore`
(opcionais: sem eles `publish_card` falha com `not_configured` e as rotinas de
conexão não são agendadas). `Enqueue` ganha `opts.startAfterSeconds`.

`JobsPort` do core ganha (implementado em `createJobsPort`, conexão
privilegiada, `update` condicional; zero linhas → `PublishStateError`, que o
core traduz em `conflict`):

```ts
requestPublish(a: { companyId: string; cardId: string; accountId: string; force: boolean } & JobOrigin): Promise<{ jobId: string }>
  // status none|scheduled|failed → publishing; publish_job_id, requested_by/at; zera erro e, sem published_external_id, publish_state; cria job + envia publish_card
schedulePublish(a: { companyId: string; cardId: string; plannedFor: Date } & JobOrigin): Promise<void>
  // none|scheduled|failed → scheduled, auto_publish=true, planned_for, requested_by/at; zera erro
cancelPublish(a: { companyId: string; cardId: string }): Promise<void>
  // scheduled|failed → none, auto_publish=false, zera erro
disconnectPlatform(a: { companyId: string; platform: Platform } & JobOrigin): Promise<{ disconnected: boolean }>
```

O `force` só importa quando o último erro foi `publish_unconfirmed`: sem ele o
`requestPublish` recusa (seção 6.4).

## 6. Jobs: filas, rotinas e o publicador

### 6.1 Filas e crons (bloco de D em `queues.ts`, `config.ts`, `boss.ts`)

| Fila | Config | O que faz |
|---|---|---|
| `publish_card` | `policy: 'exclusive'`, `singletonKey = cardId`, retry 3 (60 s, backoff, máx. 15 min), `expireInSeconds 1800`, `heartbeatSeconds 60`, `deadLetter: 'job_failed'` | publica um card |
| `publish_due` | cron `*/5 * * * *` (`America/Sao_Paulo`) | enfileira os agendados vencidos |
| `refresh_connections` | cron `0 3 * * *` | renova tokens, marca vencidos, recifra na rotação |
| `card_media_cleanup` | cron `30 3 * * *` | apaga do Storage o `card_media_trash` e os `pending` com mais de 24 h |

`job_failed` (já existe) passa a reconhecer `cardId` no payload: esgotadas as
tentativas, `markPublishFailed(card, 'retries_exhausted', mensagem)` se o card
ainda está `publishing` com o mesmo `publish_job_id`. Os crons de D só são
agendados com `deps.connections` e `deps.cardMedia` presentes.

Constantes: `PUBLISH_DUE_CRON`, `REFRESH_CONNECTIONS_CRON`, `CARD_MEDIA_CLEANUP_CRON`,
`PUBLISH_MISSED_AFTER_HOURS = 6`, `PUBLISH_POLL_INTERVAL_SECONDS = 30`,
`PUBLISH_POLL_MAX_SECONDS = 600`, `PUBLISH_LEASE_SECONDS = 300`,
`IG_PUBLISH_LIMIT_PER_24H = 50`, `IG_REFRESH_BEFORE_DAYS = 15`,
`EXPIRING_SOON_DAYS = 7`, `LINKEDIN_SYNC_AFTER_PUBLISH_SECONDS = 1200`.

### 6.2 `publishDue`

Seleciona (privilegiado) até 50 cards `publish_status='scheduled' and
auto_publish and planned_for <= now()`, por `planned_for`. Para cada um, com
try/catch: atrasado mais de 6 h → `failed`/`missed_schedule` ("O horário
passou com o servidor fora do ar; publique agora ou reagende"); sem conta
própria da rede → `failed`/`not_connected`; senão a mesma transição do
`requestPublish` (`scheduled → publishing`) com origem `automation`,
`origin_detail='publish_due'` e `created_by = publish_requested_by`. Como a
transição é condicional e a fila é exclusiva por card, duas rodadas do cron
nunca geram dois jobs.

### 6.3 `publishCard(deps, { jobId, companyId, cardId })`

1. `startJob`. Carrega o card, a mídia `ready` (por `position`) e a conta
   própria. Card sumiu, ou não está `publishing` com `publish_job_id = jobId`
   (cancelado, outro job) → job `failed` com `superseded`, sem tocar o card.
2. **Lease:** `update … set publish_lease_until = now() + 300 s where id = $1
   and (publish_lease_until is null or publish_lease_until < now())`; sem linha
   → `throw` (retry). Renovado a cada consulta de status.
3. `getConnectionToken(sql, account.id, platform)`; `null` → falha definitiva
   `not_connected`/`connection_expired`.
4. `checkPublishable` (`@repo/db/publishing`) de novo; problema → falha
   definitiva `not_publishable` com a lista.
5. Publicador da rede (abaixo), que grava checkpoints em `publish_state` **numa
   transação própria logo depois de cada passo externo**.
6. Fecha: card `published`, `published_at`, `published_external_id`,
   `published_url`, `status='published'` (topo da coluna), `publish_lease_until`
   nulo; job `succeeded`.

**Falha definitiva** (sem retry): grava `publish_status='failed'`,
`publish_error_code`, `publish_error` (redigido), job `failed`, e retorna sem
lançar. **Falha transitória** (`transient`, `rate_limited` da API por minuto,
lease ocupado, mídia ainda processando): `throw` para o retry do pg-boss; os
checkpoints fazem o retry continuar de onde parou. Erro `auth` →
`reportConnectionFailure` + falha definitiva `connection_expired`.

**Instagram** (`publish_state = { v: 1, children?: {mediaId, containerId}[],
containerCreatedAt?, publishCalledAt?, mediaId? }`):

1. `mediaId` já gravado → pula para o post (passo 6).
2. Há `external_container_id` → `getContainer`:
   `FINISHED` → passo 5; `IN_PROGRESS` → passo 4; `ERROR` → falha
   `container_error` com o `status` da Meta; `EXPIRED` → limpa container e
   filhos e vai ao passo 3; `PUBLISHED` → **recupera** com
   `listRecentMedia(25)`: mídia com `timestamp >= containerCreatedAt - 1 min` e
   legenda igual (espaços normalizados) → grava `mediaId` e vai ao passo 6; não
   achou → falha `publish_unconfirmed`. Nunca chama `media_publish` de novo.
3. Sem container: se uma tentativa anterior chegou a `publishCalledAt` (container
   perdido), roda a mesma recuperação por legenda antes de tudo. Confere o
   limite: publicados pelo autor.ai na conta nas últimas 24 h e
   `getPublishingLimit`; `used >= min(total, 50)` → falha `rate_limited` ("limite
   de 50 publicações em 24 h; tente depois de HH:MM"). Gera URLs assinadas de
   1 h e cria os containers: carrossel, um filho por imagem (cada id gravado ao
   criar), depois o pai; reel, um container. Grava `external_container_id` e
   `containerCreatedAt` **antes** de consultar status.
4. Consulta o status a cada 30 s por até 10 min (renovando o lease). Estourou →
   `throw` (`still_processing`); o retry segue consultando o mesmo container.
5. Revalida a conexão (`status` ainda `active`: desconectou no meio → falha
   `not_connected` sem publicar). Grava `publishCalledAt`, chama
   `publishContainer`, grava `mediaId` e `published_external_id`.
6. `getMedia(mediaId)` → `upsertPosts` da conta própria com
   `external_id = shortcode` (o mesmo id que o Apify usa, então o sync seguinte
   atualiza a mesma linha, sem duplicar), `url = permalink`, `posted_at`,
   legenda, formato do card e `platform_data.ig_media_id`; liga
   `published_post_id`. Enfileira `analyze_post` com `jobId: null` e a mídia
   original (URLs assinadas de 1 h do `card-media`): a análise usa o arquivo
   que a pessoa subiu.

**LinkedIn** (`publish_state = { v: 1, assets?: {mediaId, urn}[], postCalledAt?,
postUrn? }`):

1. `postUrn` gravado → fecha.
2. Para cada mídia sem `urn`: `upload*` com `UploadSource` lido do
   `card-media` (`open` com range para as partes do vídeo); grava a `urn` ao
   terminar cada uma. Vídeo e documento: `getAssetStatus` a cada 30 s até
   `AVAILABLE` (10 min, depois `throw`); `PROCESSING_FAILED` → falha
   `media_rejected`.
3. `postCalledAt` gravado e sem `postUrn` → falha `publish_unconfirmed` ("Não
   deu para confirmar se o post saiu; confira no seu perfil antes de tentar de
   novo"). Sem `r_member_social` não há como listar os posts da pessoa, então
   nunca repostamos sozinhos.
4. Grava `postCalledAt`, `createPost` (text: só `commentary`; image: `media`
   com 1 imagem ou `multiImage` com 2+; video/document: `media` com título),
   grava `postUrn`.
5. Fecha com `published_url = https://www.linkedin.com/feed/update/<urn>/` e
   enfileira `sync_account` da conta própria com `startAfterSeconds = 1200`.
   O post não é criado na hora: o id do Apify (atividade) é outro número que o
   URN do post. No `upsertPosts` de conta `own`, `linkPublishedCards` liga ao
   card `published` sem `published_post_id` da mesma rede o post com
   `posted_at` entre `published_at - 10 min` e `+ 60 min` e os primeiros 200
   caracteres da legenda iguais (espaços normalizados).

### 6.4 Nunca publicar duas vezes (resumo das garantias)

- Fila exclusiva por card + transição condicional de status + dono do job
  (`publish_job_id`) + lease no card: dois workers não publicam o mesmo card.
- Checkpoint gravado antes e depois de cada chamada que cria algo na rede.
- Instagram: container `PUBLISHED` ou tentativa com `publishCalledAt` sem
  `mediaId` → recupera pela lista de mídias recentes; não achou →
  `publish_unconfirmed`.
- LinkedIn: chamada de post feita sem resposta → `publish_unconfirmed`.
- `publish_unconfirmed` só sai de "falhou" com `force: true` (web: caixa
  "Conferi e o post não saiu"; MCP: argumento `force`, descrito como "só depois
  de a pessoa confirmar que conferiu"). "Tentar de novo" com `force` limpa o
  `publish_state`.

### 6.5 `refreshConnections`

- Instagram `active` com `expires_at < now() + 15 dias` e `last_refreshed_at`
  (ou `connected_at`) há mais de 24 h → `oauth.refresh`; sucesso grava novo
  ciphertext, `expires_at`, `last_refreshed_at`; erro `auth` → `expired`/`revoked`;
  outro erro → `last_error` (tenta amanhã).
- LinkedIn com `refresh_token` válido e `expires_at < now() + 15 dias` →
  `oauth.refresh`. Sem refresh token, nada a fazer: a view marca
  `expiring_soon` e o web pede para reconectar.
- `active` com `expires_at <= now()` → `expired`.
- Recifra linhas com `token_key_id` antigo (seção 3.1).
- Log: contagens por plataforma e resultado; nunca token.

### 6.6 `cleanupCardMedia`

Apaga do Storage os `path` do `card_media_trash` (em lotes de 100) e depois as
linhas da lixeira; apaga linhas `pending` com mais de 24 h (o trigger joga o
objeto, se houver, na lixeira da rodada seguinte).

## 7. Core (`packages/core`)

Novos códigos de `ActionError` (com status HTTP e `GUIDANCE` do MCP):
`not_connected` (409; "Conecte a rede em Conectar → Redes no app"),
`not_publishable` (400; `detail` com os problemas), `account_mismatch` (409),
`own_account_required` (409). `ActionDeps` ganha `media?: CardMediaPort`
(`Pick<CardMediaStore, 'createUploadUrl' | 'stat' | 'remove'>`); sem ele as
ações de mídia dão `not_configured`.

### 7.1 Conexões (`actions/connections.ts`)

- `prepareConnection(deps, ctx, platform) → { ownAccount: { id, handle } | null }`:
  LinkedIn sem conta própria → `own_account_required`. Lê como o usuário.
- `linkOwnAccountForConnection(deps, ctx, identity) → { accountId }` (é o
  `resolveAccount` que a api passa ao `completeConnection`): Instagram com conta
  própria de mesmo @ (minúsculo) → ela; com outro @ → `account_mismatch`
  ("Sua conta própria no Instagram é @x e você entrou como @y. Entre com @x ou
  troque a conta própria em Conexões"); sem conta própria → `addAccount(deps,
  ctx, { input: username, kind: 'own' })` (cria creator `own` se preciso e
  enfileira a ingestão de sempre). LinkedIn → a conta própria (o nome entra na
  tela para a pessoa conferir).
- `disconnectPlatform(deps, ctx, platform) → { disconnected, scheduledCards }`:
  conta quantos cards da rede estão `scheduled` (para o aviso) e chama o port.

### 7.2 Mídia (`actions/card-media.ts`)

- `createCardMediaUpload(deps, ctx, cardId, { kind, mime, bytes, width?, height?, durationSeconds? })
  → { media: CardMediaRow; upload: { url, token, path, expiresAt } }`: trava o
  card; `publishing`/`published` → `conflict`; tipo, tamanho e quantidade pelas
  `CARD_MEDIA_RULES`/`MEDIA_LIMITS` do formato atual (`invalid_body` com o
  motivo); insere `pending` com `position` = fim; pede a URL ao port.
- `completeCardMediaUpload(deps, ctx, cardId, mediaId)`: `stat`; objeto ausente
  → `not_found`; `bytes`/`mime` diferentes do declarado ou fora do limite →
  apaga linha e objeto e `invalid_body`; senão `ready`.
- `deleteCardMedia(deps, ctx, cardId, mediaId)`: bloqueado em `publishing`;
  apaga a linha (o trigger cuida do objeto; o core ainda tenta `remove` na hora).
- `reorderCardMedia(deps, ctx, cardId, mediaIds: string[])`: lista tem de ser
  exatamente a mídia do card.

### 7.3 Publicação (`actions/publishing.ts`)

- `schedulePublication(deps, ctx, cardId, { plannedFor? })`: usa o
  `plannedFor` dado (ISO, mesma validação do card) ou o `planned_for` do card;
  sem nenhum → `invalid_body`. Precisa ser ≥ agora + 2 min e ≤ agora + 90 dias.
  Confere conexão (`platform_connection_public.can_publish`) → `not_connected`;
  `checkPublishable` → `not_publishable`. Devolve `{ card, warnings }` (ex.:
  "o token do LinkedIn vence em 12/11, antes do horário: reconecte até lá").
- `publishNow(deps, ctx, cardId, { force? })`: mesmas validações, chama
  `requestPublish`; devolve `{ card, jobId }`.
- `cancelPublication(deps, ctx, cardId)`: `scheduled`/`failed` → `none`;
  `publishing` → `conflict` ("já está publicando"); `published` → `conflict`.
- `updatePipelineCard` e `deletePipelineCard` passam a recusar (`conflict`) com
  o card `publishing`; tirar a data (`plannedFor: null`) de um card
  `scheduled` → `invalid_body` ("cancele o agendamento antes"); trocar
  `platform` com mídia anexada → `conflict` ("tire a mídia antes"). `adaptPipelineCard`
  não copia mídia (publicação nativa por rede).

### 7.4 MCP (`mcp/tools/publishing.ts`, no bloco de D da lista `TOOLS`)

`ToolAnnotations` ganha `openWorldHint`. Constante nova em `format.ts`:
`CONFIRM_PUBLISH = 'Publica na rede social da pessoa, em nome dela e à vista de
todos: antes de chamar, mostre rede, conta, formato, legenda, mídia e horário e
só chame depois que ela confirmar na conversa.'`

| Tool | Entrada | Saída | Anotações |
|---|---|---|---|
| `list_card_media` | `card_id` | `{ card_id, items: [{ id, kind, mime, bytes, width, height, duration_seconds, position, status }], rules: string, publishable: { ok, problems, warnings } }` | `readOnlyHint` |
| `schedule_publication` | `card_id`, `planned_for?` (ISO com fuso) | `{ card_id, publish_status, planned_for, warnings[] }` | `openWorldHint`, `idempotentHint`; descrição com `CONFIRM_PUBLISH` |
| `publish_now` | `card_id`, `force?` | `{ card_id, publish_status, job_id }` (siga com `get_job`) | `destructiveHint`, `openWorldHint` (faz o cliente pedir confirmação); `CONFIRM_PUBLISH` |
| `cancel_publication` | `card_id` | `{ card_id, publish_status }` | `idempotentHint` |

`list_card_media` sem mídia diz "Peça à pessoa para subir os arquivos no app,
no editor do card (seção Mídia)". `get_pipeline_card` e `list_pipeline` ganham
`publish: { status, auto_publish, planned_for, error_code, error, published_at,
published_url }` e `media_count`; `list_pipeline` aceita filtro
`publish_status`. `get_workspace` ganha `connections: [{ platform, status,
username, can_publish, expires_at, expiring_soon }]`. O playbook
`planejar_semana` (em `prompts.ts`, bloco de D) termina oferecendo
`schedule_publication` para os cards com mídia, um por vez e com confirmação.
Testes que contam tools (`apps/mcp/test/protocol.test.ts`,
`packages/core/test/mcp/*`) somam 4.

## 8. API (`apps/api`)

Env nova (`env.ts`), todas opcionais: `META_APP_ID`, `META_APP_SECRET`,
`META_REDIRECT_URI`, `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`,
`LINKEDIN_REDIRECT_URI`, `CONNECTION_ENCRYPTION_KEY`,
`CONNECTION_ENCRYPTION_KEY_PREVIOUS`. Uma rede está configurada quando as três
dela **e** a chave existem. Mídia exige `SUPABASE_SERVICE_ROLE_KEY` (já
obrigatória com workers). O `server.ts` chama `configureConnectionKeys`, monta
`ConnectionDeps` e `CardMediaStore` e os passa para `createApp` e para o
`JobDeps`.

Rotas (`routes/connections.ts` e `routes/card-media.ts`, montadas em `/v1`):

| Rota | Auth | O que faz |
|---|---|---|
| `GET /v1/connections/availability` | JWT | `{ instagram: boolean, linkedin: boolean, media: boolean }` |
| `POST /v1/connections/:platform/start` | JWT + company | corpo `{ returnTo? }` (`/conectar/redes` padrão ou `/onboarding`); `prepareConnection`; 201 `{ authorizeUrl: '<api>/v1/connections/:platform/authorize?ticket=…' }`; não configurado → 503 |
| `GET /v1/connections/:platform/authorize?ticket=` | ticket | cookie + 302 para a rede (seção 3.2) |
| `GET /v1/connections/:platform/callback?code&state` | state + cookie | `completeConnection` com `resolveAccount` = `linkOwnAccountForConnection` sob o `RequestContext` do usuário do state (origem `web`, `origin_detail` `instagram_oauth`); 302 para `<returnOrigin>/conectar/redes?rede=<p>&resultado=ok` ou `resultado=erro&motivo=<código>` |
| `DELETE /v1/connections/:platform` | JWT + company | `disconnectPlatform`; 200 `{ disconnected, scheduledCards }` |
| `POST /v1/connections/instagram/deauthorize` | `signed_request` (HMAC-SHA256 com `META_APP_SECRET`) | desconecta todas as conexões com aquele `app_scoped_user_id` (`reason: 'provider'`); 200 |
| `POST /v1/connections/instagram/data-deletion` | `signed_request` | idem com `reason: 'data_deletion'` + apaga `username`/`display_name`; 200 `{ url: '<web>/conectar/redes', confirmation_code }` |
| `POST /v1/pipeline/:id/media` | JWT + company | `createCardMediaUpload` (201) |
| `POST /v1/pipeline/:id/media/:mediaId/complete` | JWT + company | `completeCardMediaUpload` |
| `PATCH /v1/pipeline/:id/media/order` | JWT + company | `reorderCardMedia` |
| `DELETE /v1/pipeline/:id/media/:mediaId` | JWT + company | `deleteCardMedia` (204) |
| `POST /v1/pipeline/:id/publish` | JWT + company | `publishNow` (202), corpo `{ force? }` |
| `POST /v1/pipeline/:id/schedule` | JWT + company | `schedulePublication`, corpo `{ plannedFor? }` |
| `DELETE /v1/pipeline/:id/schedule` | JWT + company | `cancelPublication` |

O `except` do `app.ts` passa a liberar, além do health, `authorize`, `callback`,
`deauthorize` e `data-deletion` (não levam JWT). Erros do callback viram
`motivo`: `access_denied` (a pessoa cancelou), `state_invalid`, `forbidden`,
`exchange_failed`, `not_professional`, `account_mismatch`,
`own_account_required`, `not_configured`, `internal`. O `code` e o `state`
nunca vão para log.

## 9. Web (`apps/web`)

### 9.1 `/conectar/redes`

`/conectar` ganha abas "Assistente" (a página atual) e "Redes"
(`app/(app)/conectar/redes/page.tsx`). Lê `platform_connection_public` pela
company do workspace (filtro por `company_id`) e
`/v1/connections/availability`. Um cartão por rede:

| Estado | Mostra | Ações |
|---|---|---|
| Indisponível (servidor sem chaves) | "Conexão com o Instagram indisponível neste ambiente" | — |
| LinkedIn sem conta própria | "Cadastre seu perfil do LinkedIn em Conexões antes" | link para `/conexoes` |
| Não conectado | o que a conexão libera (publicar no horário; no Instagram, métricas e comentários depois) | "Conectar Instagram" / "Conectar LinkedIn" |
| Conectado | @ ou nome, foto da conta própria, "Conectado por Fulano em 23/10", "Vale até 22/12", permissões (publicar, métricas, comentários) com ✓/✗ | "Reconectar", "Desconectar" |
| Vence em breve (`expiring_soon`) | faixa âmbar "Reconecte até 22/12 para não perder os agendamentos" | "Reconectar" |
| Vencido / revogado / erro | faixa vermelha com `last_error` em texto humano e quantos agendados vão falhar | "Reconectar" |

Conectar: `POST /start` e `window.location.assign(authorizeUrl)`. A volta com
`?resultado=` mostra toast (sucesso ou motivo traduzido) e limpa a query.
Desconectar abre confirmação: "N cards agendados no Instagram vão falhar no
horário. O token é apagado do autor.ai; para tirar o acesso também do lado do
Instagram, vá em Configurações → Apps e sites". Superadmin atuando em outra
company vê a faixa "Você está no workspace de X: a conexão fica neste workspace
e usa a conta em que você entrar na rede" e pode conectar e desconectar (tudo
registrado no `admin_access_log`).

### 9.2 Editor do card (`CardEditor.tsx`)

- **Seção "Mídia"** (abaixo da legenda): área de soltar/selecionar com o que o
  formato pede ("Reel: 1 vídeo mp4 ou mov até 300 MB, 3 s a 15 min; capa JPEG
  opcional"), miniaturas (URL assinada de 10 min gerada com o JWT), barra de
  progresso por arquivo, reordenar (arrastar e setas acessíveis), apagar. O
  navegador lê largura, altura e duração; num card do Instagram converte
  PNG/WebP para JPEG (canvas, qualidade 0.92) antes de pedir o upload. Erros
  do `complete` aparecem no arquivo. Bloqueada em `publishing`/`published`.
- **Bloco "Publicação"** (junto de "Publicar em"): selo do `publish_status`;
  lista de pendências do `checkPublishable` (rede não conectada → link para
  `/conectar/redes`); botões "Publicar agora" e "Agendar para <data>" (pede a
  data se vazia), ambos com diálogo de confirmação mostrando rede, @, formato,
  primeiras linhas da legenda, nº de mídias e horário; "Cancelar agendamento"
  quando `scheduled`; "Tentar de novo" quando `failed` (com a caixa "Conferi e
  o post não saiu" se `publish_unconfirmed`); `publishing` mostra "Publicando…"
  e trava os campos; `published` mostra "Publicado em 23/10 18:00" e "Ver na
  rede" (`published_url`). O editor acompanha pelo Realtime do `job`
  (`publish_job_id`) e refaz a leitura do card ao mudar.
- Depois de agendar/publicar o editor recarrega o card antes de voltar ao
  autosave (o `updated_at` mudou; evita `conflict` falso).

### 9.3 Quadro do pipeline

Card com relógio e data quando `scheduled`, spinner em `publishing`, ponto
vermelho e "Falhou" em `failed` (tooltip com o erro), ícone da rede em
`published`. O filtro ganha "Agendados" e "Com falha".

## 10. Testes

Nada chama Meta, LinkedIn, Apify, Gemini ou o Storage da nuvem.

- **`packages/integrations`** (fixtures sintéticas com os nomes de campo da
  doc, em `fixtures/official/`): `ig-oauth-token.json`, `ig-long-lived.json`,
  `ig-me.json`, `ig-container.json`, `ig-container-status-{in-progress,finished,error,expired,published}.json`,
  `ig-media-publish.json`, `ig-media.json`, `ig-media-list.json`,
  `ig-publishing-limit.json`, `ig-error-190-463.json`, `ig-error-2207042.json`,
  `li-token.json`, `li-userinfo.json`, `li-images-init.json`,
  `li-videos-init.json`, `li-documents-init.json`, `li-asset-status.json`,
  `li-error-401.json`. Fetch falso confere método, URL, parâmetros e headers
  (`LinkedIn-Version`, protocolo 2.0.0); mapa de erros; `authorizeUrl` com os
  escopos; `#_` tirado do code; `escapeLittleText`; nenhum `OfficialApiError`
  contém o token (asserção com o token da fixture).
- **Cifra (unit, `packages/jobs`):** ida e volta; duas cifras do mesmo texto
  diferem (IV); AAD diferente falha; tag, IV ou ciphertext adulterados falham;
  chave anterior decifra e a recifra usa a atual; `keyId` desconhecido falha;
  chave com tamanho errado é recusada; ticket/state: válido, vencido,
  assinatura trocada, plataforma trocada, `kind` trocado (ticket usado como
  state), nonce diferente do cookie.
- **Banco (`packages/db`, stack local):** `authenticated` e `app_user` não leem
  `token_ciphertext` (permission denied) nem inserem/atualizam
  `platform_connection`; a view só mostra a company do usuário e calcula
  `status`/`expiring_soon`/`can_publish`; `card_media` com RLS entre companies;
  `app_user` não atualiza `publish_status`; o trigger enche a lixeira no
  cascade; policy do Storage (objeto de outra company não aparece).
- **`packages/jobs`** com `fakeInstagramOfficial`/`fakeLinkedInOfficial`
  (gravam as chamadas) e `fakeCardMediaStore`: reel e carrossel felizes (post
  com `external_id = shortcode`, `analyze_post` enfileirado com as URLs
  assinadas); `IN_PROGRESS` → `FINISHED`; `EXPIRED` recria; `ERROR` falha;
  crash depois do `publishCalledAt` com container `PUBLISHED` → recupera pela
  lista e **`publishContainer` é chamado uma vez só**; não achou →
  `publish_unconfirmed`; limite atingido → `rate_limited` sem criar container;
  erro 190 → conexão `expired` e card `connection_expired`; card cancelado na
  fila → `superseded`; lease ocupado → retry; desconectou antes do publish →
  não publica; LinkedIn text/image/multiImage/video (partes e ETags)/document;
  LinkedIn chamada sem resposta → `publish_unconfirmed`; `linkPublishedCards`
  liga pelo texto e janela; `publishDue` (só vencidos, atraso > 6 h,
  sem conta, duas rodadas não duplicam); `refreshConnections` (janela, sucesso,
  `auth`, transitório, vencidos, recifra); `cleanupCardMedia`;
  `completeConnection` (Instagram cria/casa conta, `not_professional`, escopo
  faltando; LinkedIn exige conta); `job_failed` com `cardId`.
- **`packages/core`:** regras de mídia por formato, `complete` com tamanho
  diferente, bloqueios em `publishing`, transições e `conflict`, `force`,
  `account_mismatch`, `own_account_required`, superadmin, tools novas
  (entrada, saída, erros sem `structuredContent`) e contagem de tools.
- **`apps/api`:** `start` sem JWT 401 e não configurado 503; `authorize` grava
  cookie e redireciona; `callback` sem cookie, state vencido ou de outra
  plataforma → `state_invalid`; caminho feliz com deps falsas → 302 `ok`;
  `account_mismatch` → 302 com motivo; `access_denied`; `signed_request`
  inválido 400 e válido revoga; rotas de mídia e publicação mapeiam erros;
  nenhum log contém `code`/token (spy no `console`).
- **`apps/web`:** vitest dos estados do cartão de rede e do bloco de
  publicação (api e Supabase mockados); E2E na stack local: `/conectar/redes`
  mostra "Conectar" (sem seguir o OAuth), upload de imagem num card
  (Storage local) aparece como miniatura, "Agendar" deixa o card "Agendado"
  (sem workers fica assim).

## 11. Casos de borda

- **Token vence com card agendado:** a rotina renova o Instagram 15 dias antes;
  se não deu, a view mostra vencido e o web avisa quantos agendados vão falhar.
  No horário, `not_connected`/`connection_expired`; reconectar e "Tentar de
  novo". Agendar para depois do vencimento de um token sem refresh (LinkedIn)
  gera aviso no `schedule`.
- **Container `EXPIRED` (24 h):** recriado na tentativa seguinte (nunca foi
  publicado). Vídeo que demora mais que os 3 retries → `processing_timeout`.
- **Meta não conseguiu baixar a mídia** (URL assinada vencida, arquivo fora do
  padrão) → `ERROR` com o texto da Meta em `publish_error`; "Tentar de novo"
  gera URLs novas.
- **Conta errada no OAuth:** `account_mismatch` explica o @ certo; `force_reauth`
  não é usado (a pessoa troca de conta na tela do Instagram).
- **Troca de @ no Instagram:** a conexão continua (é por id); o card publica; a
  próxima reconexão casa pelo @ novo só depois de a pessoa atualizar a conta
  própria em Conexões.
- **Conta pessoal no Instagram:** `not_professional` com o passo a passo para
  virar conta profissional.
- **Documento do LinkedIn:** o conteúdo do card (slides em texto) não vira PDF
  em D; a pessoa sobe o PDF (até 100 MB; a rede aceita até 300 páginas) e o
  título do documento é o título do card. E pode gerar o PDF depois pelo
  `storeCardMedia`.
- **Formato trocado depois da mídia:** permitido; o `checkPublishable` aponta o
  que sobra ou falta. Trocar de rede com mídia é recusado.
- **Card apagado/conta própria apagada:** mídia vai para a lixeira; conexão
  some junto com a conta; agendados da rede falham com `not_connected`.
- **Dois cards no mesmo minuto:** jobs separados; o limite é conferido em cada.
- **Desconectar durante a publicação:** checagem antes do `media_publish`/`createPost`.
- **Superadmin publicando no workspace do cliente:** permitido; job com o
  `created_by` dele e `admin_access_log`.
- **Agendamento e fuso:** `planned_for` é `timestamptz`; a tela mostra e edita em
  `America/Sao_Paulo` (já é assim no editor).

## 12. Contrato publicado (B, C2, E consomem)

- **Banco:** `platform_connection` (só `packages/jobs` escreve; segredos sem
  grant) e a view `platform_connection_public` com as colunas da seção 2.2;
  `card_media` (seção 2.3) e o bucket privado `card-media` com caminho
  `<company_id>/<card_id>/<media_id>.<ext>`; colunas de publicação do
  `pipeline_card` (seção 2.5).
- **`@repo/jobs`:** `getConnectionToken(sql, accountId, platform):
  Promise<ConnectionToken | null>`, `reportConnectionFailure(sql, connectionId,
  err)`, `configureConnectionKeys`, `ConnectionToken`, `ConnectionKeyError`,
  `CARD_MEDIA_BUCKET`, `CardMediaStore`, `createCardMediaStore`,
  `cardMediaPath`, `storeCardMedia`. `JobDeps.connections?` e
  `JobDeps.cardMedia?`.
- **`@repo/integrations`:** `createInstagramOfficial(token, opts?)` →
  `InstagramOfficial` (com `request` para insights e comentários),
  `createLinkedInOfficial(token, opts?)` → `LinkedInOfficial`,
  `createInstagramOAuth`, `createLinkedInOAuth`, `OfficialApiError`,
  `INSTAGRAM_SCOPES`, `LINKEDIN_SCOPES`, `IG_GRAPH_VERSION`,
  `LINKEDIN_API_VERSION`. C2 e E acrescentam métodos próprios
  (`getMediaInsights`, `listComments`, …) no próprio bloco desses arquivos,
  em cima do `request`.
- **`@repo/db/publishing`:** `CARD_MEDIA_RULES`, `MEDIA_LIMITS`,
  `composePublishText`, `checkPublishable`, `PUBLISH_TEXT_MAX`.
- **Web:** rota `/conectar/redes` (B linka do onboarding; volta com
  `?rede=&resultado=`); a api aceita `returnTo` relativo no `POST /start`
  (`/onboarding` ou `/conectar/redes`, lista fechada) para B voltar ao
  onboarding.
- **Para E:** imagem de carrossel do Instagram tem de ser **JPEG** (a Meta só
  aceita JPEG); PNG só em card do LinkedIn.

## 13. Passos manuais do Gabriel

1. **Meta for Developers:** criar app tipo *Business*; produto **Instagram** →
   *API setup with Instagram business login*. Copiar o **Instagram app ID** e
   o **Instagram app secret** (não são o App ID/secret do Facebook) para
   `META_APP_ID`/`META_APP_SECRET`. Em *Business login settings*: OAuth
   redirect URI `https://autor-ai-api.fly.dev/v1/connections/instagram/callback`
   (= `META_REDIRECT_URI`); Deauthorize callback
   `https://autor-ai-api.fly.dev/v1/connections/instagram/deauthorize`; Data
   deletion request `https://autor-ai-api.fly.dev/v1/connections/instagram/data-deletion`.
   Permissões: as quatro de `INSTAGRAM_SCOPES`. Em *App roles → Roles →
   Instagram testers*, convidar as contas (profissionais) do Gabriel e dos
   clientes; cada uma aceita no app do Instagram (Configurações → Apps e sites →
   Convites de testador). Política de privacidade e termos publicados (exigidos
   no App Review). Depois: verificação de empresa e App Review das quatro
   permissões com vídeo do fluxo.
2. **Dev local do Instagram:** a Meta só aceita redirect https; para testar o
   OAuth do Instagram local, usar um túnel (`cloudflared tunnel --url
   http://localhost:8787`) e cadastrar a URL do túnel como redirect extra (e no
   `META_REDIRECT_URI` do `.env`). O LinkedIn aceita `http://localhost:8787/...`.
3. **LinkedIn Developers:** criar app associado a uma Company Page; produtos
   *Sign In with LinkedIn using OpenID Connect* e *Share on LinkedIn*; em
   *Auth*, redirects `https://autor-ai-api.fly.dev/v1/connections/linkedin/callback`
   e `http://localhost:8787/v1/connections/linkedin/callback`; copiar client id e
   secret. Fazer um post de teste de cada formato (text, image, video,
   document) com a própria conta para confirmar a `/rest/posts` (seção 4.3).
4. **Chave:** `openssl rand -base64 32` → `CONNECTION_ENCRYPTION_KEY`. Guardar
   uma cópia no gerenciador de senhas (sem ela, todos reconectam).
5. **Segredos:** `fly secrets set META_APP_ID=… META_APP_SECRET=… META_REDIRECT_URI=…
   LINKEDIN_CLIENT_ID=… LINKEDIN_CLIENT_SECRET=… LINKEDIN_REDIRECT_URI=…
   CONNECTION_ENCRYPTION_KEY=… -a autor-ai-api`; os mesmos no `.env.cloud`
   (com os redirects locais).
6. **Supabase Storage:** em *Storage → Settings*, limite global de upload ≥
   300 MB (exige plano Pro; no Free o teto é 50 MB e vídeos maiores falham no
   upload).

## 14. Rollout

1. `supabase db push` das três migrations `202610240004xx` (só somam; o código
   antigo ignora tabelas e colunas novas).
2. Passos manuais 1–6.
3. Deploy da api no Fly (`fly deploy --remote-only`); conferir no log
   `crons de publicação agendados` e `GET /v1/connections/availability`.
4. Deploy do MCP e do web (merge na `main` na ordem do roadmap, depois de D
   estar verde rebaseado).
5. Teste de ponta a ponta com a conta do Gabriel: conectar Instagram e
   LinkedIn, subir um reel, "Publicar agora", conferir o post, o card
   `published` e o `post` sem duplicar depois do sync das 4h; agendar um
   carrossel para daqui a 10 min; agendar e cancelar; desconectar e ver o
   agendado falhar com `not_connected`.
6. `pnpm --filter web gen:types`.

## 15. Seção para o `CLAUDE.md`

```md
### Conexão oficial e publicação (D)

- **Conexões** (`platform_connection`, uma por company e rede, ligada à conta
  `own`): Instagram API with Instagram Login (`graph.instagram.com`) e LinkedIn
  OAuth (OIDC + `w_member_social`). Token AES-256-GCM
  (`CONNECTION_ENCRYPTION_KEY`, rotação com `_PREVIOUS`); só `packages/jobs`
  lê e escreve (`getConnectionToken`, `completeConnection`); `authenticated`/
  `app_user` leem só colunas sem segredo e a view `platform_connection_public`.
  Tela `/conectar/redes`; OAuth em `/v1/connections/:platform/{start,authorize,callback}`
  (ticket + state assinados + cookie de nonce). `refresh_connections` às 3h
  renova o Instagram 15 dias antes; LinkedIn pede reconexão (`expiring_soon`).
- **Mídia do card** (`card_media`, bucket privado `card-media`,
  `<company>/<card>/<id>.<ext>`): upload do navegador por URL assinada da api
  (`POST /v1/pipeline/:id/media` → `…/complete`); regras em `@repo/db/publishing`.
  Instagram só JPEG (o web converte). O MCP lista, não anexa.
- **Publicação:** `pipeline_card.publish_status` (`none|scheduled|publishing|published|failed`),
  transições só pelo `JobsPort` (privilegiado). `publish_due` a cada 5 min →
  `publish_card` (exclusivo por card, lease, checkpoints em `publish_state`);
  nunca republica: container `PUBLISHED` recupera pela lista, ambíguo vira
  `publish_unconfirmed` e só sai com `force`. Tools `schedule_publication`,
  `publish_now`, `cancel_publication`, `list_card_media` (confirmar com a pessoa).
- Meta e LinkedIn nunca são chamados em teste (fixtures em
  `packages/integrations/fixtures/official/`).
```

Também sai do `CLAUDE.md` a frase "não publica" do "O que é" (vira "publica
pela API oficial nas contas conectadas; não gera vídeo nem imagem com IA") e a
tabela de env ganha as oito variáveis da seção 8.

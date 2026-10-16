# Perfil da conta: preview do Instagram e sincronização de perfil

**Data:** 2026-10-16
**Status:** em revisão
**Base:** [`2026-10-12-autor-ai-mvp-design.md`](2026-10-12-autor-ai-mvp-design.md) (§5 schema, §6 coleta)

## 1. Problema

Ao conectar o @, o worker já grava nome, URL da foto e seguidores, mas:

- **A foto não aparece.** A URL vem do CDN do Instagram (`*.fbcdn.net`), que
  responde com `cross-origin-resource-policy: same-origin`: o navegador não
  exibe a imagem fora do instagram.com. A URL também expira (parâmetro `oe`,
  cerca de 2 semanas).
- **Bio, link da bio, verificado e categoria se perdem.** O Apify devolve esses
  campos, mas o normalizador os descarta e o `account` não tem colunas para eles.
- **O histórico do perfil é pobre.** O `account_snapshot` guarda só seguidores,
  seguindo e nº de posts. Mudança de nome, bio ou foto não fica registrada.
- **Perfil e posts andam juntos.** O Sincronizar de Conexões e a rotina diária
  coletam perfil, posts e análise numa coisa só. A conta só fica atualizada
  quando os posts também são coletados.

## 2. Objetivo

1. Conexões mostra a conta como um **preview do cabeçalho do Instagram**: foto,
   nome completo, selo de verificado, @, categoria, bio, link da bio e a linha
   posts · seguidores · seguindo.
2. A **foto é guardada** no Supabase Storage. Cada versão fica salva.
3. **Cada coleta de perfil grava um snapshot completo** (métricas, nome, bio,
   link, verificado, categoria, foto), sem sobrescrever.
4. O **perfil sincroniza à parte dos posts**: ao conectar, no botão Sincronizar
   de Conexões e numa rotina diária para **todas** as contas ativas (própria,
   rivais e referências).

### Fora desta etapa

- O Sincronizar de conteúdos na Biblioteca (próxima etapa).
- Guardar as capas dos posts. O problema é o mesmo da foto, mas fica para a
  etapa de posts.
- Uma tela de histórico do perfil. Os dados são gravados desde já.

## 3. Coleta do perfil

### Actor

`InstagramSource.fetchProfile` passa a usar o **`apify/instagram-profile-scraper`**
(input `{ usernames: [handle] }`, 1 item), mais barato e feito para perfil. O
`fetchPosts`/`fetchPost` continuam no `apify/instagram-scraper`.

`IgProfile` ganha:

| Campo | Origem no actor |
|---|---|
| `bio: string \| null` | `biography` (string vazia → `null`) |
| `externalUrl: string \| null` | `externalUrl`, senão `externalUrls[0].url` |
| `isVerified: boolean` | `verified` |
| `isBusiness: boolean` | `isBusinessAccount` |
| `category: string \| null` | `businessCategoryName` |
| `avatarUrl` | `profilePicUrlHD ?? profilePicUrl` (já existe) |

Perfil privado ou inexistente continua voltando `null`. Uma fixture **real**
gravada do profile-scraper entra em `packages/integrations/fixtures/` pelo
`scripts/record-fixtures.ts`. Um retorno real de `ogabarbosa` (2026-10-16) confirma
os nomes de campo acima.

### `refreshProfile`

Uma função em `packages/jobs` (`handlers/profile.ts`) faz o trabalho todo para
uma conta:

1. Busca o perfil (`fetchProfile`). Se vier `null`, marca a conta como
   `not_found` e retorna `not_found` (sem snapshot).
2. Resolve a foto (§4). Pode devolver o caminho já guardado, um caminho novo ou
   "sem mudança" se o download falhou.
3. Grava um `account_snapshot` novo com todos os campos (§5) e `captured_at = now`.
4. Atualiza o estado atual do `account` (§5), `last_synced_at = now` e
   `not_found` → `active` (`paused` continua `paused`), como hoje.

Erros do Apify lançam (o pg-boss faz o retry). Falha da foto **não** lança.

### Quem chama

| Chamador | O que faz |
|---|---|
| `sync_profile` (job novo) | `refreshProfile`; job sem `total`, termina `succeeded` ou `failed` com `not_found` |
| `ingest_account` (ao conectar) | `refreshProfile`, e só então os últimos 50 posts, como hoje |
| `sync_account` (posts) | **deixa de mexer no perfil**: só posts da janela de 30 dias, sem snapshot e sem mudar `status`. Quem detecta `not_found` é a rotina de perfil, que roda 1h antes |

Assim cada dia gera **um** snapshot por conta, vindo da rotina de perfil.

## 4. Foto no Storage

- **Bucket público `avatars`** (migration cria via `storage.buckets`), limite de
  5 MB, só `image/jpeg`, `image/png` e `image/webp`. Foto de perfil já é pública
  no Instagram, e o bucket público deixa o web montar a URL sem gerar link
  assinado.
- **Caminho:** `{company_id}/{account_id}/{avatar_source_id}.jpg`. O
  `avatar_source_id` é o nome do arquivo na URL do Instagram (ex.:
  `835657978_18644270869045178_2584919403442794194_n`). Ele muda quando a
  pessoa troca a foto e se mantém quando só a assinatura da URL é renovada.
- **Só baixa quando muda:** se o `avatar_source_id` da coleta for igual ao do
  `account`, reaproveita o `avatar_path`. Senão, baixa (teto de 5 MB, timeout de
  15 s) e sobe com `upsert`. As versões antigas ficam no bucket, referenciadas
  pelos snapshots.
- **Falha no download ou no upload:** registra no log e mantém o
  `avatar_path`/`avatar_source_id` anteriores no `account` e no snapshot. A
  próxima coleta tenta de novo, porque o id continua diferente.
- **Quem sobe:** só o `packages/jobs` (escritor privilegiado), com um port
  `AvatarStore` (`put(path, bytes, contentType)`) ligado ao Storage pela
  **`SUPABASE_SERVICE_ROLE_KEY`**, variável nova **só da api** (Railway e
  `.env`). Ela é obrigatória com `ENABLE_WORKERS=true`, como as do Apify e do
  Gemini. Nenhuma tool do MCP e nada no web usam essa chave. Nos testes, um
  fake em memória.
- Quando a conta é removida, as fotos ficam no bucket (órfãs, poucos KB). Limpar
  isso não faz parte desta etapa.

## 5. Banco (migration `20261016000001_perfil.sql`)

**`account`:**

- Ganha `bio text`, `external_url text`, `is_verified boolean not null default false`,
  `is_business boolean not null default false`, `category text`,
  `avatar_path text` e `avatar_source_id text`.
- Remove `avatar_url`, numa segunda migration (`20261016000002_drop_avatar_url.sql`,
  que também recria `rivals_summary`). A URL antiga do CDN não serve. A primeira
  `sync_profile` preenche o `avatar_path`.
- Nenhuma coluna nova vira editável pelo `app_user`: só o worker escreve.

**`account_snapshot`:**

- Ganha `display_name`, `bio`, `external_url`, `is_verified`, `is_business`,
  `category` e `avatar_path`, todos anuláveis (os snapshots antigos ficam
  `null`).
- Continua só crescendo.

**`job.kind`:** o check e o `jobKinds` do Drizzle aceitam `sync_profile`.

O Drizzle (`packages/db/src/schema/domain.ts`) descreve as colunas e os
`database.types.ts` do web são regerados. As policies existentes já cobrem as
colunas novas (leitura `authenticated, app_user` por `company_id`).

**Depois do `db push` na nuvem:** rodar a rotina de perfil uma vez (ou o botão
Sincronizar) para preencher a foto e a bio das contas que já existem.

## 6. Rotina diária e ações

- **Cron `daily_profiles` às 3h** (fuso de São Paulo, antes do `daily_sync` das
  4h): um `sync_profile` por conta `active` de **qualquer tipo**, em todas as
  companies, com origem `automation` / `daily_profiles`. Cada conta é
  enfileirada à parte, como no `dailySync`: uma que falha vai para o log e não
  trava as outras.
- **`daily_sync` (4h)** continua igual (own e rival), agora só com posts.
- **Ação `syncProfileNow(deps, ctx, accountId)`** em
  `packages/core/src/actions/accounts.ts`: confere a conta como o usuário, cria
  o `job` `sync_profile` e enfileira pelo `JobsPort` (`enqueueSyncProfile` no
  `@repo/jobs`). Não deixa dois `sync_profile` ativos da mesma conta: se já
  houver um, devolve o `jobId` existente.
- **Web:** `POST /v1/accounts/:id/sync-profile` no `apps/api`. O botão de
  Conexões passa a chamar essa rota.
- **MCP:** tool nova `sync_profile` (`account_id` ou `handle`, devolve
  `job_id`). A `sync_account` continua como está até a etapa da Biblioteca.
  `list_accounts`/`get_account_overview` passam a devolver `bio`,
  `external_url`, `is_verified` e `category`.

## 7. Tela de Conexões

**Minha conta:** um card no lugar da linha atual, no estilo do cabeçalho do
Instagram:

- Foto de 88 px (redonda) à esquerda. Se faltar foto, as iniciais (o `Avatar`
  já faz isso).
- Linha 1: `@handle` + selo de verificado + badge de origem.
- Linha 2: nome completo · categoria.
- Métricas em linha: **posts · seguidores · seguindo**, do último snapshot.
  Sem coleta ainda, "Aguardando a primeira coleta".
- Bio com as quebras de linha preservadas (`whitespace-pre-line`). Menções
  `@fulano` viram link para o Instagram.
- Link da bio clicável (abre em nova aba, `rel="noopener noreferrer"`), mostrado
  sem `https://`.
- Rodapé: status ("sincronizado há X" / "Coletando" / falhou), **Sincronizar
  perfil** e **Trocar @**. No mobile o card empilha, com a foto em cima.

**Rivais e referências:** continuam na linha compacta (`AccountRow`), agora com
a foto aparecendo.

**Avatar em todo o web:**

- O web monta a URL pública pelo `avatar_path` com um helper único
  (`avatarUrl(path)`, sem rede). A URL pública é montada à mão,
  `${NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/avatars/<path>`, em vez
  de `getPublicUrl`.
- Troca `avatar_url` por `avatar_path` nas queries e nos componentes que usam:
  - queries: `connections`, `dashboard`, `posts`;
  - componentes: `AccountRow`, `ReferencesSection`, `RivalsSummary`,
    `PostHeader`, `StepRivals` e a home.

## 8. Testes

Apify e Storage nunca são chamados: fixtures gravadas e fakes.

- **integrations:** `normalizeIgProfile` com a fixture do profile-scraper (bio,
  link, verificado, categoria; bio vazia → `null`; privado → `null`); extração do
  `avatar_source_id` da URL.
- **jobs:**
  - `refreshProfile`:
    - grava um snapshot completo a cada coleta;
    - atualiza a conta;
    - baixa a foto só quando o id muda;
    - com download falhando, mantém a foto anterior e não lança;
    - `not_found` marca a conta e não grava snapshot.
  - `ingest_account`: chama `refreshProfile` e depois busca os posts.
  - `sync_account`: não grava mais snapshot de perfil.
  - `dailyProfiles`: enfileira contas ativas de todos os tipos e pula as
    pausadas.
- **db:** RLS das colunas novas (outra company não lê); `app_user` não atualiza
  as colunas de perfil; `job.kind` aceita `sync_profile`.
- **core / mcp:** `syncProfileNow` cria o job com origem certa e reaproveita um
  ativo; a tool `sync_profile` e os campos novos no `get_account_overview`.
- **web (vitest):** card de Minha conta com foto, nome, selo, bio com quebra de
  linha, link e métricas; estado sem coleta; o botão chama a rota nova; avatar
  pelo `avatar_path` nas linhas.
- **E2E:** o seed passa a ter bio e `avatar_path`. O fluxo de Conexões confere
  o card e o job `sync_profile` "na fila".

## 9. Docs

- O `CLAUDE.md` ganha a variável `SUPABASE_SERVICE_ROLE_KEY` (tabela e
  checklist do Railway da api) e o bucket `avatars`.
- No design do MVP, as tabelas `account`/`account_snapshot`/`job` (§5) e o fluxo
  de coleta (§6) apontam para esta spec.

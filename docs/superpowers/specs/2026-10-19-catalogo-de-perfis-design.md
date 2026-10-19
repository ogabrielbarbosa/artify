# Catálogo global de perfis + drawer de adicionar perfis de inspiração

Data: 2026-10-19 · Status: aprovado em conversa, aguardando revisão do spec

## Por quê

1. O formulário inline de Perfis de inspiração em Conexões (nome opcional +
   campo de links) é ruim. O Gabriel quer um botão que abre um drawer à
   direita onde a pessoa cola um perfil, dá Enter, cola o próximo, sem atrito.
2. Todo perfil que entra na plataforma deve ficar salvo numa **base global**:
   se outra company, sem relação nenhuma, adicionar a mesma conta, ela é
   reconhecida como o mesmo perfil. Companies que usam os mesmos perfis estão
   no mesmo nicho, e isso vira, no futuro, recomendação de perfis ("quem usa os
   mesmos perfis que você também usa estes").

## Decisões

- **Só catálogo + grafo.** Cada company continua com a própria cópia de
  `account`, `post`, `post_analysis` e snapshots; nada de compartilhar coleta
  ou análise entre companies (opção descartada por ora).
- **Sem unificar a mesma pessoa entre redes.** No drawer a pessoa escolhe uma
  rede (Instagram ou LinkedIn) e cada linha vira uma pessoa (`creator`) nova.
- **O catálogo é invisível para usuários.** Só workers, triggers
  `security definer` e o SQL do superadmin enxergam; nenhuma company descobre
  quais perfis outra company usa.
- Sai o "Nome do perfil (opcional)": o nome vem do perfil coletado
  (`refreshProfile`), como já acontece.

## Dados (`supabase/migrations`, `packages/db`)

### Tabela `social_profile` (global, sem `company_id`)

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | `uuid` pk | `gen_random_uuid()` |
| `platform` | `public.platform` | not null |
| `handle` | `text` | not null, normalizado como em `account.handle` |
| `external_id` | `text` | id estável da rede, preenchido pelo worker |
| `display_name` | `text` | último visto |
| `avatar_path` | `text` | caminho no bucket `avatars` (o mesmo do último `account` atualizado) |
| `followers` | `integer` | último visto |
| `first_seen_at` | `timestamptz` | not null, `now()` |
| `last_seen_at` | `timestamptz` | not null, `now()`; atualizado a cada refresh |

- Únicos: `(platform, handle)` e `(platform, external_id) where external_id is not null`.
- **RLS ligada, nenhuma policy** para `authenticated` nem `app_user`, e nenhum
  `grant` a eles. A linha nunca é apagada quando a conta ou a company somem:
  o catálogo só cresce.

### `account.social_profile_id`

- `uuid` nulo, FK para `social_profile (id)` `on delete set null`.
- Índice em `account (social_profile_id)`.
- Preenchida para todos os kinds (`own`, `rival`, `reference`).
- Sem `grant update` ao `app_user`: só o trigger e o worker escrevem.

### Quem escreve

- **Trigger** `account_link_social_profile` (`before insert or update of handle,
  platform` em `account`), função `security definer` com `search_path` fixo:
  faz upsert em `social_profile` por `(platform, handle)` (no conflito, só
  atualiza `last_seen_at`) e grava o `id` em `new.social_profile_id`. Cobre
  web, MCP, onboarding e análise por link sem mexer no `core`.
- **Worker**, em `refreshProfile` (`packages/jobs/src/handlers/profile.ts`),
  depois de atualizar a `account`, com a conexão privilegiada que já usa:
  1. Se já existe um `social_profile` com o mesmo `(platform, external_id)` e
     ele não é o da conta (o perfil trocou de @, ou a conta foi criada pelo @
     novo), a conta passa a apontar para ele, o handle dele vira o atual e a
     linha antiga (pelo @ velho) fica como está.
  2. Senão, grava `external_id` na linha da conta.
  3. Atualiza `display_name`, `avatar_path`, `followers` e `last_seen_at`.
  Conflito de `(platform, handle)` ao renomear (outra linha já tem o @ novo
  sem `external_id`): essa outra linha é a mesma pessoa; as contas que
  apontavam para ela passam para a linha do `external_id`, e ela fica com o
  handle sufixado (`<handle>#<id>`) para liberar o único. Tudo numa transação.

### Backfill (na migration)

Agrupa as `account` por `(platform, coalesce(external_id, handle))` e insere
um `social_profile` por grupo, com handle, `external_id`, `display_name` e
`avatar_path` da conta com `last_synced_at` mais recente do grupo; depois liga
todas as contas do grupo. Se dois grupos acabarem com o mesmo
`(platform, handle)` (um com `external_id`, outro sem), o sem `external_id` é
absorvido pelo com. O trigger é criado depois do backfill.

### Drizzle

`socialProfile` no schema de `packages/db` e `socialProfileId` em `account`
(Drizzle descreve, a migration aplica).

## Pronto para recomendar (sem tela)

Função SQL `public.suggest_social_profiles(p_company_id uuid, p_platform
public.platform, p_limit int default 20)`, `security definer`, `stable`, com
`execute` revogado de `public`, `authenticated` e `app_user`, e liberado só
para `service_role` (e `postgres`, o SQL do superadmin). Retorna
`(social_profile_id, platform, handle, display_name, score numeric,
company_count int)`.

1. **Perfis da company:** `social_profile_id` das contas `own` e `rival` da
   company na rede (`reference` fica fora: sinal fraco).
2. **Vizinhas:** outras companies com conta `own`/`rival` em algum desses
   perfis; peso = Jaccard entre os conjuntos de perfis (`own`+`rival`) das duas
   companies, na rede.
3. **Candidatos:** perfis `own`/`rival` das vizinhas que a company ainda não
   tem em nenhum kind; score = soma dos pesos das vizinhas que os usam.
4. **Anonimato:** só candidatos usados por **pelo menos 2 vizinhas**. A saída
   nunca traz id nem nome de company.
5. Ordena por score desc, `company_count` desc, `handle`.

Não há tela, tool de MCP nem caso de uso no `core` ainda; quando houver, o
`core` chama a função (é a única porta para o catálogo).

## Web (`apps/web`) — Conexões, Perfis de inspiração

- Sai `AddCreatorForm` (e `splitInputs` vai junto, se não tiver outro uso).
- Botão **"Adicionar perfis"** (ícone `Plus`) dentro da seção, embaixo da lista
  e do bloco "Só posts analisados". No estado vazio, o botão fica dentro do
  `EmptyState` ("Adicione perfis de inspiração para comparar e achar ideias").
- Componente novo `AddProfilesDrawer` (com o `Drawer` do kit, à direita):
  - Título "Adicionar perfis de inspiração".
  - `Segmented` **Instagram | LinkedIn**. Padrão: a rede do `?rede=`; sem ela,
    Instagram.
  - Lista de linhas (um `Input` por perfil), placeholder por rede (`@usuario`
    ou `linkedin.com/in/nome`):
    - **Enter** cria uma linha logo abaixo e foca nela.
    - **Backspace** em linha vazia (que não seja a única) apaga a linha e foca
      o fim da anterior.
    - **Colar** texto com quebras de linha, espaços ou vírgulas divide em uma
      linha por item, a partir da linha atual.
    - Sempre há uma linha vazia no fim.
  - Validação por linha na tela (com `looseProfile`/`looseHandle` de
    `lib/queries/connections.ts`, mais uma checagem leve de formato; quem valida
    de verdade continua sendo o `core`) ao sair da linha e ao enviar: inválido ("Não reconhecemos esse
    perfil"), de outra rede ("Esse link é do LinkedIn" / "do Instagram"),
    repetido na lista ("Repetido"), sua conta ("Essa é a sua conta",
    via `sameProfile` com as contas `own`).
  - Trocar de rede mantém as linhas e revalida.
  - Botão **"Adicionar N perfis"** (N = linhas preenchidas e válidas;
    desabilitado com N = 0). Envia uma por vez, `addAccount({ input, kind:
    'rival' })` sem `creatorId` nem `displayName`. A linha que deu certo sai da
    lista; a que falhou fica com o erro da api (`connectionErrorMessage`).
    Tudo certo: fecha o drawer e mostra o toast "N perfis adicionados.
    Coletando os posts." Com falhas: o drawer fica aberto só com as que
    falharam e o toast conta as que entraram (se alguma entrou).
  - Fechar o drawer com linhas preenchidas descarta sem perguntar (o conteúdo
    é só colado).
- Fica igual: `CreatorCard`, `AnalyzedOnlyList`, remoção e sincronização.

## Fora do escopo

Tela ou tool de recomendação; embeddings/pgvector para nicho; compartilhar
posts, snapshots ou análises entre companies; unificar a mesma pessoa entre
Instagram e LinkedIn; mudar o onboarding (`StepRivals`).

## Testes

- **`packages/db` (stack local):**
  - insert de `account` cria `social_profile` e liga; segunda company com o
    mesmo `(platform, handle)` reaproveita a mesma linha;
  - apagar a `account` (e a company) mantém o `social_profile`;
  - `authenticated` e `app_user` não leem `social_profile` nem executam
    `suggest_social_profiles`;
  - `suggest_social_profiles`: exige 2 vizinhas, exclui perfis que a company
    já tem (inclusive `reference`), ignora `reference` dos vizinhos, filtra por
    rede, ordena por score; não devolve company.
- **`packages/jobs`:** `refreshProfile` grava `external_id`, nome, foto,
  seguidores; troca de @ com `external_id` já catalogado repointa a conta;
  conflito de handle na renomeação resolvido sem violar únicos.
- **Migration:** backfill liga todas as contas existentes (teste no `db`
  rodando sobre dados semeados antes da migration não é viável no
  `db reset`; conferir com uma consulta `account where social_profile_id is
  null` = 0 depois do `pnpm seed:dev` e, na nuvem, depois do `db push`).
- **`apps/web` (vitest):** botão abre o drawer (também no estado vazio);
  Enter/Backspace/colar; padrão da rede pelo `?rede=`; validações por linha;
  envio parcial mantém só as falhas com erro; sucesso total fecha e mostra o
  toast; `addAccount` chamado com `kind: 'rival'` e sem `displayName`.
- **`apps/web/e2e`:** o fluxo de adicionar perfil de inspiração usa o drawer.
- `pnpm typecheck`, `pnpm test` e o e2e do web passam.

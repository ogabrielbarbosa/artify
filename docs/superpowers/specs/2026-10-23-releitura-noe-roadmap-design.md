# Releitura do sistema do Noe — roadmap e contratos

Data: 2026-10-23. Aprovado em conversa pelo Gabriel (desenho A–E, decisões abaixo).

## Objetivo

Fechar o que falta para o autor.ai ser a releitura completa do "Viral Content
System" do curso do Noe (`../gabriel-ai/workspace/brands/ogabarbosa/analysis/competitors/noeai`):
a pessoa **configura uma vez**, **cria no Claude/ChatGPT pelo MCP** e a
plataforma **mede, aprende, agenda e publica sozinha**.

Sucesso = (1) toda segunda o brief de desempenho se atualiza sem ninguém
pedir; (2) cada card publicado mostra quanto rendeu e a pessoa vê quais fontes
e ângulos rendem; (3) a pessoa conecta Instagram e LinkedIn por um botão,
sobe a mídia no card e o autor.ai publica no horário, sem post duplicado; (4)
métricas oficiais (alcance, saves, tempo assistido, seguidores por post)
aparecem para quem conectou; (5) o onboarding deixa tudo pronto numa sessão.

## Decisões (Gabriel, 2026-10-23)

- **API oficial agora.** Instagram pela *Instagram API with Instagram Login*
  (OAuth do próprio autor.ai, sem Zernio nem agregador), LinkedIn pelo OAuth com
  `w_member_social`. Começa em modo de desenvolvimento com testadores (Gabriel e
  clientes da mentoria); o Gabriel abre a verificação de empresa e o App Review
  da Meta em paralelo. Revoga a decisão de 2026-10-16 ("oficial só com receita").
- **Perfis de inspiração seguem pelo Apify.** A API oficial só cobre a conta
  conectada. O Apify também segue como fonte da conta própria de quem não
  conectou.
- **Publicação nativa por rede**, um card por rede (os irmãos de
  `sibling_group_id`); nunca o mesmo arquivo em várias redes de uma vez (o Noe
  voltou atrás no cross-post porque derrubava o alcance).
- **Imagem só por template, nunca por IA.** A regra "o backend não gera
  imagem" vira "não gera imagem com IA": o carrossel desenhado (E) renderiza os
  slides do card num layout fixo, em JPEG (a Meta só aceita JPEG).
- **Fora deste roadmap** (cada um terá spec própria depois): DMs, TikTok,
  YouTube Shorts, X e Threads.

## Sub-projetos

| | Sub-projeto | Spec | Depende de |
|---|---|---|---|
| A | Ciclo de aprendizado: brief semanal automático, resultado do card publicado, card parado | `2026-10-23-a-ciclo-de-aprendizado-design.md` | — |
| B | Configurar uma vez: onboarding com MCP e conexões, guia de voz automático, cota da semana, regra 5/3/2 no descobrir rivais | `2026-10-23-b-configurar-uma-vez-design.md` | — (o passo "Conectar redes" usa o contrato de D) |
| C1 | Métricas de evolução sem API oficial: curva do post (1/3/7/14/28 dias), janela de 90 dias | `2026-10-23-c-metricas-de-evolucao-design.md` | — |
| D | Conexão oficial e publicação: OAuth Meta/LinkedIn, tokens, mídia no card, agendar/publicar | `2026-10-23-d-conexao-oficial-e-publicacao-design.md` | — |
| C2 | Métricas oficiais do Instagram (alcance, saves, shares, tempo assistido, seguidores por post) | mesma spec de C, seção C2 | D |
| E | Comentários como fonte de ideia e carrossel desenhado por template | `2026-10-23-e-comentarios-e-carrossel-design.md` | D |

**Ondas de execução.** Onda 1, em paralelo: A, B, C1, D. Onda 2, depois de D
estar na `main`: C2 e E, em paralelo. Merge na `main` na ordem
C1 → A → B → D (onda 1) e C2 → E (onda 2), com `pnpm test` e
`pnpm typecheck` verdes no branch rebaseado antes de cada merge.

## Contratos entre sub-projetos

### Migrations (prefixo de timestamp reservado por sub-projeto)

| Sub-projeto | Faixa | Exemplo |
|---|---|---|
| A | `202610240001xx` | `20261024000100_ciclo_aprendizado.sql` |
| B | `202610240002xx` | `20261024000200_voz.sql` |
| C1 | `202610240003xx` | `20261024000300_curva_post.sql` |
| D | `202610240004xx` | `20261024000400_conexoes.sql` |
| E | `202610240005xx` | `20261024000500_comentarios.sql` |
| C2 | `202610240006xx` | `20261024000600_insights_oficiais.sql` |

Toda migration só soma (código antigo segue funcionando depois do push).

### Dono de cada objeto novo

| Objeto | Dono | Quem usa |
|---|---|---|
| Cron `weekly_brief` + job `weekly_brief_company`; `content_brief.origin = 'automation'` | A | — |
| Consulta `pipeline_results` (core) e tool `get_pipeline_results` | A | B (onboarding não), E não |
| `stale_cards` no `get_workspace` | A | — |
| `business_profile.voice_guide` (texto editável) e job `voice_guide` | B | playbooks de roteiro (B edita) |
| Função/consulta de curva `post_growth` e `SYNC_WINDOW_DAYS = 90` | C1 | C2 |
| Tabela `platform_connection` (token **criptografado**, só `packages/jobs` lê e escreve o segredo) e view `platform_connection_public` (sem segredo, `security_invoker`) | D | B (status no onboarding), C2, E |
| Função de leitura do token `getConnectionToken(sql, accountId, platform)` em `packages/jobs` | D | C2, E |
| `packages/integrations`: `createInstagramOfficial(token)` (graph.instagram.com) e `createLinkedInOfficial(token)` | D | C2 (insights), E (comentários) |
| Tabela `card_media` + bucket privado `card-media` | D | E (PNG do carrossel) |
| Colunas de publicação no `pipeline_card` (`publish_status`, `auto_publish`, `publish_error`, `external_container_id`, `published_at`) | D | — |
| Rotas web de conexão (`/conectar/redes`, callbacks na api `/v1/connections/:platform/*`) | D | B (link no onboarding) |
| Colunas oficiais em `post_snapshot`/`account_snapshot` | C2 | A (brief usa se houver) |
| Tabela `audience_question` e tool `list_audience_questions` | E | pesquisa do dia (E edita o contexto) |

### Env novas (api; nunca no web nem no MCP, salvo indicado)

`META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI`, `LINKEDIN_CLIENT_ID`,
`LINKEDIN_CLIENT_SECRET`, `LINKEDIN_REDIRECT_URI`, `CONNECTION_ENCRYPTION_KEY`
(32 bytes base64, AES-256-GCM) e a opcional `CONNECTION_ENCRYPTION_KEY_PREVIOUS` (rotação). Todas de D. A api passa a usar também a `SUPABASE_SERVICE_ROLE_KEY` (mídia do card no Storage). Sem elas a api sobe e as conexões
respondem `503 not_configured`.

### Arquivos compartilhados (pontos de conflito)

Cada sub-projeto acrescenta **no próprio bloco**, nunca reordena o que existe:
`packages/core/src/mcp/index.ts` (lista `TOOLS`), `packages/core/src/mcp/prompts.ts`,
`packages/jobs/src/{queues,boss,config}.ts`, `packages/db/src/schema/domain.ts`,
`apps/web/src/lib/database.types.ts` (regerar no fim), `CLAUDE.md` (uma seção por
sub-projeto). Testes que contam tools/prompts (`apps/mcp/test/protocol.test.ts`,
`packages/core/test/mcp/{prompts,workspace}.test.ts`) são ajustados por quem
somar tool/prompt; no rebase, quem chega depois soma por cima.

### Regras que continuam valendo

Tudo do `CLAUDE.md`: um caso de uso e dois transportes (core), RLS por
`company_id`, `packages/jobs` único escritor privilegiado, origem em tudo que é
criado, Apify e Gemini (e agora Meta/LinkedIn) **nunca chamados em teste**
(fakes com fixtures), Superpowers com TDD.

## Coordenação da execução paralela

- Um worktree e um branch por sub-projeto, a partir da `main`:
  `/Users/gabrielbarbosa/projects/gabriel/autoria-worktrees/<id>` no branch
  `ogabrielbarbosa/<id>` (`a-ciclo`, `b-configurar`, `c-metricas`, `d-conexoes`,
  depois `c2-insights`, `e-comentarios`).
- A stack local de teste (Supabase `creatorhub`) é **compartilhada**: cada
  agente roda os testes do próprio pacote; `db reset` só com as migrations do
  próprio branch e avisando o coordenador antes (outro agente pode estar
  testando). Testes nunca dependem de estado global apagado por outro (ver o
  teste da `hook_library`).
- Cada agente reporta ao coordenador (a sessão principal) por mensagem: status,
  contrato publicado (assinaturas exportadas, nomes de coluna e de tool) e
  bloqueios. O coordenador repassa contratos entre agentes, decide conflitos e
  integra na `main`. Nenhum agente faz merge, push na `main` nem deploy.

## Ações do Gabriel (fora do código)

1. Criar o app **autor.ai** no Meta for Developers com o produto *Instagram API
   with Instagram Login*, permissões `instagram_business_basic`,
   `instagram_business_content_publish`, `instagram_business_manage_insights` e
   `instagram_business_manage_comments`; adicionar as contas testadoras; pôr os
   redirects que D definir. Depois: verificação de empresa e App Review.
2. Criar o app no LinkedIn Developers com *Sign In with LinkedIn using OpenID
   Connect* e *Share on LinkedIn*.
3. Gerar a `CONNECTION_ENCRYPTION_KEY` e pôr os segredos no `fly secrets`.

## Alinhamento final dos contratos (vale sobre os specs A–E)

Revisado pelo coordenador depois dos cinco specs. Onde um spec disser outra
coisa, vale isto:

1. **Falha de conexão:** a função é `reportConnectionFailure(sql, connectionId, err)`
   de `@repo/jobs` (spec D). C2 e E usam ela, não `setConnectionStatus`.
2. **Cliente oficial do Instagram:** D entrega `createInstagramOfficial` com
   `listRecentMedia` e `request`. C2 acrescenta `getMediaInsights` e E acrescenta
   `listComments`, cada um no próprio bloco do arquivo; ninguém cria um segundo
   `listMedia`. A fábrica nos jobs é a de D (`JobDeps.connections`); C2 não cria
   `JobDeps.instagramOfficial`.
3. **Volta do OAuth para o onboarding:** o parâmetro é `returnTo` (spec D), com
   `/onboarding` aceito; B usa `returnTo`, não `voltar`.
4. **Publicado na cota da semana:** `week_quota` é de B (mergeia antes de D);
   o plano de D inclui atualizar a função para contar primeiro
   `pipeline_card.published_at`.
5. **Colunas de E em tabelas de D** (`card_media.render_id`, `job.card_id`):
   entram na migration de E (`2026102400050x`), depois das de D. O tipo
   `document` do `card_media` já vem de D.
6. **Post publicado pela api:** `post.external_id` = shortcode do Instagram (o
   mesmo do Apify), media id em `platform_data` (spec D).

7. **`job_kind_check` tem uma lista só**, a mesma em toda migration que a
   recria (B, D e E): `'ingest_account', 'sync_account', 'analyze_url',
   'sync_reddit', 'reanalyze_post', 'sync_profile', 'research_day',
   'voice_guide', 'publish_card', 'collect_comments', 'render_carousel'`.
   Somar um kind antes do dono existir não quebra nada; assim a ordem dos
   merges e o banco de teste compartilhado não apagam o kind de ninguém.
8. **Banco de teste compartilhado:** nenhum agente roda `supabase db reset`. Cada
   um aplica só as próprias migrations, aditivas, com
   `docker exec -i supabase_db_creatorhub psql -U postgres -d postgres -v ON_ERROR_STOP=1 < <arquivo>`;
   para corrigir uma migration já aplicada, escreve outra em cima. Testes nunca
   dependem de tabela vazia nem apagam dados globais.

## Decisões do Gabriel sobre os specs (2026-10-23)

- **Mídia até 50 MB** (Supabase Free). Vídeo maior é comprimido **no navegador**
  antes do upload (sem ffmpeg no servidor); o arquivo serve só para a Meta ler na
  publicação. Vale sobre o limite de 300 MB do spec D.
- **Janela de acompanhamento continua em 30 dias para todas as contas** (próprias
  e de inspiração). Vale sobre o spec C: sai a mudança para 90 dias e o
  `SYNC_POST_LIMIT = 120`; a curva do post usa os marcos que cabem em 30 dias
  (1/3/7/14/28).
- **Comentários às 3h** (spec E): aprovado.
- **Card mais de 6 h atrasado falha** com `missed_schedule` (spec D): aprovado.

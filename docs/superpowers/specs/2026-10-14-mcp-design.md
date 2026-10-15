# autor.ai — MCP: design

**Data:** 2026-10-14
**Status:** em revisão
**Base:** `2026-10-12-autor-ai-mvp-design.md` (seção 7) e `2026-10-14-mapa-de-telas.md` (seção 7).
**Construído no:** plano 4, por último. As tools só orquestram casos de uso que os planos 2 e 3 já entregam.

## 1. Conexão, convenções e contexto

### Conexão

- URL única: `https://mcp.<domínio>/mcp`, transporte Streamable HTTP, serviço próprio no Railway (`apps/mcp`).
- Primeira conexão:
  1. O cliente chama `/mcp` sem token e recebe 401 com `WWW-Authenticate`.
  2. Lê `/.well-known/oauth-protected-resource` e descobre o Supabase Auth.
  3. Registra-se sozinho (registro dinâmico de clientes).
  4. Abre o login e a tela de consentimento do `web`.
  5. Recebe um JWT do Supabase.
- A cada chamada, o `mcp` valida o JWT, lê `sub` (o usuário) e `client_id`, e monta o `RequestContext` com `origin = 'mcp'`. O `originDetail` é o nome do cliente informado no `initialize`; se não vier, usa o `client_id`.

### Convenções das tools

- **Nomes em inglês `snake_case`; descrições em português**, escritas para o modelo saber *quando* usar cada tool.
- **Toda resposta tem duas partes:**
  - um resumo curto em texto, que é o que o modelo lê primeiro;
  - o JSON em `structuredContent`, com `outputSchema` declarado.
- **Anotações:** leitura leva `readOnlyHint: true`; apagar leva `destructiveHint: true`, e com isso o cliente pede confirmação à pessoa.
- **Economia de contexto:** listas devolvem resumos, sem transcrição, com `limit` (padrão 20, máximo 50) e `cursor` opaco. O conteúdo completo só vem nas tools `get_*`.
- **Datas** em ISO 8601 no fuso America/Sao_Paulo.
- **Métrica nula** volta `null`, acompanhada de `null_reason` (`"hidden_by_account"`, `"not_provided"`). Nunca 0.
- **Referência a conta:** `account` aceita id ou @ (com ou sem `@`, em qualquer caixa).
- Todos os filtros são opcionais e têm padrão sensato.

### Contexto e company

- **`get_workspace`** é a tool de contexto. A descrição diz "chame no início da conversa", e todo prompt começa por ela.
- O mesmo conteúdo fica exposto no recurso `autor://workspace`.
- **Company:**
  - Com uma company só, as tools usam essa, sem parâmetro.
  - Com mais de uma (membro de várias, ou superadmin), as tools aceitam `company` opcional: id, nome da company ou @ da conta própria.
  - Ambiguidade (mais de uma company bate com o nome) → erro `company_required` com as opções.
  - Sem `company` e com mais de uma company → mesmo erro.
- **Superadmin:**
  - A tool `list_companies` só aparece no `tools/list` para quem é superadmin.
  - Acessar uma company da qual não é membro grava `admin_access_log`.

### Formas de o Gabriel operar a conta de um cliente

| Forma | Uso |
|---|---|
| Superadmin com o próprio login + `company` | Implementação e suporte (recomendado) |
| Convite como membro (`company_user`) | Outras pessoas no futuro (equipe, social media). Sem UI de convite no MVP |
| Login com a conta do cliente | **Não usar**: compartilha senha e registra a origem errada |
| ChatGPT do próprio cliente na call | Ensino durante a mentoria |

## 2. Tools de leitura

| Tool | Entrada | Saída |
|---|---|---|
| `get_workspace` | `company?` | Company (nome, nicho); conta própria (@, seguidores, status); rivais e referências (@, status); subreddits; jobs em andamento; contagem da pipeline por status |
| `list_companies` *(superadmin)* | `query?` | id, nome, @ da conta própria, e-mail do dono |
| `list_accounts` | `kind?` | @, tipo, status, seguidores, posts coletados, última sincronização, origem |
| `get_account_overview` | `account`, `period_days?` (30) | Seguidores no início e no fim e a variação; posts no período; mediana de views; somas de views, curtidas e comentários; top 3 posts |
| `list_posts` | `account?`, `kind?`, `format?`, `since?`, `until?`, `outlier_tier?`, `sort?` (`recent`, `views`, `outlier`, `comments`), `limit?`, `cursor?` | Resumo do post: id, @, formato, `posted_at`, métricas, `outlier_score`, `outlier_tier`, `topic`, `spoken_hook` (ou texto do slide 1), `analysis_status`, url |
| `get_post` | `post_id` ou `url` | Post completo: métricas, `snapshots[]`, outlier com `baseline_median`, legenda, análise completa (transcrição ou slides e todos os campos). Post inexistente por `url` → `not_found`, sugerindo `analyze_post_url` |
| `search_posts` | `query`, `kind?`, `limit?` | Resumo do post + `similarity`. O embedding da busca é gerado pelo Gemini |
| `top_outliers` | `kind?` (`own`, `rival`, `all`; padrão `all`), `period_days?` (30), `min_tier?` (`hit`), `limit?` | Resumo do post, ordenado por `outlier_score` |
| `posting_time_performance` | `account?` (padrão: a própria), `period_days?` (90) | Grade dia × faixa de 3h (posts, mediana de views, mediana de outlier) + as 3 melhores janelas em texto |
| `list_reddit_posts` | `subreddit?`, `since?` (24h), `min_score?`, `limit?`, `cursor?` | Título, subreddit, score, comentários, `posted_at`, url, trecho de até 300 caracteres |
| `list_pipeline` | `status?`, `format?`, `limit?`, `cursor?` | id, título, status, formato, fonte, origem, `updated_at` (sem `content`) |
| `get_pipeline_card` | `card_id` | Card completo, com `content` e o resumo do post ou do Reddit de origem |
| `get_job` | `job_id`, `wait_seconds?` (0–60) | Status, progresso, total, erro, conta. Com `wait_seconds` > 0, segura a resposta até o job terminar ou o tempo acabar (no máximo 45 s no servidor; ainda em andamento → chamar de novo) |

## 3. Tools de ação

| Tool | Entrada | Saída | Anotação |
|---|---|---|---|
| `add_account` | `handle`, `kind` (`own`, `rival`) | conta + `job_id` + instrução para acompanhar com `get_job` | — |
| `remove_account` | `account` | confirmação + número de posts apagados | destrutiva |
| `sync_account` | `account` | `job_id` | — |
| `analyze_post_url` | `url` | `job_id`; se o post já estiver analisado, devolve a análise direto | — |
| `reanalyze_post` | `post_id` | `job_id` | — |
| `delete_post` | `post_id` | confirmação | destrutiva |
| `add_subreddit` | `name` | subreddit | — |
| `remove_subreddit` | `subreddit` (nome ou id) | confirmação | destrutiva |
| `sync_reddit` | — | `job_id` | — |
| `create_pipeline_card` | `title`, `format`, `status?` (`idea`), `source_post_id?`, `source_reddit_post_id?`, `content?` | card | — |
| `create_pipeline_cards` | `cards[]`, com 1 a 10 itens no formato acima | cards | — |
| `update_pipeline_card` | `card_id`, `title?`, `status?`, `content?` (merge raso), `published_post_id?` | card | — |
| `delete_pipeline_card` | `card_id` | confirmação | destrutiva |

Toda tool aceita também `company?` (seção 1).

**Regras:**
- `source_type` é **deduzido** a partir de `source_post_id` (pelo `kind` da conta do post) ou de `source_reddit_post_id`. Sem nenhum dos dois, é `free`.
- O `content` é validado pelo mesmo schema Zod do app:
  - Reel: `{ spoken_hook, on_screen_hook, beats[], cta, recording_notes }`;
  - Carrossel: `{ slides[{ title, body }], cta }`.
- O `update_pipeline_card` faz **merge raso** do `content`: as chaves enviadas substituem as existentes, e as demais ficam.
- Toda ação que dispara coleta devolve, no texto: "use `get_job` com `wait_seconds: 60` para acompanhar".

**Erros:** resultado de tool com `isError: true`, `code` e uma mensagem que diz ao modelo o que fazer.

| `code` | Quando | Mensagem orienta a |
|---|---|---|
| `invalid_handle`, `invalid_url`, `invalid_subreddit` | Entrada não normaliza | Pedir o valor correto ao usuário |
| `account_exists`, `subreddit_exists` | Duplicado | Usar `sync_account` / seguir |
| `not_found` | Id ou url inexistente na company | Conferir, ou usar `analyze_post_url` |
| `invalid_content` | `content` fora do schema | Corrigir o campo indicado (caminho do erro Zod) |
| `company_required` | Ambiguidade de company | Passar `company`, com as opções listadas |
| `forbidden` | Sem acesso | Informar o usuário |
| `rate_limited` | Mais de 10 ações de coleta por minuto por usuário | Esperar 1 minuto |

## 4. Prompts e recursos

### Prompts

Ficam em `packages/core/mcp/prompts/*.md`, com os argumentos declarados em código.

| Prompt | Argumentos | Roteiro | Origem |
|---|---|---|---|
| `gerar_ideias` | `fonte?` (`meus`, `rivais`, `reddit`, `todas`), `quantidade?` (5), `formato?` | `get_workspace` → `top_outliers` → `list_reddit_posts` → `get_post` nos 3–5 melhores → propõe N ideias (ângulo, hook sugerido, formato, origem) → pergunta quais aprovar → `create_pipeline_cards` | `content-ideator` |
| `escrever_roteiro_reel` | `card_id` | `get_pipeline_card` → `get_post` da origem → roteiro com a fórmula de hook em 3 passos, a regra das 3 batidas e os 6 checkpoints → checklist → `update_pipeline_card` (content, status `script`) | `content-scripter` + `framework.md` |
| `escrever_carrossel` | `card_id`, `slides?` (7) | Igual ao anterior, slide a slide (gancho, valor, CTA) | `content-scripter`, adaptado |
| `analisar_meu_conteudo` | `periodo_dias?` (30) | `get_account_overview` → `list_posts(sort: outlier)` → `posting_time_performance` → diagnóstico e 3 recomendações | `content-analyst` |
| `analisar_rivais` | `rival?`, `periodo_dias?` (30) | `list_accounts` → `top_outliers(kind: rival)` → comparação com os próprios → lacunas | `competitor-analyst` |
| `pesquisa_do_dia` | — | `get_workspace` → `list_reddit_posts(24h)` → filtra pelo nicho → top 5 pautas → oferece criar cards | `daily-content-researcher` |
| `descobrir_rivais` | `quantidade?` (5) | `get_workspace` → sugere perfis do nicho → confirmação → `add_account(kind: rival)` para cada aprovado → avisa se algum ficou `not_found` | — |

**Regras comuns a todos os prompts:**
- Português do Brasil.
- Sempre citar a evidência (post, @, multiplicador).
- Nunca criar nem apagar sem aprovação na conversa.

### Recursos

| URI | Conteúdo |
|---|---|
| `autor://workspace` | O mesmo de `get_workspace` |
| `autor://frameworks/hook` | Fórmula de hook em 3 passos e os 4 erros de hook |
| `autor://frameworks/roteiro` | Estrutura de roteiro, regra das 3 batidas, rehook, os 6 checkpoints |
| `autor://frameworks/carrossel` | Estrutura de carrossel |
| `autor://frameworks/checklist` | Checklist de validação |

- **Origem:** os frameworks saem de `../gabriel-ai/workspace/systems/content-engine/reference/`, traduzidos e condensados para português.
- **Onde ficam:** em `packages/core/mcp/resources/*.md`.
- **Clientes que não leem recursos:** os prompts que precisam de um framework trazem o texto embutido, então funcionam do mesmo jeito.

**Clientes sem suporte a prompts:** a tela "Conectar seu assistente" mostra cada prompt como texto para copiar e colar.

## 5. Auditoria, telas, testes e riscos

### Auditoria

`mcp_audit_log` ganha `company_id`, `duration_ms` e `error_code`, numa migration do plano 4. Cada chamada grava `profile_id`, `client_id`, `client_name`, `tool`, `company_id`, `duration_ms` e `error_code`. **Os argumentos não são gravados.** A tabela alimenta "Apps conectados" (último uso) e as métricas de uso das tools.

### Telas

Detalhadas no mapa de telas, seção 7:
- Consentimento OAuth (`/oauth/consentimento`).
- Conectar seu assistente (`/conectar`).

### Testes

| Camada | Como |
|---|---|
| Contrato das tools | Entrada válida e inválida (`code` e mensagem), `outputSchema` respeitado, resumo em texto presente |
| Protocolo | Cliente MCP do SDK oficial contra o servidor local: `initialize`, `tools/list` (descrição e schemas em todas), `prompts/list`, `resources/list`, chamada com token, 401 sem token com `WWW-Authenticate` |
| Isolamento | Token de A em post de B → `not_found`; superadmin com `company` → ok e uma linha nova em `admin_access_log` |
| Superadmin | `list_companies` ausente no `tools/list` de quem não é admin |
| `get_job` com espera | Job que termina em 2s; `wait_seconds: 10` volta em ~2s com `succeeded` |
| Conexão real (manual, **primeira tarefa do plano**) | `mcp` só com `get_workspace`; completar o OAuth no ChatGPT (Developer Mode) e no Claude.ai. Se falhar, o plano para e reavaliamos |
| Uso real (manual) | `gerar_ideias` e `escrever_roteiro_reel` de ponta a ponta no ChatGPT e no Claude |

### Riscos

| Risco | Plano B |
|---|---|
| ChatGPT exige plano pago com Developer Mode | Claude.ai e Claude Desktop; deixar claro na venda qual plano o cliente precisa |
| OAuth do Supabase falhar com algum cliente | Token pessoal por header como fallback para Claude Code e Cursor (fora do MVP) |
| Modelo se perder em jobs longos | `get_job` com espera + instrução no texto; se não bastar, reavaliar o chat interno |
| Prompts não aparecerem no ChatGPT | Prompts copiáveis em "Conectar seu assistente" |
| Modelo em loop disparando coletas | Limite de 10 ações de coleta por minuto por usuário |

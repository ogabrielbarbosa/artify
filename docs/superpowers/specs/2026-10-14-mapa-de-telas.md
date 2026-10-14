# autor.ai — Mapa de telas

**Data:** 2026-10-14
**Para:** design no Pencil (design system, logo e todas as telas) e, depois, o plano 3 (Frontend).
**Base:** `2026-10-12-autor-ai-mvp-design.md` — schema (seção 5) e tabela "O que cada canal faz" (seção 3).

Convenções deste documento:

- `tabela.coluna` aponta para o dado no banco.
- **Ação → `nome`** aponta para o caso de uso no `core` que a ação chama, via `api`.
- Telas marcadas **[MCP]** são construídas no plano 4, mas entram no design agora para o sistema ficar coerente.

---

## 0. Fundamentos para o design system

### Estrutura do app

- **Barra lateral fixa**, com:
  - logo e nome do produto;
  - navegação: Dashboard, Biblioteca, Pipeline, Conexões;
  - no rodapé: Conectar assistente **[MCP]**, Configurações, Admin (só superadmin) e o avatar com menu (perfil, sair).
- **Topo de cada tela:** título, ações principais da tela à direita e, quando houver, o seletor de período.
- **Faixa de superadmin:** quando você está "dentro" de uma company alheia, aparece uma faixa fixa no topo: "Você está vendo **<company>** como admin — Sair".
- **Indicador de jobs:** canto inferior direito, alimentado pelo Realtime de `job`. Mostra coletas em andamento ("Analisando @rival — 12 de 50") e some quando terminam. Um clique leva para Conexões.
- **Mobile:** a barra lateral vira menu no topo. O app é usado principalmente no desktop, mas nada pode quebrar no celular.

### Componentes recorrentes

| Componente | Usado em | Conteúdo |
|---|---|---|
| **Card de post** | Dashboard, Biblioteca | Capa (`post.thumbnail_url`), ícone de formato, @ da conta, data (`post.posted_at`), views, curtidas, comentários, selo de outlier, selo de análise |
| **Linha de conta** | Conexões, Dashboard | Avatar, @, nome, seguidores, selo de status, "sincronizado há X", progresso do job, selo de origem |
| **Card da pipeline** | Pipeline | Título, ícone de formato, selo de fonte da ideia, selo de origem, data de atualização |
| **Selo de outlier** | Card de post, detalhe | Faixa + multiplicador ("Viral · 5,2×") |
| **Selo de origem** | Conta, subreddit, card, job | Quem criou (ver tabela de rótulos) |
| **Barra de progresso de job** | Conexões, indicador de jobs, detalhe da conta | `job.progress / job.total`, mais o status |
| **Gráfico de linha** | Dashboard, detalhe do post | Série temporal |
| **Mapa de calor** | Dashboard | Dia da semana × hora |
| **Seletor de período** | Dashboard, Biblioteca | 7 dias, 30 dias, 90 dias, personalizado |
| **Estado vazio** | Todas as listas | Ilustração, frase curta e ação principal |
| **Modal de confirmação** | Ações de apagar | Texto do que será apagado e botão vermelho |

### Rótulos (enum → texto na tela)

| Enum | Valor → rótulo |
|---|---|
| `account.kind` | `own` → Minha conta · `rival` → Rival · `reference` → Referência |
| `account.status` | `active` → Ativa · `not_found` → Não encontrada · `paused` → Pausada |
| `post.format` | `reel` → Reel · `carousel` → Carrossel · `image` → Imagem |
| `post.analysis_status` | `pending` → Analisando · `done` → Analisado · `failed` → Falhou |
| outlier (`post_with_score.outlier_tier`) | `viral` → Viral · `hit` → Hit · `above_average` → Acima da média · `average` → Na média · `below_average` → Abaixo da média · nulo → Sem base |
| `pipeline_card.status` | `idea` → Ideia · `script` → Roteiro · `ready` → Pronto para gravar · `published` → Publicado |
| `pipeline_card.format` | `reel` → Reel · `carousel` → Carrossel |
| `pipeline_card.source_type` | `own` → Meu post · `rival` → Rival · `reference` → Referência · `reddit` → Reddit · `free` → Livre |
| `origin` + `origin_detail` | `web` → "Você" · `mcp` → nome do cliente ("ChatGPT", "Claude") · `automation` → "Automático" · `api` → "API" |
| `job.status` | `queued` → Na fila · `running` → Em andamento · `succeeded` → Concluído · `failed` → Falhou |
| `job.kind` | `ingest_account` → Coleta inicial · `sync_account` → Atualização · `analyze_url` → Análise de link · `sync_reddit` → Reddit |

### Regras de exibição

- **Números:** 1.234 / 12,3 mil / 1,2 mi. Datas relativas até 7 dias ("há 3 h"), depois a data por extenso (12 out).
- **Métrica nula:** mostra "—" com dica ao passar o mouse. Curtidas nulas → "Curtidas ocultas pela conta". Shares nulos → "Não disponível". **Nunca mostrar 0 no lugar de nulo.**
- **Outlier sem base** (menos de 5 posts anteriores): selo cinza "Sem base", com a dica "Precisamos de pelo menos 5 posts anteriores desta conta".
- **Fuso:** horários sempre em America/Sao_Paulo.
- **Paleta:** as faixas de outlier precisam de uma escala de cor clara, de viral (mais forte) a abaixo da média (mais apagado). Os status de job e de conta usam cores semânticas (sucesso, atenção, erro, neutro).

---

## 1. Autenticação

### 1.1 Login

- **Rota:** `/login`
- **Mostra:** logo, e-mail, senha, "Esqueci minha senha", link para Cadastro.
- **Ação:** Supabase Auth `signInWithPassword` → vai para o Dashboard, ou para o Onboarding se a company ainda não tem conta própria.
- **Estados:** carregando no botão; erro "E-mail ou senha incorretos".
- **Também é usada pelo fluxo OAuth [MCP]:** depois do login, volta para a tela de Consentimento (7.1).

### 1.2 Cadastro

- **Rota:** `/cadastro`
- **Mostra:** nome (`profile.name`), nome do projeto ou marca (`company.name`, opcional, com o texto de ajuda "Se vazio, usamos seu e-mail"), e-mail, senha.
- **Ação:** Supabase Auth `signUp` com `name` e `company_name` nos metadados. O trigger cria `profile`, `company` e `company_user` → vai para o Onboarding.
- **Estados:** e-mail já cadastrado; senha fraca.

### 1.3 Recuperar senha

- **Rotas:** `/recuperar-senha` e `/redefinir-senha`
- **Mostra:** campo de e-mail, depois a confirmação "Enviamos um link". Na segunda rota, a nova senha.
- **Ação:** Supabase Auth `resetPasswordForEmail` e `updateUser`.

---

## 2. Onboarding

Um assistente de 3 passos, sem a barra lateral. Mostra o progresso (1/3, 2/3, 3/3) e permite voltar.

### 2.1 Sua conta do Instagram

- **Mostra:**
  - campo "@ do seu Instagram", que aceita @, nome ou link;
  - botão "Conectar com Instagram (em breve)", desabilitado;
  - um campo opcional de **nicho** (`company.niche`), texto livre, por exemplo "marketing para dentistas".
- **Ação → `addAccount({ kind: 'own' })`.** O nicho é gravado em `company.niche`.
- **Estados:**
  - @ inválido → "Esse @ não parece válido";
  - a conta não existe ou é privada → isso só se descobre depois, quando o job falha; o aviso aparece no Dashboard e em Conexões.
- **Depois:** a coleta começa em segundo plano e a pessoa segue para o próximo passo sem esperar.

### 2.2 Seus rivais

- **Mostra:** um campo para adicionar o @ de um rival, a lista dos já adicionados (com remover), e uma dica: "Dica: depois você pode pedir ao seu ChatGPT para descobrir rivais".
- **Ação → `addAccount({ kind: 'rival' })`** para cada um, e `removeAccount`.
- **Pode pular.**

### 2.3 Subreddits

- **Mostra:** um campo para adicionar subreddit (aceita "r/nome"), a lista dos já adicionados, e exemplos clicáveis.
- **Ação → `addSubreddit`**, `removeSubreddit`.
- **Pode pular.**
- **Botão "Concluir":** vai para o Dashboard.

---

## 3. Dashboard

- **Rota:** `/`
- **Topo:** título "Dashboard", seletor de período (padrão: 30 dias), seletor de conta (padrão: Minha conta; opções: cada rival).

### Blocos

| Bloco | Conteúdo | Fonte |
|---|---|---|
| **Indicadores** (4 cartões) | Seguidores (atual + variação no período), views no período, curtidas no período, comentários no período. Cada um com a variação em relação ao período anterior | Seguidores: último `account_snapshot.followers` e o do início do período. Views/curtidas/comentários: soma das métricas mais recentes dos `post` publicados no período |
| **Seguidores ao longo do tempo** | Gráfico de linha, um ponto por snapshot | `account_snapshot.captured_at`, `followers` |
| **Desempenho dos posts** | Gráfico de barras: views por post publicado no período, coloridas pela faixa de outlier | `post_with_score.views`, `posted_at`, `outlier_tier` |
| **Top posts do período** | 5 cards de post, ordenados por views | `post_with_score` |
| **Outliers recentes** | Cards dos posts *viral* e *hit* dos últimos 30 dias, **meus e dos rivais**, com o @ em destaque | `post_with_score` where `outlier_tier in ('viral','hit')` |
| **Melhor horário para postar** | Mapa de calor dia da semana × faixa de 3 h, colorido pela mediana do `outlier_score`; células com menos de 2 posts ficam cinzas | `post_with_score.posted_at`, `outlier_score` (só minha conta) |
| **Rivais em resumo** | Tabela: @, seguidores, crescimento no período, posts no período, mediana de views | `account` + `account_snapshot` + `post` (kind = rival) |
| **Reddit hoje** | Os 5 posts do Reddit com maior score do último dia | `reddit_post` |

### Ações

- Clicar num post abre o Detalhe do post (4.2).
- "Ver todos" leva à Biblioteca com o filtro já aplicado.
- Clicar num rival troca o seletor de conta.

### Estados

- **Coleta inicial em andamento:** no lugar dos blocos aparece "Estamos coletando e analisando seus posts — 12 de 50", com uma barra de progresso. Os blocos que já têm dados vão aparecendo.
- **Conta própria `not_found`:** um alerta no topo, "Não encontramos @fulano ou a conta é privada", com o botão "Corrigir" (leva para Conexões).
- **Sem conta própria:** um estado vazio com "Adicione seu Instagram".
- **Período sem posts:** indicadores com "—" e um gráfico vazio com a frase "Nenhum post publicado neste período".

---

## 4. Biblioteca

- **Rota:** `/biblioteca`
- **Abas:**
  - **Meus posts** (`account.kind = own`);
  - **Rivais** (`rival`);
  - **Referências** (`reference`);
  - **Reddit**.

### 4.1 Lista de posts (abas Meus posts, Rivais e Referências)

- **Topo:**
  - campo **"Analisar link"**: cola o link de um Reel ou post → **`analyzePostUrl`**, e o resultado aparece em Referências (ou na aba do rival, se o autor já for rival);
  - campo de **busca**: busca por semelhança no conteúdo (`search_posts`);
  - botão para alternar entre grade e tabela.
- **Filtros:**

  | Filtro | Opções | Fonte |
  |---|---|---|
  | Conta | Só nas abas Rivais e Referências | `account` |
  | Formato | Reel, Carrossel, Imagem | `post.format` |
  | Período | — | `post.posted_at` |
  | Outlier | Faixas | `outlier_tier` |
  | Análise | Analisado, Analisando, Falhou | `analysis_status` |

- **Ordenação:** mais recentes, mais views, maior outlier, mais comentários.
- **Grade:** cards de post.
- **Tabela:** capa pequena, @, formato, data, views, curtidas, comentários, shares, outlier, análise, e o tema (`post_analysis.topic`).
- **Seleção múltipla:** apagar (`delete_post`) e reanalisar (`reanalyze_post`).
- **Estados:**
  - aba vazia, com uma frase por aba: "Adicione um rival em Conexões" / "Cole o link de um post acima";
  - posts em "Analisando" mostram um esqueleto no lugar do tema;
  - um link sendo analisado aparece como um card provisório com progresso.

### 4.2 Detalhe do post

Painel lateral grande ou página `/biblioteca/post/:id`.

- **Cabeçalho:** capa (clicável, abre o post no Instagram via `post.url`), @ e avatar da conta, formato, data e hora (`posted_at`), duração (`duration_seconds`, só em Reel), selo "Fixado" (`is_pinned`).
- **Métricas:** views, curtidas, comentários, shares, mais "atualizado há X" (`metrics_updated_at`).
- **Desempenho:**
  - selo de outlier grande ("5,2× a mediana");
  - a mediana usada como base (`baseline_median`), com a frase "comparado aos 20 posts anteriores de @conta".
- **Curva de crescimento:** gráfico de views, curtidas e comentários ao longo do tempo (`post_snapshot.captured_at` …), com um ponto por medição diária.
- **Legenda:** `post.caption`, recolhível.
- **Análise:** só quando `analysis_status = done`. Tem seções recolhíveis:

  | Seção | Reel | Carrossel / imagem |
  |---|---|---|
  | Transcrição | `transcript` completo, com botão copiar | — |
  | Slides | — | Lista de `slides[]`: número, papel (gancho, valor, CTA…) e texto |
  | Hook | `spoken_hook`, `hook_framework`, `hook_structure`, `text_hook` | `hook_framework` + texto do slide 1 |
  | Hook visual | `visual_hook_graphic`, `visual_hook_movement`, `visual_hook_layout`, `visual_format` | — |
  | Hook de áudio | `audio_hook_structure`, `audio_hook_specifics` | — |
  | Conteúdo | `topic`, `topic_summary`, `content_structure`, `cta` | `topic`, `topic_summary`, `content_structure`, `cta` |

  Rodapé da análise: o modelo usado (`post_analysis.model`).
- **Ações:**
  - **Criar card a partir deste post** → `createPipelineCard({ source_type, source_post_id })`. Abre a Pipeline com o card novo.
  - **Reanalisar** → `reanalyze_post`.
  - **Apagar** → `delete_post`, com confirmação.
  - **Abrir no Instagram.**
- **Estados:** "Analisando…" com esqueleto; "Falhou", mostrando `analysis_error` e o botão Reanalisar; métrica nula conforme as regras de exibição.

### 4.3 Aba Reddit

- **Filtros:** subreddit (`subreddit.name`), período, score mínimo.
- **Lista:** título, subreddit, score, número de comentários, data (`posted_at`), trecho do corpo (`body`), link para o post original.
- **Ações:** abrir no Reddit; **criar card** → `createPipelineCard({ source_type: 'reddit', source_reddit_post_id })`.
- **Estados:** nenhum subreddit → "Adicione subreddits em Conexões"; com subreddits e sem posts → "A primeira coleta roda às 4h30, ou clique em Atualizar agora" (→ `syncRedditNow`).

---

## 5. Pipeline

- **Rota:** `/pipeline`
- **Topo:** botão **"Novo card"** e os filtros: formato, fonte da ideia (`source_type`), criado por (`origin`).

### 5.1 Quadro (kanban)

- **Colunas:** Ideia · Roteiro · Pronto para gravar · Publicado (`pipeline_card.status`), cada uma com contador.
- **Card:** título, ícone de formato, selo de fonte ("Rival · @fulano", "Reddit · r/marketing", "Livre"), selo de origem ("ChatGPT", "Você"), "atualizado há X". Em Publicado, mostra também as views do post ligado.
- **Ações:**
  - arrastar entre colunas → `update_pipeline_card({ status })`;
  - reordenar dentro da coluna → `position`;
  - clicar → abre o editor (5.2).
- **Estados:**
  - pipeline vazia → "Crie seu primeiro card ou peça ideias ao seu assistente", com um link para Conectar assistente;
  - ao mover para Publicado sem post ligado, o editor abre já no seletor de post.

### 5.2 Editor do card

Modal ou painel lateral, usado também para criar um card novo.

- **Campos comuns:** título, formato (Reel/Carrossel), status, fonte da ideia (com link para o post ou para o Reddit de origem, se houver), criado por e quando.
- **Conteúdo, conforme o formato:**

  | Reel (`content`) | Carrossel (`content`) |
  |---|---|
  | Hook falado (`spoken_hook`) | Slides (`slides[]`): título e texto de cada slide; adicionar, remover e reordenar |
  | Hook na tela (`on_screen_hook`) | CTA (`cta`) |
  | Batidas (`beats[]`): lista editável e reordenável | — |
  | CTA (`cta`) | — |
  | Instruções de gravação (`recording_notes`) | — |

  Trocar o formato de um card que já tem conteúdo pede confirmação, porque o conteúdo do outro formato é descartado.
- **Post publicado:** seletor que lista os posts da minha conta publicados depois da criação do card, mais recentes primeiro. Ligar o post grava `published_post_id` e move o card para Publicado.
- **Ações:**
  - salvar → `create_pipeline_card` / `update_pipeline_card`;
  - apagar → `delete_pipeline_card`, com confirmação;
  - **"Abrir no seu assistente"** [MCP]: copia um texto pronto, por exemplo "Escreva o roteiro do card <id> no autor.ai", para colar no ChatGPT.
- **Estados:** salvamento automático com o indicador "salvo"; conflito ("Este card foi alterado pelo ChatGPT há 1 min — recarregar"), detectado pelo `updated_at`.

---

## 6. Conexões

- **Rota:** `/conexoes`
- **Quatro seções na mesma tela:**

### 6.1 Minha conta

- **Mostra:** a linha de conta completa (avatar, @, nome, seguidores, status, última sincronização), o job atual com progresso, e o último erro (`job.error`), se houver.
- **Ações:**
  - **Sincronizar agora** → `syncAccountNow`;
  - **Trocar @** → `removeAccount` + `addAccount`, com confirmação, porque apaga os posts da conta antiga.
- **Estados:**
  - `not_found` → alerta vermelho "Não encontramos @fulano ou a conta é privada" e botão "Trocar @";
  - sem conta → o mesmo formulário do Onboarding (2.1).

### 6.2 Rivais

- **Lista:** linhas de conta, mais o número de posts coletados e o selo de origem ("adicionado pelo ChatGPT").
- **Ações:**
  - adicionar (campo de @) → `addAccount({ kind: 'rival' })`;
  - sincronizar → `syncAccountNow`;
  - remover → `removeAccount`, com confirmação "Os N posts coletados de @x serão apagados";
  - clicar no rival → Biblioteca, aba Rivais, filtrada por ele.
- **Estados:** vazio → "Adicione rivais para comparar e achar ideias"; cada linha mostra o próprio progresso de ingestão.

### 6.3 Referências

- **Lista:** contas `reference` com o número de posts analisados.
- **Ações:**
  - **Promover a rival** → `addAccount({ kind: 'rival' })`, que puxa os 50 posts, com uma confirmação que explica isso;
  - remover.

### 6.4 Subreddits

- **Lista:** nome, ativo ou pausado (`subreddit.is_active`), número de posts coletados, selo de origem.
- **Ações:**
  - adicionar → `addSubreddit`;
  - ativar ou pausar → `update subreddit.is_active`;
  - remover → `removeSubreddit`;
  - **Atualizar Reddit agora** → `syncRedditNow`.

### 6.5 Histórico de coletas

Recolhível, no fim da tela.

- **Tabela:** os últimos 50 jobs (`job`), com tipo, conta, status, progresso, origem ("Automático", "ChatGPT", "Você"), início, duração e erro.

---

## 7. Telas do MCP [MCP]

### 7.1 Consentimento OAuth

- **Rota:** `/oauth/consentimento`. Sem a barra lateral.
- **Mostra:**
  - logo do autor.ai e nome do cliente que pede acesso ("ChatGPT quer acessar sua conta");
  - a conta logada ("Entrando como fulano@email — não é você?");
  - a lista do que o cliente poderá fazer: ler posts e métricas, adicionar contas e disparar coletas, criar e editar a pipeline.
- **Ações:** Permitir / Negar, usando os endpoints de aprovação do Supabase.
- **Estados:** sem login → redireciona para Login e volta para cá; pedido inválido ou expirado → mensagem de erro.

### 7.2 Conectar seu assistente

- **Rota:** `/conectar`
- **Mostra:**
  - a URL do MCP, com botão copiar;
  - passo a passo com abas: ChatGPT · Claude · Cursor/Claude Code, com capturas de tela;
  - um aviso do plano necessário ("No ChatGPT, exige Developer Mode");
  - a lista dos **prompts prontos** (`gerar_ideias`, `escrever_roteiro_reel`…) com o nome e o que cada um faz.
- **Apps conectados:** cliente, conectado em, último uso (de `mcp_audit_log`), e o botão **Revogar**.

---

## 8. Configurações

- **Rota:** `/configuracoes`
- **Projeto:** nome (`company.name`) e nicho (`company.niche`), ambos editáveis. O nicho tem o texto de ajuda: "Seu assistente usa isso para entender seu conteúdo". **Ação → `updateCompany`**.
- **Perfil:** nome (`profile.name`), editável, e e-mail, só leitura.
- **Senha:** trocar senha (Supabase Auth).
- **Zona de perigo** (fora do MVP): apagar projeto. Só aparece como item desabilitado.

---

## 9. Admin (só superadmin)

- **Rota:** `/admin`
- **Companies:**
  - tabela com nome, e-mail do dono, criada em, conta própria (@ e status), número de rivais, número de posts, último job e último acesso do dono;
  - busca por nome ou e-mail;
  - ação **"Entrar como"**: passa a operar naquela company, mostra a faixa de superadmin no topo e grava em `admin_access_log`.
- **Log de acessos:** tabela de `admin_access_log` com data, company e ação.
- **Estados:** sem companies → "Nenhum cliente ainda".

---

## 10. Navegação

```
/login ─┬─> /cadastro ─> onboarding (2.1 → 2.2 → 2.3) ─> /
        └─> /  (Dashboard)
              ├─ /biblioteca ─> detalhe do post ─> "criar card" ─> /pipeline (editor aberto)
              ├─ /pipeline ─> editor do card ─> link para o post de origem (/biblioteca/post/:id)
              ├─ /conexoes ─> rival ─> /biblioteca?aba=rivais&conta=:id
              ├─ /configuracoes
              ├─ /conectar           [MCP]
              └─ /admin ─> "entrar como" ─> / (com faixa de superadmin)
ChatGPT ─> /oauth/consentimento (─> /login se preciso) ─> volta ao ChatGPT   [MCP]
```

## 11. Ações novas no backend que este mapa exige

Elas não existem nos planos 1 e 2 e entram no plano 3, no `core` com rota no `api`, prontas para o MCP reaproveitar no plano 4:

| Ação | Tela |
|---|---|
| `createPipelineCard`, `updatePipelineCard`, `deletePipelineCard`, `reorderPipelineCard` | Pipeline |
| `reanalyzePost`, `deletePost` | Biblioteca |
| `searchPosts` (embedding da busca via Gemini) | Biblioteca |
| `updateCompany`, `updateProfile` | Onboarding, Configurações |
| `setSubredditActive` | Conexões |
| Consultas agregadas: indicadores e gráficos do Dashboard, mapa de calor, resumo de rivais | Dashboard (views SQL ou funções lidas pelo Supabase) |
| Lista de companies com contagens para o Admin | Admin |

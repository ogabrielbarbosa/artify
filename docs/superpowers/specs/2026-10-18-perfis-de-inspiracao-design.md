# Perfis de inspiração (rivais + referências numa coisa só)

Data: 2026-10-18 · Status: aprovado em conversa, aguardando revisão do spec

## Por quê

"Referências" (contas criadas quando a pessoa analisa um post avulso pelo link)
viraram uma seção e uma aba à parte, e o Gabriel não quer esse conceito
separado. A conta de quem publicou o post analisado deve aparecer junto dos
rivais, mas sem estar "cadastrada 100%" (sem coleta dos 50 posts e sem medição
diária). E "rival" passa a se chamar **perfil de inspiração**.

## Decisões

- **O banco não muda.** `account.kind` continua `own | rival | reference`,
  `card_source` continua com `reference`, a regra `account_creator_required`
  continua valendo. Nenhuma migration, nenhum job novo. `reference` passa a ser,
  só na apresentação, um "perfil de inspiração não acompanhado".
- **Renomear é só texto que a pessoa lê** (web e textos do MCP). Identificadores
  de código, valores de enum, nomes de tools, campos de saída e argumentos de
  prompt ficam como estão (clientes MCP já conectados não quebram).
- Nome longo: **"Perfis de inspiração"** (singular "Perfil de inspiração") em
  títulos, seções, abas e frases. Selo curto (badge de fonte de card/post, chip):
  **"Inspiração"**.
- Promover uma referência continua sendo `addAccount(kind: 'rival')` (cria a
  pessoa, coleta os 50 posts, entra na medição diária). Na UI o botão se chama
  **Acompanhar**.

## Web (`apps/web`)

### Conexões

- Sai a seção **Referências** (`ReferencesSection` deixa de ser usada na página
  e é removida).
- A seção **Rivais** vira **Perfis de inspiração**:
  1. Formulário de adicionar e os cartões por pessoa (`CreatorCard`), como hoje:
     são os acompanhados.
  2. Logo abaixo, se houver contas `reference`, um bloco **"Só posts
     analisados"** com a descrição "Contas de posts que você analisou pelo
     link. Não coletamos os outros posts nem acompanhamos os números." Uma linha
     por conta (avatar/nome via `ProfileTrigger`, origem, "N posts analisados")
     com **Acompanhar** e **Remover** e as mesmas confirmações que o
     `ReferencesSection` tem hoje (texto do Acompanhar: "Vamos coletar os 50
     posts mais recentes de @x e acompanhar a conta todo dia. Os posts já
     analisados continuam na Biblioteca.").
  3. O estado vazio considera os dois grupos: só mostra o `EmptyState` quando
     não há pessoa nem conta `reference`.
- A lista do bloco 2 vira um componente próprio (`AnalyzedOnlyList`, a partir do
  conteúdo atual de `ReferencesSection`), renderizado dentro do `RivalsSection`.
- O conflito em `OwnAccountSection` ("Essa conta já está em Rivais ou
  Referências") passa a "Essa conta já está em Perfis de inspiração".

### Biblioteca

- Abas: **Meus posts · Perfis de inspiração · Reddit**.
- Na URL, a aba nova é `?aba=inspiracao`. `rivais` e `referencias` (links
  antigos) são lidos como `inspiracao`; a URL gerada usa sempre `inspiracao`.
- A aba de inspiração lista posts de contas `rival` **e** `reference`: o mapa
  aba → kind passa a aba → lista de kinds e a consulta usa `in` em vez de `eq`.
  Os filtros que hoje dependem de `kind` (ex.: escolher conta) tratam a lista.
- O toast depois de analisar um link: "Ele aparece em Perfis de inspiração (ou
  em Meus posts, se for seu)."

### Demais telas

Troca de texto em tudo que mostra "rival"/"rivais"/"referência": `labels.ts`
(`accountKind` e `cardSource`: `rival` e `reference` → "Inspiração"), selo de
fonte (`source-badge`), Dashboard (`RivalsSummary`, `RecentOutliers`, página
inicial), onboarding (`StepRivals`, `OnboardingShell`), filtros e editor da
pipeline, `PostsView`, `ConsentCard`, `CompaniesTable` (admin), `layout.tsx`
(metadata) e a vitrine `/ui`.

## MCP (`packages/core/src/mcp`)

- Descrições das tools (`accounts`, `creators`, `posts`, `pipeline`,
  `workspace`), `format.ts`, `resources` e os prompts (`prompts/*.md`, depois
  `pnpm --filter @repo/core gen:md` para regenerar `markdown.generated.ts`):
  "rival" → "perfil de inspiração"; `reference` descrito como "perfil de
  inspiração não acompanhado (só posts analisados pelo link)".
- Resumo em texto do `get_workspace`: "Perfis de inspiração (N): …" e "Só posts
  analisados (N): …" no lugar de "Rivais"/"Referências". O `structuredContent`
  (`rivals`, `references`) não muda.
- Mensagens de erro das ações em `packages/core/src/actions` que a pessoa lê
  (ex.: conta já existe como rival) seguem o novo nome.

## Fora do escopo

Renomear enum, tabelas, colunas, tools, rotas da API ou arquivos/componentes;
mudar o que os jobs coletam; juntar `reference` ao `rival` no banco (opção B,
descartada).

## Testes

- Atualizar asserções de texto: `apps/web/test` (labels, connections,
  library, onboarding, dashboard), `apps/web/e2e`, `packages/core/test/mcp`.
- Novos: Conexões mostra o bloco "Só posts analisados" dentro de Perfis de
  inspiração e não mostra mais a seção Referências; Acompanhar chama
  `addAccount` com `kind: 'rival'`; Biblioteca na aba inspiração consulta
  `kind in (rival, reference)`; `?aba=referencias` e `?aba=rivais` caem em
  `inspiracao`.
- `pnpm typecheck`, `pnpm test` (stack local) e o e2e do web passam.

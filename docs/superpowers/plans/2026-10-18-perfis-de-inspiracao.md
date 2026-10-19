# Perfis de inspiração Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Juntar rivais e referências em "Perfis de inspiração" no web e nos textos do MCP, sem mudar o banco.

**Architecture:** `account.kind` continua `own | rival | reference`. Na apresentação, `rival` e `reference` são uma coisa só: a Biblioteca ganha a aba `inspiracao`, que consulta os dois kinds; Conexões mostra as `reference` num bloco "Só posts analisados" dentro da seção de perfis de inspiração; os textos trocam "rival/referência" por "perfil de inspiração" / "Inspiração".

**Tech Stack:** Next.js 16 (App Router), TanStack Query, Supabase JS, Vitest + Testing Library, Playwright; `packages/core` (zod, MCP SDK).

**Spec:** `docs/superpowers/specs/2026-10-18-perfis-de-inspiracao-design.md`

## Global Constraints

- Nenhuma migration, nenhuma mudança em `packages/db`, `packages/jobs`, `apps/api`, enums, nomes de tools, campos de `structuredContent` ou argumentos de prompt.
- Nome longo: "Perfis de inspiração" / "Perfil de inspiração". Selo curto (badge, chip, `labels.ts`): "Inspiração".
- `reference` é descrito como "perfil de inspiração não acompanhado (só posts analisados pelo link)".
- Promover = `addAccount({ input, kind: 'rival' })`; botão "Acompanhar".
- Web: lê pelo Supabase com `company_id`, escreve pela API (regra do CLAUDE.md, inalterada).
- Trabalhar no branch `perfis-de-inspiracao`, na raiz do repo. `nvm use` antes dos comandos.

## Review Focus

- Link antigo `?aba=referencias&conta=<id>` (bookmarks, toasts antigos) tem de abrir a aba de inspiração já filtrada pela conta → teste na Task 1.
- Busca semântica na aba de inspiração não pode trazer posts próprios → teste na Task 2.
- Company com só contas `reference` (nenhum rival): Conexões não pode mostrar o estado vazio "adicione…" escondendo as referências → teste na Task 3.
- Filtro de conta na aba de inspiração tem de listar rivais e referências → teste na Task 2.
- Clicar no perfil de uma `reference` em Conexões (`ProfileTrigger`) leva a `?aba=inspiracao&conta=<id>` → teste na Task 3.

---

### Task 1: Aba `inspiracao` no estado da Biblioteca

**Files:**
- Modify: `apps/web/src/lib/library-url.ts`
- Test: `apps/web/test/library/library-url.test.ts` (novo)

**Interfaces:**
- Produces:
  - `type LibraryTab = 'meus' | 'inspiracao' | 'reddit'`
  - `TAB_KINDS: Record<Exclude<LibraryTab, 'reddit'>, PostKind[]>` = `{ meus: ['own'], inspiracao: ['rival', 'reference'] }` (substitui `TAB_KIND`)
  - `KIND_TAB: Record<PostKind, Exclude<LibraryTab, 'reddit'>>` = `{ own: 'meus', rival: 'inspiracao', reference: 'inspiracao' }`
  - `parseLibraryState` lê `aba=rivais` e `aba=referencias` como `'inspiracao'`; `libraryQueryString` grava `aba=inspiracao`.

- [ ] **Step 1: Testes**

```ts
it.each(['inspiracao', 'rivais', 'referencias'])('aba=%s vira inspiracao', (aba) => {
  expect(parseLibraryState(new URLSearchParams(`aba=${aba}&conta=c1`))).toMatchObject({ tab: 'inspiracao', accountId: 'c1' })
})
it('grava sempre aba=inspiracao', () => {
  const s = parseLibraryState(new URLSearchParams('aba=referencias'))
  expect(libraryQueryString(s)).toBe('aba=inspiracao')
})
it('kinds por aba', () => {
  expect(TAB_KINDS.inspiracao).toEqual(['rival', 'reference'])
  expect(KIND_TAB.reference).toBe('inspiracao')
  expect(KIND_TAB.rival).toBe('inspiracao')
})
```

- [ ] **Step 2:** `pnpm --filter web test test/library/library-url.test.ts` → FAIL.
- [ ] **Step 3:** Implementar em `library-url.ts` (mapa `TAB_ALIAS = { rivais: 'inspiracao', referencias: 'inspiracao' }` aplicado antes do `TABS.find`). Atualizar o comentário do topo (`?aba=inspiracao&conta=…`). Corrigir aqui `apps/web/src/app/(app)/page.tsx` (`tab: 'inspiracao'`). Os usos de `TAB_KIND` na Biblioteca são da Task 2: o `typecheck` do web só precisa passar no fim da Task 2 (as duas saem em sequência).
- [ ] **Step 4:** teste → PASS.
- [ ] **Step 5:** Commit `feat(web): aba inspiracao na URL da Biblioteca`.

### Task 2: Biblioteca consulta rival + reference

**Files:**
- Modify: `apps/web/src/lib/queries/posts.ts`, `apps/web/src/app/(app)/biblioteca/page.tsx`, `apps/web/src/components/library/{LibraryTabs,PostFilters,PostsView,PostDetail}.tsx`
- Test: `apps/web/test/library/{library,linkedin,post-detail}.test.tsx`, `apps/web/e2e/{library,mobile}.spec.ts`

**Interfaces:**
- Consumes: `TAB_KINDS`, `KIND_TAB` (Task 1).
- Produces:
  - `PostFilters.kinds: PostKind[]` (no lugar de `kind`); `fetchPostsPage` usa `.in('account.kind', f.kinds)`.
  - `usePostSearch(q: string, kinds: PostKind[], platform?: PlatformFilter)`: com um kind, manda `kind` como hoje; com mais de um, não manda `kind` e descarta as linhas cujo `account.kind` não está em `kinds` (o `hits` passa a ser o número de itens que sobraram).
  - `PostFilterControls`/`AccountFilter` recebem `kinds: PostKind[]`; o filtro de conta aparece quando `!kinds.includes('own')` e usa `useAccounts(companyId)` filtrando por `kinds`.
  - `PostsView` recebe `kinds`; `EmptyTab` da inspiração: título "Adicione um perfil de inspiração em Conexões", descrição "Os posts dos perfis que você acompanha e os que você analisou pelo link entram aqui.", mesmo botão "Ir para Conexões". O estado vazio de `reference` some.
  - `LibraryTabs`: `meus` "Meus posts", `inspiracao` "Perfis de inspiração", `reddit` "Reddit".
  - Toast em `biblioteca/page.tsx:72`: "Ele aparece em Perfis de inspiração (ou em Meus posts, se for seu)."

- [ ] **Step 1: Testes** (em `library.test.tsx`, seguindo os mocks de Supabase já usados no arquivo)
  - `aba=inspiracao` consulta `account.kind` com `in` `['rival','reference']` (asserção no mock do query builder).
  - Busca semântica em `aba=inspiracao&q=x`: a API é chamada sem `kind`, e um hit cujo post é de conta `own` não aparece.
  - Filtro de conta em `aba=inspiracao` lista uma conta `rival` e uma `reference`.
  - Aba se chama "Perfis de inspiração"; não existe aba "Referências" nem "Rivais".
  - Atualizar os testes existentes que usam `aba=rivais`/`aba=referencias` (linhas 171–195, 272, 284; `linkedin.test.tsx:282`; `post-detail.test.tsx:303` → `/biblioteca?aba=inspiracao`).
- [ ] **Step 2:** `pnpm --filter web test test/library` → FAIL nos novos.
- [ ] **Step 3:** Implementar conforme Interfaces.
- [ ] **Step 4:** `pnpm --filter web test test/library && pnpm --filter web typecheck` → PASS.
- [ ] **Step 5:** e2e: `library.spec.ts:55` → `/aba=inspiracao/`, `mobile.spec.ts:22` → `aba=inspiracao`.
- [ ] **Step 6:** Commit `feat(web): Biblioteca junta rivais e referências em Perfis de inspiração`.

### Task 3: Conexões — "Só posts analisados" dentro de Perfis de inspiração

**Files:**
- Create: `apps/web/src/components/connections/AnalyzedOnlyList.tsx`
- Delete: `apps/web/src/components/connections/ReferencesSection.tsx`
- Modify: `apps/web/src/components/connections/{RivalsSection,OwnAccountSection,AddCreatorForm,Section}.tsx`, `apps/web/src/app/(app)/conexoes/page.tsx`, `apps/web/src/lib/queries/connections.ts` (só comentários/textos)
- Test: `apps/web/test/connections/connections.test.tsx`, `apps/web/e2e/connections.spec.ts`

**Interfaces:**
- Consumes: `KIND_TAB` (Task 1, via `ProfileTrigger`).
- Produces: `AnalyzedOnlyList({ accounts }: { accounts: AccountListItem[] })` — a lista e os dois `ConfirmDialog` do `ReferencesSection` atual, com:
  - Cabeçalho do bloco (h3) "Só posts analisados" e descrição "Contas de posts que você analisou pelo link. Não coletamos os outros posts nem acompanhamos os números."
  - Botão "Acompanhar" (ícone mantido), `aria-label` "Acompanhar @x"; diálogo "Acompanhar @x?" com "Vamos coletar os 50 posts mais recentes de @x e acompanhar a conta todo dia. Os posts já analisados continuam na Biblioteca."; chama `useAddAccount` com `{ input: profileInput(a), kind: 'rival' }`.
  - "Remover": igual ao de hoje.
- `RivalsSection`: título "Perfis de inspiração", descrição "Pessoas que te inspiram, no Instagram e no LinkedIn. As que você acompanha têm os posts coletados e os números do dia a dia."; carrega `useAccounts(companyId, 'reference')` e renderiza `<AnalyzedOnlyList>` abaixo dos cartões quando houver; `EmptyState` ("Adicione perfis de inspiração para comparar e achar ideias") só quando não há pessoa **nem** reference; erro de carga "Não conseguimos carregar seus perfis de inspiração. Recarregue a página."
- `OwnAccountSection`: "Essa conta já está em Perfis de inspiração".
- `AddCreatorForm`: textos visíveis com "rival" → "perfil de inspiração" (ex.: rótulo/placeholder "@ ou link do perfil de inspiração").

- [ ] **Step 1: Testes** (`connections.test.tsx`)
  - Não há heading "Referências"; há "Perfis de inspiração" e, com uma conta reference no mock, "Só posts analisados" e a linha dela.
  - "Acompanhar" + confirmar chama a API de contas com `kind: 'rival'` e o handle da reference.
  - Só reference, nenhum rival: a linha aparece e o `EmptyState` não.
  - Link do perfil da reference: `/biblioteca?aba=inspiracao&conta=<id>`; do rival também (linhas 319 e 345 atualizadas).
  - Atualizar demais asserções de texto de rivais/referências no arquivo.
- [ ] **Step 2:** `pnpm --filter web test test/connections` → FAIL.
- [ ] **Step 3:** Implementar; apagar `ReferencesSection.tsx` e tirar da página (comentário da página: "minha conta, perfis de inspiração, subreddits e histórico").
- [ ] **Step 4:** teste + `pnpm --filter web typecheck` → PASS.
- [ ] **Step 5:** e2e `connections.spec.ts`: trocar textos de seção/botões (`Referências`, `Rivais`, `Promover a rival`).
- [ ] **Step 6:** Commit `feat(web): Conexões mostra referências como perfis de inspiração só analisados`.

### Task 4: Textos do web fora da Biblioteca e de Conexões

**Files:**
- Modify: `apps/web/src/lib/labels.ts` (`accountKind.rival` e `.reference` → "Inspiração"; `cardSource.rival` e `.reference` → "Inspiração"), `apps/web/src/components/ui/source-badge.tsx`, `apps/web/src/app/(app)/page.tsx`, `apps/web/src/components/dashboard/{RivalsSummary,RecentOutliers}.tsx`, `apps/web/src/app/onboarding/page.tsx`, `apps/web/src/components/onboarding/{OnboardingShell,StepRivals}.tsx`, `apps/web/src/components/pipeline/{PipelineFilters,CardEditor,PublishedPostPicker}.tsx`, `apps/web/src/lib/queries/pipeline.ts`, `apps/web/src/components/library/PostHeader.tsx`, `apps/web/src/components/oauth/ConsentCard.tsx`, `apps/web/src/components/admin/CompaniesTable.tsx`, `apps/web/src/app/layout.tsx`, `apps/web/src/app/(dev)/ui/showcase.tsx`
- Test: `apps/web/test/{labels.test.ts,dashboard,onboarding,pipeline,admin,oauth,ui}`, `apps/web/e2e/{onboarding,pipeline,admin}.spec.ts`

**Interfaces:** nenhuma nova; só strings.

- [ ] **Step 1:** `labels.test.ts`: `accountKind.rival === 'Inspiração'`, `accountKind.reference === 'Inspiração'`, `cardSource.rival === 'Inspiração'`, `cardSource.reference === 'Inspiração'`.
- [ ] **Step 2:** `pnpm --filter web test test/labels.test.ts` → FAIL.
- [ ] **Step 3:** Trocar todo texto visível: singular "perfil de inspiração", plural "perfis de inspiração", selo "Inspiração". Concordância: "rival adicionado" → "perfil adicionado" etc. Rodar `grep -rniE "rival|rivais|referênc" apps/web/src` e conferir que o que sobra é identificador (`'rival'`, `kind`, nomes de componente/função) ou comentário técnico.
- [ ] **Step 4:** `pnpm --filter web test && pnpm --filter web typecheck` → PASS (atualizar asserções de texto que quebrarem).
- [ ] **Step 5:** Ajustar textos nos e2e afetados.
- [ ] **Step 6:** Commit `feat(web): rival vira perfil de inspiração nos textos`.

### Task 5: Textos do MCP

**Files:**
- Modify: `packages/core/src/mcp/tools/{accounts,creators,posts,pipeline,workspace}.ts`, `packages/core/src/mcp/{format,resources}.ts`, `packages/core/src/mcp/prompts/*.md` (inclui `_regras.md`, `analisar_rivais.md`, `descobrir_rivais.md`), regenerar `packages/core/src/mcp/markdown.generated.ts`
- Test: `packages/core/test/mcp/*.test.ts`, `apps/web/test/mcp-prompts.test.ts`

**Interfaces:** schemas zod, valores de enum, nomes de tools/campos/args intactos. Muda: `.describe(...)`, descrições das tools, textos de saída, `KIND_PT` (`rival: 'perfil de inspiração'`, `reference: 'perfil de inspiração (só posts analisados)'`), mensagens de `format.ts`, títulos/corpo dos prompts.

- [ ] **Step 1: Teste** em `packages/core/test/mcp/workspace.test.ts`: o texto de `get_workspace` contém `Perfis de inspiração (` e `Só posts analisados (` e não contém `Rivais (` nem `Referências (`; o `structuredContent` ainda tem `rivals` e `references`.
- [ ] **Step 2:** `pnpm --filter @repo/core test test/mcp/workspace.test.ts` (stack local de pé) → FAIL.
- [ ] **Step 3:** Trocar os textos; `pnpm --filter @repo/core gen:md`.
- [ ] **Step 4:** `pnpm --filter @repo/core test && pnpm --filter web test test/mcp-prompts.test.ts && pnpm typecheck` → PASS (atualizar asserções de texto).
- [ ] **Step 5:** Commit `feat(mcp): rival e referência viram perfil de inspiração nos textos`.

### Task 6: Verificação final

- [ ] `pnpm typecheck` → sem erros.
- [ ] `pnpm test` (stack local `creatorhub` de pé) → tudo verde.
- [ ] `pnpm build && pnpm --filter web e2e` → verde.
- [ ] `pnpm dev` e conferir em :3100: Conexões (seção e bloco "Só posts analisados"), Biblioteca (abas e `?aba=referencias` antigo), selo "Inspiração" num card da pipeline.

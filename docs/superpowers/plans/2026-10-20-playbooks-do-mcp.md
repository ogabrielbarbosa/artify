# Playbooks do MCP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O modelo da pessoa segue sozinho o método de ideias e roteiro (tool `get_playbook`), com pesquisa e origem guardadas no card e o novo playbook `desenvolver_ideia`.

**Architecture:** Duas colunas novas em `pipeline_card` (`research`, `parent_card_id`) passam por core → api → MCP → web. `get_playbook` renderiza os `PromptDef` existentes; a descoberta vem de `whenToUse` em cada prompt (instructions do servidor, descrição da tool, `get_workspace.playbooks`).

**Tech Stack:** TypeScript, Drizzle, Supabase migrations, Hono, MCP SDK, Next.js 16, vitest.

**Spec:** `docs/superpowers/specs/2026-10-20-playbooks-do-mcp-design.md`

## Global Constraints

- Node 22 (`nvm use`); testes só na stack local (`pnpm exec supabase start`, `db reset` depois da migration).
- Migration nova em `supabase/migrations/20261020000001_card_research.sql`; nunca aplicar na nuvem neste plano.
- `research` até 50 000 caracteres (acima → `invalid_body`); separador do append: `"\n\n---\n\n"`.
- `research` e `appendResearch` juntos → `invalid_body`.
- `parent_card_id` inexistente, de outra company ou igual ao próprio card → `not_found` com detail `parent_card_id`.
- O MCP nunca recebe `research` no update, só `append_research`.
- Texto para a pessoa e para o modelo em português do Brasil; nomes de tool em inglês `snake_case`.
- Depois de mexer em `.md` de `packages/core/src/mcp/{prompts,resources}`: `pnpm --filter @repo/core gen:md`.
- Commits com pathspec (árvore compartilhada), terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- Pai apagado: filho fica com `parent_card_id` nulo e continua existindo (teste na Task 2).
- `append_research` com texto só de espaços: não altera a pesquisa nem grava separador solto (teste na Task 2).
- Usuário com várias companies chamando `get_playbook` sem `company`: funciona, não pede company (teste na Task 6).
- Web salvando título enquanto a pesquisa está pendente: o merge de patches do `useCardSaver` preserva `research` (teste na Task 8).
- Outra company pedindo um card com filhos: `not_found`, sem vazar `children` (teste na Task 4).

---

### Task 1: Migration e schema

**Files:**
- Create: `supabase/migrations/20261020000001_card_research.sql`
- Modify: `packages/db/src/schema/domain.ts` (bloco `pipelineCard`, ~linha 306)
- Modify: `apps/web/src/lib/database.types.ts` (via `pnpm --filter web gen:types`)
- Test: `packages/db/test/tenancy.test.ts`

**Interfaces:**
- Produces: colunas `research text not null default ''`, `parent_card_id uuid` (FK composta `(company_id, parent_card_id)` → `pipeline_card (company_id, id)` `on delete set null (parent_card_id)`, check `parent_card_id <> id`, índice `pipeline_card_parent_card_id_idx`); Drizzle `research: text('research').notNull().default('')`, `parentCardId: uuid('parent_card_id')`.

- [ ] **Step 1:** Em `tenancy.test.ts`, teste `app_user atualiza research e parent_card_id; authenticated não`: como `app_user` (via `withUser`) `update pipeline_card set research = 'x'` passa; como `authenticated` falha com permission denied. Mais um: apagar o pai zera `parent_card_id` do filho (via adminSql).
- [ ] **Step 2:** `pnpm --filter @repo/db test test/tenancy.test.ts` → FAIL (coluna não existe).
- [ ] **Step 3:** Escreva a migration (SQL do spec §2, mais `grant update (research, parent_card_id) on public.pipeline_card to app_user;`) e o Drizzle. `pnpm exec supabase db reset`.
- [ ] **Step 4:** Teste → PASS. `pnpm --filter web gen:types`; `pnpm typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(db): pesquisa e card de origem no pipeline_card`.

### Task 2: Ações do core

**Files:**
- Modify: `packages/core/src/actions/pipeline.ts`
- Test: `packages/core/test/pipeline.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: `NewPipelineCard` + `research?: string`, `parentCardId?: string`; `updatePipelineCard(..., a)` com `research?: string` e `appendResearch?: string`; `adaptPipelineCard` copia `research` do original; `PipelineCardRow` ganha `research`, `parentCardId`. Constante exportada `MAX_RESEARCH = 50_000`.

- [ ] **Step 1:** Testes:
  - `cria com research e parentCardId` (grava os dois);
  - `parentCardId de outra company → not_found (detail parent_card_id)`; `parentCardId inexistente → not_found`;
  - `appendResearch sobre vazio grava só o texto`; `appendResearch sobre "a" grava "a\n\n---\n\nb"`; `appendResearch só com espaços não muda nada`;
  - `research substitui`; `research + appendResearch → invalid_body`; `research com 50 001 caracteres → invalid_body`;
  - `adaptPipelineCard copia research`;
  - `apagar o pai deixa o filho com parentCardId null`.
- [ ] **Step 2:** `pnpm --filter @repo/core test test/pipeline.test.ts` → FAIL.
- [ ] **Step 3:** Implemente. Validação do pai em `insertCard` (select por `id` e `company_id` dentro da transação). Append feito em SQL ou no TS a partir de `current.research` (o `lockCard` já trava a linha). `trim()` vazio no append = no-op.
- [ ] **Step 4:** Teste → PASS.
- [ ] **Step 5:** Commit `feat(core): research, appendResearch e parentCardId nos cards`.

### Task 3: API

**Files:**
- Modify: `apps/api/src/routes/pipeline.ts` (`CreateBody`, `UpdateBody`)
- Test: `apps/api/test/pipeline.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces: `POST /v1/pipeline` aceita `research?: string`, `parentCardId?: string`; `PATCH /v1/pipeline/:id` aceita `research?: string` (não `appendResearch`). Resposta do card inclui `research` e `parentCardId`.

- [ ] **Step 1:** Testes `PATCH com research grava e devolve research`; `POST com parentCardId de outra company → 404 not_found`.
- [ ] **Step 2:** `pnpm --filter @repo/api test test/pipeline.test.ts` → FAIL.
- [ ] **Step 3:** Adicione os campos aos schemas e repasse ao core.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(api): research e parentCardId na pipeline`.

### Task 4: Tools de pipeline no MCP

**Files:**
- Modify: `packages/core/src/mcp/tools/pipeline.ts`
- Test: `packages/core/test/mcp/pipeline.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces:
  - `NewCardInput` + `research?: string` ("pesquisa em markdown: fatos com fonte, o que todo mundo diz, o que ninguém destaca, dá para mostrar") e `parent_card_id?: string` ("card do qual esta variação saiu").
  - `UpdateCardInput` + `append_research?: string` ("acrescenta ao fim da pesquisa, separado por ---; nunca reescreve").
  - `CardOutput` + `research: string`, `parent_card_id: string | null`.
  - `CardItem` (list) + `parent_card_id: string | null`, `has_research: boolean`.
  - `GetCardOutput` + `research`, `parent_card_id`, `children: { id, title, status }[]` (mesma company, ordem `created_at`). O resumo em texto mostra a pesquisa (ou "Sem pesquisa.") e "Variações: N".

- [ ] **Step 1:** Testes via `call(...)`: create com `research`/`parent_card_id`; update com `append_research` duas vezes → separador; `get_pipeline_card` do pai traz `children` com o filho; usuário B pedindo o pai de A → `not_found` (a FK composta já impede filho de outra company); `list_pipeline` traz `has_research`.
- [ ] **Step 2:** `pnpm --filter @repo/core test test/mcp/pipeline.test.ts` → FAIL.
- [ ] **Step 3:** Implemente; descrições das tools em português mencionando os campos.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(mcp): pesquisa, variações e append_research nas tools de pipeline`.

### Task 5: Prompts — `whenToUse`, `desenvolver_ideia` e ajustes

**Files:**
- Modify: `packages/core/src/mcp/prompts.ts`
- Create: `packages/core/src/mcp/prompts/desenvolver_ideia.md`
- Modify: `prompts/gerar_ideias.md`, `prompts/escrever_roteiro_reel.md`, `prompts/escrever_carrossel.md`, `prompts/escrever_post_linkedin.md`
- Modify: `packages/core/src/mcp/markdown.generated.ts` (gerado)
- Test: `packages/core/test/mcp/prompts.test.ts`, `apps/web/test/mcp-prompts.test.ts`

**Interfaces:**
- Produces: `PromptDef.whenToUse: string` (uma frase "Use quando…"; obrigatória em `definePrompt`). Prompt `desenvolver_ideia` com argumentos `card_id` (opcional), `variacoes` (`int(3, 5)`, padrão 5), `plataforma`. `PROMPTS` passa a ter 9, `desenvolver_ideia` logo depois de `gerar_ideias`.

- [ ] **Step 1:** Testes:
  - lista com 9 prompts, todos com `whenToUse` não vazio;
  - `ROTEIROS.desenvolver_ideia = ['get_workspace', 'list_pipeline', 'get_pipeline_card', 'get_post', 'search_posts', 'top_outliers', 'create_pipeline_cards', 'update_pipeline_card']`;
  - `desenvolver_ideia` com `card_id` não manda chamar `list_pipeline` para escolher (o passo 2 vira "use o card `<id>`"); sem `card_id`, manda;
  - `variacoes: '6'` → `PromptArgumentError('variacoes')`;
  - `desenvolver_ideia` cita `parent_card_id`, `append_research` e "busca na web";
  - `escrever_roteiro_reel` pede 6 hooks, 2 contrários, cita `research`, `top_outliers`, `search_posts` e `parent_card_id`; `escrever_carrossel` cita `research`; `gerar_ideias` cita `research` e `desenvolver_ideia`; `escrever_post_linkedin` com `card_id` cita `research`;
  - ajuste `ROTEIROS` de `escrever_roteiro_reel`/`escrever_carrossel` para incluir `top_outliers`, `search_posts` e `create_pipeline_cards` na ordem em que aparecem.
  - web `mcp-prompts.test.ts`: contagem 9.
- [ ] **Step 2:** `pnpm --filter @repo/core test test/mcp/prompts.test.ts` → FAIL.
- [ ] **Step 3:** Escreva `desenvolver_ideia.md` seguindo o spec §3 (estrutura dos outros: título, frase de abertura, `{{regras}}`, `{{rede}}`, `## Roteiro` numerado, pedidos comuns no fim) e os ajustes do spec §4 nos outros `.md`. `whenToUse` para cada um dos 9 prompts. `pnpm --filter @repo/core gen:md`.
- [ ] **Step 4:** Testes de core e `pnpm --filter web test test/mcp-prompts.test.ts` → PASS.
- [ ] **Step 5:** Commit `feat(mcp): playbook desenvolver_ideia e roteiros com pesquisa`.

### Task 6: Tool `get_playbook`

**Files:**
- Modify: `packages/core/src/mcp/define.ts` (`ToolDef.companyFree?: boolean`; `runTool` não resolve company quando true e chama o handler com `ctx` nulo — documente no tipo)
- Create: `packages/core/src/mcp/tools/playbook.ts`
- Modify: `packages/core/src/mcp/index.ts` (registra em `TOOLS` logo depois de `get_workspace`; exporta `playbookCatalog`)
- Modify: `packages/core/src/mcp/format.ts` (códigos `missing_argument` e `invalid_args` em `ToolErrorCode` com orientação)
- Test: `packages/core/test/mcp/playbook.test.ts`

**Interfaces:**
- Consumes: Task 5 (`PROMPTS`, `whenToUse`, `PromptArgumentError`).
- Produces: `getPlaybookTool` com input `{ name: z.enum(PROMPTS.map(p => p.name)), args?: Record<string, string> }`, output `{ name, title, text }`, `annotations: { readOnlyHint: true, idempotentHint: true }`, `companyFree: true`. `playbookCatalog(): string` (linhas "- `nome`: whenToUse"), usado na descrição da tool e nas instructions. Orientação de `missing_argument`: "chame `list_pipeline`, pergunte à pessoa qual card e chame de novo com `args.card_id`".

- [ ] **Step 1:** Testes (com `makeCaller` de `helpers.ts`):
  - `get_playbook gerar_ideias` → `structuredContent.text === getPrompt('gerar_ideias').render({})` e o texto da resposta é o mesmo;
  - `name: 'nao_existe'` → `[invalid_body]`;
  - `escrever_roteiro_reel` sem `args.card_id` → `_meta.code === 'missing_argument'`;
  - `gerar_ideias` com `args.quantidade: '99'` → `invalid_args`, detail cita `quantidade`;
  - usuário com duas companies sem `company` → sucesso;
  - a descrição da tool contém todos os nomes de `PROMPTS`.
- [ ] **Step 2:** `pnpm --filter @repo/core test test/mcp/playbook.test.ts` → FAIL.
- [ ] **Step 3:** Implemente.
- [ ] **Step 4:** → PASS; `pnpm --filter @repo/core test` inteiro → PASS.
- [ ] **Step 5:** Commit `feat(mcp): tool get_playbook`.

### Task 7: Descoberta — instructions e `get_workspace.playbooks`

**Files:**
- Modify: `apps/mcp/src/app.ts` (`instructions`)
- Modify: `packages/core/src/mcp/tools/workspace.ts` (`WorkspaceOutput.playbooks`, linha no `summarizeWorkspace`)
- Test: `apps/mcp/test/protocol.test.ts`, `packages/core/test/mcp/workspace.test.ts`

**Interfaces:**
- Consumes: Task 6 (`playbookCatalog`), Task 5 (`whenToUse`).
- Produces: `instructions` = frase atual + "Antes de gerar ideias, desenvolver uma ideia, escrever roteiro ou analisar conteúdo, chame `get_playbook` com o nome certo e siga o passo a passo:" + `playbookCatalog()`. `WorkspaceOutput.playbooks: { name, title, when_to_use }[]`; resumo ganha "Playbooks (chame `get_playbook`): nome1, nome2, …".

- [ ] **Step 1:** Testes: no `initialize`, `instructions` contém `get_playbook` e `desenvolver_ideia`; `tools/list` tem `get_playbook`; `get_workspace` devolve 9 playbooks e o resumo cita `get_playbook`.
- [ ] **Step 2:** `pnpm --filter @repo/mcp test test/protocol.test.ts` e `pnpm --filter @repo/core test test/mcp/workspace.test.ts` → FAIL.
- [ ] **Step 3:** Implemente.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(mcp): instructions e get_workspace apontam para os playbooks`.

### Task 8: Web — Pesquisa e variações no editor

**Files:**
- Modify: `apps/web/src/lib/queries/pipeline.ts` (`CARD_COLUMNS` + `research, parent_card_id`; `PipelineCardFull` + `research: string`, `parentCard: { id, title } | null`, `childrenCount: number`; `CardPatch` + `research?: string`; `ApiCard` + `research`, `parentCardId`)
- Create: `apps/web/src/components/pipeline/ResearchField.tsx`
- Modify: `apps/web/src/components/pipeline/CardEditor.tsx`, `useCardSaver.ts` (`Draft` + `research`)
- Test: `apps/web/test/pipeline/pipeline.test.tsx`

**Interfaces:**
- Consumes: Task 3 (`PATCH research`), Task 1 (colunas).
- Produces: `<ResearchField value onChange />` (textarea com rótulo "Pesquisa", placeholder "Fatos, fontes, o que todo mundo está dizendo e o ângulo deste conteúdo."); editar enfileira `saver.queue({ research })` com o debounce de texto. No topo do editor, se `parentCard`: "Variação de: <título>" que abre o pai (mesmo mecanismo de abrir card do board); se `childrenCount > 0`: "N variações".

- [ ] **Step 1:** Testes: digitar na Pesquisa manda `PATCH` com `research`; editar título depois de editar a pesquisa manda os dois no mesmo patch; card com `parent_card_id` mostra "Variação de: Ideia mãe".
- [ ] **Step 2:** `pnpm --filter web test test/pipeline/pipeline.test.tsx` → FAIL.
- [ ] **Step 3:** Implemente (leia `apps/web/node_modules/next/dist/docs/` se precisar de API do Next; o componente é client e não depende dela). Pai e contagem de filhos: duas consultas no `fetchCard`, como os irmãos.
- [ ] **Step 4:** → PASS; `pnpm --filter web typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(web): pesquisa e variações no editor de card`.

### Task 9: Documentação e verificação final

**Files:**
- Modify: `CLAUDE.md` (seção MCP: `get_playbook` e `companyFree`; Deploy: a migration `20261020000001` com `db push` antes ou junto do redeploy)

- [ ] **Step 1:** Atualize o `CLAUDE.md`.
- [ ] **Step 2:** `pnpm typecheck && pnpm test` (stack local de pé) → tudo PASS; `pnpm build` → PASS.
- [ ] **Step 3:** Commit `docs: playbooks do MCP no CLAUDE.md`.

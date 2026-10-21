# Perfil de negócio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A pessoa descreve negócio, público, voz e momento (onboarding + Configurações → Meu negócio), e isso chega ao MCP (`get_business_profile`/`update_business_profile`, resumo no `get_workspace`) e à pesquisa do dia.

**Architecture:** Tabela `business_profile` 1:1 com `company` (RLS por `company_id`); `niche` continua em `company`. O `core` tem um módulo puro (opções, schema zod, formatador; sem `@repo/db`, para o web importar) e as ações; api e MCP só delegam. O `jobs` lê a tabela direto e formata as próprias linhas de prompt.

**Tech Stack:** Supabase/Postgres, Drizzle, zod, Hono, MCP SDK, Next.js 16 + TanStack Query, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-21-perfil-de-negocio-design.md`

## Global Constraints

- Migration é a fonte da verdade; Drizzle descreve (o `drift.test.ts` tem de passar). Aplicar só local nos testes; na nuvem com `supabase db push` (fora deste plano).
- Policies: select `to authenticated, app_user`; insert/update `to app_user`; usar `public.current_company_ids()` / `public.current_profile_id()`, nunca `auth.uid()`.
- O `core` escreve só via `withUser`; nenhuma tool usa service role. `jobs` lê com `createServiceDb`.
- `packages/core/src/business-profile.ts` não importa `@repo/db` nem nada de Node: é importado pelo web via `@repo/core/business-profile`.
- Chaves do patch em snake_case, iguais na api, no MCP e no web.
- Limites: textos `what_you_do`/`audience` ≤ 500, `current_situation`/`story` ≤ 1000, `cta_detail` ≤ 200, `niche` ≤ 120; itens de lista ≤ 120 caracteres; listas: `pains`/`desires`/`pillars` ≤ 5, `tones` ≤ 3, `goals` ≤ 5, `always_do`/`never_do` ≤ 10, `offers` ≤ 10, `publish_platforms` ≤ 6, `tools` ≤ 30.
- Enums: `market` `b2c|b2b|both`; `cta_kind` `link_bio|dm_keyword|site|whatsapp|follow`; `stage` `starting|growing|scaling|established`; `weekly_videos` `1|2-3|4-6|daily`.
- Textos de UI e do MCP em português do Brasil. Apify/Gemini nunca chamados em teste (fakes).
- Commits com pathspec (outras sessões dividem a árvore) e com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Patches parciais em sequência (web salva passo a passo, MCP manda um campo só): o segundo patch não pode zerar o que o primeiro gravou. → teste em Task 3 (`keeps fields not in the patch`).
2. "+ outro" repetindo uma opção com outra caixa ("notion" e "Notion") ou com espaços: vira um item só. → teste em Task 2 (`normalizePatch dedupes case-insensitively`).
3. Superadmin dentro de outra company: grava na company do `ctx`, não na própria. → teste em Task 3 (`platform admin writes to the acting company`).
4. Recarregar no meio do onboarding (`/onboarding?passo=4`) mantém o passo e os valores já salvos. → teste em Task 9 (`keeps step and values after reload`).
5. Company sem linha em `business_profile` (todo mundo hoje): leituras devolvem perfil vazio, sem erro, no MCP, na pesquisa e no web. → testes em Tasks 3, 5 e 6 (`empty profile when no row`).

---

### Task 1: Tabela `business_profile` (migration + Drizzle + RLS)

**Files:**
- Create: `supabase/migrations/20261021000001_business_profile.sql`
- Modify: `packages/db/src/schema/domain.ts` (nova `businessProfile`)
- Create: `packages/db/test/business-profile.test.ts`

**Interfaces:**
- Produces: `schema.businessProfile` (Drizzle; colunas camelCase: `companyId, whatYouDo, market, offers, ctaKind, ctaDetail, publishPlatforms, tools, audience, pains, desires, pillars, tones, goals, alwaysDo, neverDo, stage, weeklyVideos, currentSituation, story, updatedAt, updatedBy`).

- [ ] **Step 1: Write the failing test** em `packages/db/test/business-profile.test.ts`, no estilo de `research.test.ts` (`createTestUser`, `withUser`, `asAuthenticated`, `pgErrorOf`):
  - `app_user inserts and updates own company row` → `withUser(sql, a.userId, tx => tx.insert(schema.businessProfile).values({ companyId: a.companyId, whatYouDo: 'x', updatedBy: a.userId }))` passa; update depois passa.
  - `app_user cannot write another company` → insert com `companyId: b.companyId` como `a` falha com mensagem contendo `row-level security`.
  - `authenticated reads own, not other` → `asAuthenticated(a.userId, 'select company_id from business_profile')` só traz a de `a`.
  - `authenticated cannot write` → insert como `authenticated` falha com `permission denied`.
  - `updated_by must be the caller` → insert com `updatedBy: b.userId` como `a` falha (`row-level security`).
  - `checks enums and list sizes` → `market: 'x'` falha com `business_profile_market_check`; `tones: ['a','b','c','d']` falha com `business_profile_tones_check`.
  - `cascade on company delete` → apagar a company (adminSql) apaga a linha.

- [ ] **Step 2: Run it to see it fail**
  Run: `pnpm --filter @repo/db test test/business-profile.test.ts`
  Expected: FAIL (`relation "business_profile" does not exist` / `schema.businessProfile` undefined).

- [ ] **Step 3: Write the migration.** `company_id uuid primary key references public.company(id) on delete cascade`; textos nulos; arrays `text[] not null default '{}'`; `updated_at timestamptz not null default now()`; `updated_by uuid references public.profile(id) on delete set null`. Constraints nomeadas `business_profile_<col>_check`: enums com `in (...)`, arrays com `cardinality(col) <= N` (limites das Global Constraints). `enable row level security`; policies `business_profile_select` (`to authenticated, app_user`, `using company_id in (select public.current_company_ids())`), `business_profile_insert` (`to app_user`, `with check` company + `(updated_by is null or updated_by = (select public.current_profile_id()))`), `business_profile_update` (`to app_user`, mesma regra em `using`/`with check`). Grants: `select` a `authenticated, app_user`; `insert, update (todas as colunas menos company_id no update)` a `app_user`. Comentário no topo explicando 1:1 e que o `niche` fica em `company`.

- [ ] **Step 4: Add `businessProfile` ao Drizzle** em `packages/db/src/schema/domain.ts`, seguindo as outras tabelas (`text('...').array().notNull().default(sql\`'{}'\`)` para os arrays).

- [ ] **Step 5: Run**
  Run: `pnpm exec supabase db reset && pnpm --filter @repo/db test test/business-profile.test.ts test/drift.test.ts`
  Expected: PASS.

- [ ] **Step 6: Regenerate web types**
  Run: `pnpm --filter @repo/db build && pnpm --filter web gen:types`
  Expected: `apps/web/src/lib/database.types.ts` tem `business_profile`.

- [ ] **Step 7: Commit** (migration, `domain.ts`, teste, `database.types.ts`): `feat(db): tabela business_profile com RLS por company`.

---

### Task 2: Módulo puro `business-profile` no core

**Files:**
- Create: `packages/core/src/business-profile.ts`
- Modify: `packages/core/package.json` (export `./business-profile` → `dist/business-profile.{js,d.ts}`), `packages/core/src/index.ts` (reexporta)
- Test: `packages/core/test/business-profile.test.ts`

**Interfaces:**
- Produces:
  - Constantes `MARKETS`, `CTA_KINDS`, `STAGES`, `WEEKLY_VIDEOS` (tuplas `as const` dos enums) e `BUSINESS_LIMITS` (objeto com os limites das Global Constraints).
  - Opções de UI: `OFFER_OPTIONS`, `PUBLISH_PLATFORM_OPTIONS`, `TOOL_OPTIONS`, `TONE_OPTIONS`, `GOAL_OPTIONS`, `ALWAYS_DO_SUGGESTIONS`, `NEVER_DO_SUGGESTIONS` (`readonly string[]`, textos exatos do spec) e rótulos `MARKET_LABELS`, `CTA_KIND_LABELS`, `STAGE_LABELS`, `WEEKLY_VIDEOS_LABELS` (`Record<enum, string>`, ex.: `starting: 'Começando'`, `link_bio: 'Link na bio'`, `daily: 'Todo dia'`, `both: 'Ambos'`).
  - `BusinessProfilePatch`: `z.object({...}).strict()` com todas as chaves opcionais; textos `z.string().max(n).nullable()`, enums `z.enum(...).nullable()`, listas `z.array(z.string().max(120)).max(n)`; `niche` incluso.
  - `type BusinessProfilePatch = z.infer<...>`.
  - `type BusinessProfile` = todas as chaves (snake_case) com valor concreto (textos/enums `string | null`, listas `string[]`) + `niche: string | null` + `updated_at: string | null`.
  - `EMPTY_BUSINESS_PROFILE: BusinessProfile`.
  - `normalizePatch(p: BusinessProfilePatch): BusinessProfilePatch` — apara textos (vazio → `null`), apara itens, remove vazios, deduplica sem caixa mantendo o primeiro.
  - `isBusinessProfileFilled(p: BusinessProfile): boolean` — `what_you_do` e `audience` não vazios.
  - `businessProfileToText(p: BusinessProfile): string` — markdown com seções `## Negócio`, `## Público`, `## Voz`, `## Momento`, cada linha só se o campo tiver valor; enums pelos rótulos; vazio total → `'Perfil de negócio não preenchido.'`.

- [ ] **Step 1: Write the failing tests**
  - `normalizePatch trims and nulls empty text` → `{ what_you_do: '  ' }` → `{ what_you_do: null }`.
  - `normalizePatch dedupes case-insensitively` → `{ tools: [' Notion', 'notion', '', 'n8n'] }` → `{ tools: ['Notion', 'n8n'] }`.
  - `patch rejects over-limit lists and unknown keys` → `BusinessProfilePatch.safeParse({ tones: ['a','b','c','d'] }).success === false`; `{ foo: 1 }` falha.
  - `toText only includes filled fields` → perfil com só `what_you_do: 'Ensino automação'` e `tones: ['Direto']` contém `Ensino automação` e `Direto`, não contém `## Momento`.
  - `toText uses labels for enums` → `stage: 'growing'` gera `Crescendo`.
  - `toText of empty profile` → `'Perfil de negócio não preenchido.'`.

- [ ] **Step 2: Run** `pnpm --filter @repo/core test test/business-profile.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3: Implement** o módulo (só `zod`).
- [ ] **Step 4: Run** de novo → PASS; `pnpm --filter @repo/core typecheck` → sem erro.
- [ ] **Step 5: Commit**: `feat(core): opções, schema e formatador do perfil de negócio`.

---

### Task 3: Ações `getBusinessProfile` / `updateBusinessProfile`

**Files:**
- Create: `packages/core/src/actions/business-profile.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/business-profile-actions.test.ts` (setup copiado de `workspace.test.ts`)

**Interfaces:**
- Consumes: Task 1 `schema.businessProfile`; Task 2 `BusinessProfilePatch`, `normalizePatch`, `BusinessProfile`, `EMPTY_BUSINESS_PROFILE`.
- Produces:
  - `getBusinessProfile(deps: ActionDeps, ctx: RequestContext): Promise<BusinessProfile>` — lê `company.niche` + a linha (se houver) via `withUser`; sem linha → `{ ...EMPTY_BUSINESS_PROFILE, niche }`.
  - `updateBusinessProfile(deps: ActionDeps, ctx: RequestContext, patch: BusinessProfilePatch): Promise<BusinessProfile>` — `BusinessProfilePatch.safeParse` (falha → `ActionError('invalid_body', <primeira mensagem>)`), `normalizePatch`, patch vazio → `ActionError('invalid_body', 'nada para alterar')`. Numa só `withUser`: se `niche` presente, `update company set niche` (0 linhas → `ActionError('not_found')`); se houver outros campos, `insert ... on conflict (company_id) do update set <só as chaves do patch>, updated_at = now(), updated_by = ctx.userId`. Devolve `getBusinessProfile` lido na mesma transação.

- [ ] **Step 1: Write the failing tests**
  - `empty profile when no row` → `getBusinessProfile` de usuário novo `toEqual({ ...EMPTY_BUSINESS_PROFILE, niche: null })`.
  - `creates row and returns it` → patch `{ what_you_do: 'Ensino IA', tones: ['Direto'] }` devolve esses valores e `updated_at` não nulo.
  - `keeps fields not in the patch` → patch `{ what_you_do: 'A' }` depois `{ audience: 'B' }` → resultado tem `what_you_do: 'A'` e `audience: 'B'`.
  - `niche goes to company` → patch `{ niche: ' IA ' }` → `select niche from company` = `'IA'` e nenhuma linha criada em `business_profile` (adminSql).
  - `rejects empty and invalid patches` → `{}` → `invalid_body`; `{ stage: 'x' }` → `invalid_body`.
  - `isolated between companies` → `a` grava; `getBusinessProfile` de `b` continua vazio.
  - `platform admin writes to the acting company` → admin (`is_platform_admin` via adminSql) com `ctx` `companyId: b.companyId, actingAsAdmin: true` grava; a linha é de `b`, e a company do admin segue vazia.

- [ ] **Step 2: Run** `pnpm --filter @repo/core test test/business-profile-actions.test.ts` → FAIL.
- [ ] **Step 3: Implement** em `actions/business-profile.ts`; mapeamento snake ↔ camel numa tabela local (`const COLS = { what_you_do: 'whatYouDo', ... } as const`).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit**: `feat(core): ações do perfil de negócio`.

---

### Task 4: `PATCH /v1/business-profile`

**Files:**
- Modify: `apps/api/src/routes/workspace.ts`
- Test: `apps/api/test/workspace.test.ts`

**Interfaces:**
- Consumes: Task 3 `updateBusinessProfile`.
- Produces: `PATCH /v1/business-profile` com corpo `BusinessProfilePatch` → `200 { business_profile: BusinessProfile }`; corpo inválido → `400 invalid_body` (o `readBody` com `z.record(z.unknown())`; a validação fina é do core).

- [ ] **Step 1: Write the failing tests** (estilo dos testes de `/v1/company` no mesmo arquivo): `patches business profile` (200 e `business_profile.what_you_do === 'X'`); `rejects invalid patch` (`{ tones: 'Direto' }` → 400 `invalid_body`); `rejects oauth token` não é necessário (middleware já testado).
- [ ] **Step 2: Run** `pnpm --filter @repo/api test test/workspace.test.ts` → FAIL (404).
- [ ] **Step 3: Implement** a rota em `workspaceRoutes`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit**: `feat(api): PATCH /v1/business-profile`.

---

### Task 5: MCP — tools, `get_workspace` e playbooks

**Files:**
- Create: `packages/core/src/mcp/tools/business-profile.ts`
- Modify: `packages/core/src/mcp/index.ts` (registra em `TOOLS` logo após `get_workspace`), `packages/core/src/mcp/tools/workspace.ts`, `packages/core/src/mcp/prompts/_regras.md`, `packages/core/src/mcp/prompts/{gerar_ideias,desenvolver_ideia,escrever_roteiro_reel,escrever_carrossel,escrever_post_linkedin,pesquisa_do_dia}.md`
- Test: `packages/core/test/mcp/business-profile.test.ts`, `packages/core/test/mcp/workspace.test.ts`, `packages/core/test/mcp/prompts.test.ts`

**Interfaces:**
- Consumes: Tasks 2 e 3.
- Produces:
  - `getBusinessProfileTool` (`get_business_profile`, input `{}`, output `BusinessProfile` em zod, `readOnlyHint`), summary = `businessProfileToText`.
  - `updateBusinessProfileTool` (`update_business_profile`, input = `BusinessProfilePatch`, output igual, `idempotentHint`); descrição: só grave o que a pessoa confirmou na conversa.
  - `WorkspaceOutput.business_profile: { filled: boolean, summary: string | null }` (`summary` = `businessProfileToText` quando houver algum campo, senão `null`); `summarizeWorkspace` ganha a linha `Perfil de negócio: preenchido — chame \`get_business_profile\` antes de criar ideias ou roteiros.` ou `Perfil de negócio: não preenchido (peça à pessoa ou use \`update_business_profile\`).`
  - `_regras.md`: novo item logo após o de `get_workspace`: "Antes de gerar ideias, roteiros ou posts, chame `get_business_profile` e siga o tom, o sempre/nunca fazer, a oferta e o CTA da pessoa."

- [ ] **Step 1: Write the failing tests** (helpers de `test/mcp/helpers.ts`):
  - `get_business_profile returns empty profile when no row` → `data` igual a `EMPTY_BUSINESS_PROFILE` com `niche` da company.
  - `update_business_profile saves and is isolated` → grava como `a`; `get_business_profile` como `b` segue vazio.
  - `update_business_profile rejects over-limit` → `tones` com 4 → `isError: true`, `_meta.code === 'invalid_args'`.
  - `get_workspace includes business profile summary` → antes `filled: false, summary: null`; depois de gravar `what_you_do` e `audience`, `filled: true` e o texto do summary do workspace contém `get_business_profile`.
  - `prompts mention get_business_profile` → os 6 prompts listados (texto montado por `getPrompt`) contêm `get_business_profile`.
- [ ] **Step 2: Run** `pnpm --filter @repo/core test test/mcp` → FAIL.
- [ ] **Step 3: Implement** as tools, o campo no `getWorkspace` (consulta reaproveitando `getBusinessProfile` não serve dentro da mesma transação: leia a linha com o `tx` já aberto) e os textos dos prompts (um passo "0. Leia o perfil" em cada um).
- [ ] **Step 4: Run** `pnpm --filter @repo/core test` e `pnpm --filter @repo/mcp test` → PASS (o `protocol.test.ts` do mcp pode listar as tools: atualize a lista esperada).
- [ ] **Step 5: Commit**: `feat(mcp): get/update_business_profile e perfil no get_workspace`.

---

### Task 6: Pesquisa do dia usa o perfil

**Files:**
- Modify: `packages/jobs/src/research/types.ts`, `context.ts`, `plan.ts`, `evaluate.ts`
- Create: `packages/jobs/src/research/business.ts`
- Test: `packages/jobs/test/research-steps.test.ts`

**Interfaces:**
- Produces:
  - `ResearchContext.business: ResearchBusiness | null`, com `type ResearchBusiness = { whatYouDo, audience: string | null; pains, desires, pillars, goals, neverDo: string[] }`.
  - `businessLines(b: ResearchBusiness | null): string` em `business.ts` — bloco `Negócio da pessoa:` com linhas `- O que faz:`, `- Público:`, `- Dores:`, `- Desejos:`, `- Pilares:`, `- Objetivo:`, `- Nunca fazer:` (só as preenchidas); `null` ou tudo vazio → `'Negócio da pessoa: (não informado)'`.
- `plan.ts` (`contextText`) e `evaluate.ts` (`evaluationText`) incluem `businessLines(ctx.business)` logo após a linha do nicho. Critério de `null` do `loadResearchContext` e filtro do cron não mudam.

- [ ] **Step 1: Write the failing tests** em `research-steps.test.ts`:
  - `context includes business profile` → com linha (adminSql insert) `what_you_do: 'Ensino IA'`, `pains: '{tempo}'` → `ctx.business.whatYouDo === 'Ensino IA'` e `pains` `['tempo']`.
  - `empty profile when no row` → `ctx.business === null`.
  - `plan and evaluation prompts carry business lines` → com o fake do Gemini que captura o `text`, rodar `planResearch` e `evaluateResearch`: os dois `text` contêm `- Público: devs` e `- Nunca fazer: clickbait`.
- [ ] **Step 2: Run** `pnpm --filter @repo/jobs test test/research-steps.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter @repo/jobs test` → PASS.
- [ ] **Step 5: Commit**: `feat(jobs): pesquisa do dia lê o perfil de negócio`.

---

### Task 7: Componentes `ChipGroup` e `ListInput`

**Files:**
- Create: `apps/web/src/components/ui/chip-group.tsx`, `apps/web/src/components/ui/list-input.tsx`
- Modify: `apps/web/src/components/ui/index.ts`
- Test: `apps/web/test/ui/chip-group.test.tsx`, `apps/web/test/ui/list-input.test.tsx`

**Interfaces:**
- Produces:
  - `ChipGroup(props: { label: string; helper?: string; options: readonly { value: string; label: string }[] | readonly string[]; value: string[]; onChange(v: string[]): void; multiple?: boolean /* padrão true */; max?: number; allowOther?: boolean; error?: string })`. Única (`multiple={false}`): clicar o escolhido desmarca. Valores fora de `options` aparecem como chips removíveis. "+ outro" abre um input inline; Enter adiciona (aparado, sem duplicar sem caixa). No `max`, opções não marcadas ficam `disabled` e o helper diz `Até {max}`. Chips são `button` com `aria-pressed`; o grupo é `role="group"` com `aria-label={label}`.
  - `ListInput(props: { label: string; helper?: string; value: string[]; onChange(v: string[]): void; max: number; suggestions?: readonly string[]; placeholder?: string; maxLength?: number /* padrão 120 */ })`. Enter adiciona; cada item tem botão remover (`aria-label="Remover {item}"`); sugestões não usadas aparecem como chips "+ {texto}"; no `max` o input fica desabilitado.
  - Estilo reaproveita os tokens do `filter-chip.tsx`/`button.tsx` (`focusRing`).

- [ ] **Step 1: Write the failing tests** (testing-library, como `test/ui/button.test.tsx`):
  - `toggles options` → clicar "Notion" chama `onChange(['Notion'])`; com `['Notion']`, clicar de novo → `[]`.
  - `single mode replaces` → `multiple={false}`, valor `['b2c']`, clicar "B2B" → `['b2b']`.
  - `respects max` → `max={3}` com 3 marcados: opção não marcada tem `disabled`.
  - `adds other without case duplicates` → "+ outro", digitar `notion` + Enter com `['Notion']` → `onChange` não é chamado.
  - `ListInput adds on Enter and removes` → digitar `tempo` + Enter → `['tempo']`; clicar `Remover tempo` → `[]`.
  - `ListInput suggestion click adds` → clicar `+ Palavrão` → `['Palavrão']`, e a sugestão some.
- [ ] **Step 2: Run** `pnpm --filter web test test/ui/chip-group.test.tsx test/ui/list-input.test.tsx` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit**: `feat(web): ChipGroup e ListInput`.

---

### Task 8: Formulários do perfil e Configurações → Meu negócio

**Files:**
- Create: `apps/web/src/lib/queries/business-profile.ts`, `apps/web/src/components/business/BusinessSections.tsx`, `apps/web/src/components/settings/BusinessForm.tsx`
- Modify: `apps/web/src/components/settings/ProjectForm.tsx` (tira o Nicho), `apps/web/src/app/(app)/configuracoes/page.tsx` (`BusinessForm` antes de `ProjectForm`)
- Test: `apps/web/test/settings/business.test.tsx`, ajustar `apps/web/test/settings/settings.test.tsx`

**Interfaces:**
- Consumes: Task 2 (`@repo/core/business-profile`), Task 4 (rota), Task 7.
- Produces:
  - `useBusinessProfile(): UseQueryResult<BusinessProfile>` — PostgREST `business_profile` `.eq('company_id', companyId).maybeSingle()` + `niche` do `useWorkspace()`; sem linha → `EMPTY_BUSINESS_PROFILE`. Chave `['business-profile', companyId]`.
  - `useUpdateBusinessProfile(): UseMutationResult<{ business_profile: BusinessProfile }, ApiError, BusinessProfilePatch>` — `apiFetch('/v1/business-profile', { method: 'PATCH', json, companyId })`; invalida `['business-profile', companyId]` e `['me']` (o nicho).
  - Em `BusinessSections.tsx`, quatro componentes controlados `BusinessStep`, `AudienceStep`, `VoiceStep`, `MomentStep`, cada um `{ value: BusinessProfile; onChange(patch: Partial<BusinessProfile>): void; errors?: Partial<Record<keyof BusinessProfile, string>> }`, com os campos, rótulos e opções da tabela do spec (CTA = `ChipGroup` único + `Input` "Detalhe do CTA"). Exporta `requiredErrors(step: 'business' | 'audience', v: BusinessProfile)` → `{ niche: 'Informe seu nicho', what_you_do: 'Conte o que você faz' }` / `{ audience: 'Descreva seu público' }` para os vazios.
  - `BusinessForm`: `SettingsSection` com `id="meu-negocio"` (adicione a prop `id` ao `SettingsSection` se não existir), título "Meu negócio" ("O que seu assistente usa para escrever com a sua cara.") com os 4 blocos e um "Salvar" que manda só as chaves alteradas; toast `Perfil salvo`; erro → `Alert` como no `ProjectForm`.

- [ ] **Step 1: Write the failing tests** (mocks de Supabase e api como em `settings.test.tsx`):
  - `loads empty profile and saves only changed keys` → digitar em "O que você faz", clicar Salvar → `apiFetch` chamado com `'/v1/business-profile'` e `json` `{ what_you_do: '...' }`.
  - `requiredErrors flags empty required fields` → unitário.
  - `project form no longer has niche` → `settings.test.tsx` não acha `Nicho` no Projeto; acha em Meu negócio.
- [ ] **Step 2: Run** `pnpm --filter web test test/settings` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; `pnpm --filter web typecheck` → sem erro.
- [ ] **Step 5: Commit**: `feat(web): Meu negócio nas Configurações`.

---

### Task 9: Onboarding em 6 passos e banner da home

**Files:**
- Modify: `apps/web/src/app/onboarding/page.tsx`, `apps/web/src/components/onboarding/StepOwnAccount.tsx` (tira o Nicho do passo 1), `apps/web/src/components/onboarding/OnboardingShell.tsx` (total de passos 6), `apps/web/src/app/(app)/page.tsx` (banner)
- Create: `apps/web/src/components/onboarding/StepBusiness.tsx` (um componente para os passos 3–6), `apps/web/src/components/home/BusinessProfileBanner.tsx`
- Test: `apps/web/test/onboarding/business.test.tsx`, `apps/web/e2e/onboarding.spec.ts`

**Interfaces:**
- Consumes: Task 8 (`useBusinessProfile`, `useUpdateBusinessProfile`, `BusinessStep`… , `requiredErrors`), `isBusinessProfileFilled` (Task 2).
- Produces:
  - `stepFrom` limita a `1..6`. Passo 2 troca "Concluir" por "Continuar" → passo 3. Títulos: 3 "Seu negócio", 4 "Seu público", 5 "Sua voz", 6 "Seu momento"; o 6 tem "Concluir" → `/`.
  - `StepBusiness({ step: 3|4|5|6, onDone(): void })`: estado local inicializado de `useBusinessProfile`; "Continuar" valida `requiredErrors` (passos 3 e 4) e, se ok, manda `PATCH` só com as chaves alteradas (nenhuma alterada → só avança); `onSkip` nos passos 5 e 6.
  - `BusinessProfileBanner`: na home, quando `!isBusinessProfileFilled(profile)`; texto "Complete seu perfil de negócio" / "Seu assistente escreve melhor quando sabe o que você faz, para quem e como você fala." e link `/configuracoes#meu-negocio`; botão fechar grava `autorai:business-banner-dismissed:{companyId}` no `localStorage` (try/catch).

- [ ] **Step 1: Write the failing tests**
  - vitest `step 3 blocks without required fields` → Continuar vazio mostra `Conte o que você faz` e não chama a api.
  - vitest `step 3 saves only changed keys and advances` → preencher nicho e "O que você faz" → `PATCH` com `{ niche, what_you_do }`, `router.replace('/onboarding?passo=4')`.
  - vitest `steps 5 and 6 can be skipped`.
  - vitest `banner hides when filled or dismissed`.
  - e2e `onboarding.spec.ts`: completa os 6 passos (marca "Direto", adiciona uma dor) e confere em `/configuracoes` os valores; `keeps step and values after reload` → no passo 4, `page.reload()` mantém `?passo=4` e, voltando ao 3, o "O que você faz" salvo.
- [ ] **Step 2: Run** `pnpm --filter web test test/onboarding` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test` → PASS; `pnpm build && pnpm --filter web e2e e2e/onboarding.spec.ts` → PASS (stack local de pé).
- [ ] **Step 5: Commit**: `feat(web): onboarding com perfil de negócio e banner na home`.

---

### Task 10: Docs e verificação final

**Files:**
- Modify: `CLAUDE.md` (seção MCP: `get_business_profile`/`update_business_profile` e `business_profile` no `get_workspace`; Pesquisa do dia: o contexto inclui o perfil; Pendente antes de produção: aplicar `20261021000001_business_profile.sql` com `db push`, só soma), `apps/web/e2e/seed.ts` (preenche um perfil de negócio para `dev@teste.dev`)

- [ ] **Step 1:** Editar os docs e o seed.
- [ ] **Step 2: Run** `pnpm typecheck && pnpm test` → tudo PASS (colar a saída final no relatório).
- [ ] **Step 3: Commit**: `docs: perfil de negócio no CLAUDE.md e no seed`.

# Catálogo global de perfis + drawer de perfis de inspiração — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Todo perfil que entra em qualquer company vira uma linha num catálogo global (`social_profile`) ligado por `account.social_profile_id`, com uma função de sugestão pronta; e o formulário inline de Perfis de inspiração vira um botão que abre um drawer de adicionar vários perfis de uma rede.

**Architecture:** Migration cria `social_profile` (global, RLS sem policies), a FK na `account`, um trigger `security definer` que cataloga em todo insert, o backfill e a função `suggest_social_profiles`. O worker (`refreshProfile`) completa o catálogo com `external_id`/nome/foto/seguidores e resolve troca de @. No web, `AddProfilesDrawer` substitui `AddCreatorForm`, com a lógica de linhas em funções puras.

**Tech Stack:** Postgres/Supabase (migrations SQL), Drizzle, postgres.js, vitest, Next.js 16 + React, Radix (Drawer/Segmented do kit), Playwright.

**Spec:** `docs/superpowers/specs/2026-10-19-catalogo-de-perfis-design.md`

## Global Constraints

- Branch `catalogo-de-perfis`, trabalho na raiz do repo (sem worktree). `nvm use` (Node 22) antes de tudo.
- Testes só na stack local (`pnpm exec supabase start`; `pnpm exec supabase db reset` depois de cada migration nova). Nunca rodar nada contra a nuvem; não fazer `db push`.
- Migration é a fonte da verdade; o Drizzle descreve (o `drift.test.ts` pega divergência).
- `social_profile`: RLS ligada, **nenhuma policy e nenhum grant** a `authenticated`/`app_user`. Nunca apagado por cascade.
- `suggest_social_profiles`: `execute` só para `service_role` e `postgres`; mínimo de **2** companies vizinhas por candidato; nunca devolve company.
- Texto de UI em pt-BR, exatamente como no spec: "Adicionar perfis", "Adicionar perfis de inspiração", "Adicionar N perfis", "N perfis adicionados. Coletando os posts.", "Não reconhecemos esse perfil", "Esse link é do LinkedIn", "Esse link é do Instagram", "Repetido", "Essa é a sua conta".
- Identificadores de código em inglês como o resto do repo; comentários curtos em pt-BR, no estilo dos arquivos vizinhos.
- Handles nos testes de banco são únicos por rodada (`..._${userId.slice(0, 8)}`): o catálogo é global e não é limpo entre testes.

## Review Focus

1. **Perfil já catalogado por outra company com outro kind** (ex.: é `own` de X e vira `rival` de Y): tem de reaproveitar a mesma linha — teste na Task 1.
2. **Handle de um perfil liberado e reutilizado por outra pessoa** (`external_id` diferente no mesmo @): não pode sobrescrever o `external_id` do antigo — teste na Task 3.
3. **Colar uma lista com linhas em branco, espaços e vírgulas misturados**: só itens não vazios viram linhas — teste na Task 4.
4. **No modo LinkedIn, colar só o identificador (`juliana-smile`)**: vira `https://www.linkedin.com/in/juliana-smile` e é aceito; `@fulano` no modo LinkedIn é "Não reconhecemos esse perfil" — teste na Task 4.
5. **Clicar em enviar duas vezes / enviar durante envio**: o botão fica `loading` e não duplica POSTs — teste na Task 5.

---

### Task 1: Tabela `social_profile`, FK, trigger e backfill

**Files:**
- Create: `supabase/migrations/20261019000001_catalogo_perfis.sql`
- Modify: `packages/db/src/schema/domain.ts` (tabela `socialProfile`, coluna `socialProfileId` em `account`)
- Test: `packages/db/test/catalogo.test.ts`

**Interfaces:**
- Produces: tabela `public.social_profile (id, platform, handle, external_id, display_name, avatar_path, followers, first_seen_at, last_seen_at)`; `account.social_profile_id uuid null references social_profile(id) on delete set null`; Drizzle `schema.socialProfile` e `schema.account.socialProfileId`; função `public.link_social_profile()` (trigger).

- [ ] **Step 1: Escrever os testes que falham** em `catalogo.test.ts`, no estilo de `perfil.test.ts` (`createTestUser`, `creatorFor`, `adminSql`, `withUser`):
  - `insert de account cria social_profile e liga`: insere `rival` instagram `cat_${id8}` → `account.social_profile_id` não nulo; `social_profile` com `platform='instagram'`, `handle` igual.
  - `outra company com o mesmo perfil reaproveita a linha, mesmo com outro kind`: A tem `own` `x`, B adiciona `rival` `x` → mesmo `social_profile_id`; `count(*) from social_profile where handle = x` = 1.
  - `mesmo handle em redes diferentes são perfis diferentes`.
  - `apagar a account e a company mantém o social_profile` (`deleteTestUsers` da company → linha continua).
  - `authenticated e app_user não leem social_profile`: `withUser(sql, a.userId, tx => tx.execute(select * from social_profile))` lança erro de permissão (use o `pgErrorOf` copiado de `perfil.test.ts`, espera `permission denied`); idem via `asAuthenticated`.
  - `app_user não escreve social_profile_id` (update via `withUser` → `permission denied`).

- [ ] **Step 2: Rodar e ver falhar**
  Run: `pnpm --filter @repo/db test test/catalogo.test.ts` — FAIL (`relation "social_profile" does not exist`).

- [ ] **Step 3: Escrever a migration**
  - `create table public.social_profile` com as colunas do spec; `unique (platform, handle)`; `create unique index social_profile_external_id on social_profile (platform, external_id) where external_id is not null`; `alter table ... enable row level security`; `revoke all on social_profile from anon, authenticated, app_user`.
  - `alter table account add column social_profile_id uuid references public.social_profile (id) on delete set null`; `create index account_social_profile_id on account (social_profile_id)`.
  - **Backfill** (antes do trigger), como no spec: agrupar por `(platform, coalesce(external_id, handle))`, escolher a conta de `last_synced_at desc nulls last, created_at desc` de cada grupo para handle/external_id/display_name/avatar_path, `insert ... on conflict (platform, handle) do nothing` processando primeiro os grupos com `external_id`, e então `update account set social_profile_id` casando por `external_id` quando houver, senão por `(platform, handle)`.
  - Função `public.link_social_profile() returns trigger language plpgsql security definer set search_path = public`: `insert into social_profile (platform, handle) values (new.platform, new.handle) on conflict (platform, handle) do update set last_seen_at = now() returning id into new.social_profile_id; return new;`. `revoke execute ... from public`.
  - `create trigger account_link_social_profile before insert or update of handle, platform on account for each row execute function link_social_profile()`.

- [ ] **Step 4: Drizzle** — `socialProfile` em `domain.ts` com as mesmas colunas (sem `company_id`) e `socialProfileId: uuid('social_profile_id')` em `account`. Exportar pelo `schema` como as demais tabelas.

- [ ] **Step 5: Aplicar e rodar**
  Run: `pnpm exec supabase db reset && pnpm --filter @repo/db test`
  Expected: `catalogo.test.ts` passa; `drift.test.ts` e o resto continuam verdes.

- [ ] **Step 6: Commit** — `feat(db): catálogo global de perfis (social_profile) ligado a toda account`

---

### Task 2: Função `suggest_social_profiles`

**Files:**
- Create: `supabase/migrations/20261019000002_sugestao_perfis.sql`
- Test: `packages/db/test/sugestao-perfis.test.ts`

**Interfaces:**
- Consumes: `social_profile`, `account.social_profile_id` (Task 1).
- Produces: `public.suggest_social_profiles(p_company_id uuid, p_platform public.platform, p_limit int default 20) returns table (social_profile_id uuid, platform public.platform, handle text, display_name text, score numeric, company_count int)`.

- [ ] **Step 1: Testes que falham.** Cenário montado com `adminSql` e handles únicos por rodada: companies A, B, C, D (instagram). A usa `p1,p2` (rival). B usa `p1,p2,p3`. C usa `p1,p4,p3`. D usa `p5` só. Chamadas como `adminSql` (é `postgres`):
  - `sugere p3 para A com company_count 2` e **não** sugere `p4` (só 1 vizinha).
  - `score de p3 = jaccard(A,B) + jaccard(A,C)` = `2/3 + 1/4` (≈ `0.9167`, compare com `toBeCloseTo(11/12, 4)`).
  - `não sugere o que A já tem, nem como reference`: dar a A uma conta `reference` em `p3` → `p3` some.
  - `reference dos vizinhos não conta`: trocar B e C para ter `p6` só como `reference` → `p6` não aparece.
  - `filtra pela rede`: perfis LinkedIn equivalentes não aparecem chamando com `'instagram'`.
  - `saída não tem company`: as chaves da linha são exatamente `['company_count','display_name','handle','platform','score','social_profile_id']`.
  - `app_user e authenticated não executam`: via `withUser` → `permission denied for function`.

- [ ] **Step 2: Rodar e ver falhar** — `pnpm --filter @repo/db test test/sugestao-perfis.test.ts` (função não existe).

- [ ] **Step 3: Migration.** `language sql stable security definer set search_path = public`. CTEs:
  `mine` (perfis `own`/`rival` de p_company na rede) → `have` (todos os perfis da company em qualquer kind, na rede) → `sets` (company_id, social_profile_id de contas `own`/`rival` na rede, `company_id <> p_company`) → `neighbors` (company, `|∩| / |∪|` onde ∩ conta perfis em `mine`, ∪ = `|mine| + |set da vizinha| - |∩|`, só `∩ > 0`) → `cand` (perfis das vizinhas fora de `have`, `sum(peso)`, `count(distinct company)` com `having count >= 2`) → join em `social_profile`, `order by score desc, company_count desc, handle limit p_limit`.
  `revoke execute on function ... from public, anon, authenticated, app_user; grant execute ... to service_role;`

- [ ] **Step 4: Aplicar e rodar** — `pnpm exec supabase db reset && pnpm --filter @repo/db test` → tudo verde.

- [ ] **Step 5: Commit** — `feat(db): suggest_social_profiles, sugestão de perfis por vizinhança de companies`

---

### Task 3: `refreshProfile` completa o catálogo

**Files:**
- Create: `packages/jobs/src/store/social-profiles.ts`
- Modify: `packages/jobs/src/handlers/profile.ts` (chamar depois do `update account`)
- Test: `packages/jobs/test/social-profiles.test.ts`

**Interfaces:**
- Consumes: `schema.socialProfile`, `schema.account.socialProfileId` (Task 1); `Profile` de `@repo/integrations` (`externalId`, `displayName`, `followers`).
- Produces: `catalogProfile(sql: Sql, a: { accountId: string; platform: Platform; handle: string; profile: Profile; avatarPath: string | null; seenAt: Date }): Promise<string>` (devolve o `social_profile_id` final). Usa a conexão privilegiada (`createServiceDb`), numa transação.

- [ ] **Step 1: Testes que falham** (helpers de `packages/jobs/test/helpers.ts` e `fakes.ts`, como `profile.test.ts`; handles únicos):
  - `refreshProfile grava external_id, display_name, avatar_path, followers e last_seen_at no social_profile da conta`.
  - `troca de @: external_id já catalogado com o @ antigo` — company X tem conta `velho_${id}` cujo social_profile tem `external_id='E1'`; company Y insere conta `novo_${id}`; refresh de Y devolve `externalId 'E1'` → conta de Y aponta para a linha de `E1`, que passa a ter `handle = novo_${id}`; a linha criada pelo trigger para `novo_` fica com handle `novo_${id}#<seu id>` e sem contas.
  - `@ reaproveitado por outra pessoa`: linha `reuso_${id}` com `external_id='E2'`; refresh devolve `'E3'` para conta com o mesmo @ → nasce linha nova (`handle=reuso_${id}`, `external_id='E3'`), a conta aponta para ela; a de `E2` continua com `external_id='E2'` e handle sufixado.
  - `refresh repetido é idempotente` (duas chamadas, uma linha só, `count` igual).
  - `not_found não mexe no catálogo`.

- [ ] **Step 2: Rodar e ver falhar** — `pnpm --filter @repo/jobs test test/social-profiles.test.ts`.

- [ ] **Step 3: Implementar `catalogProfile`** com este algoritmo (o resto é direto):
  ```
  current = account.social_profile_id (linha atual)
  final   = linha com (platform, external_id = profile.externalId)
            ?? (current se current.external_id é null ou = profile.externalId)
            ?? null  // vai inserir
  // libera o @ para a linha final
  para cada linha L ≠ final com (platform, handle):
    se L.external_id is null: update account set social_profile_id = final(*) where social_profile_id = L.id
    update L set handle = handle || '#' || L.id
  final = final ? update set handle, external_id, display_name, avatar_path, followers, last_seen_at
                : insert (platform, handle, external_id, ...) returning id
  (*) quando final ainda vai ser inserido, faça o insert antes do repoint, com o @ já liberado
  update account set social_profile_id = final where id = accountId
  ```
  Em `refreshProfile`, chamar `catalogProfile` só no caminho `'ok'`, depois do `update account`, com `seenAt = capturedAt`. `profile.externalId` nulo/vazio: só atualiza nome/foto/seguidores/`last_seen_at` na linha atual.

- [ ] **Step 4: Rodar** — `pnpm --filter @repo/jobs test` → verde (inclusive `profile.test.ts`, `sync-profile.test.ts`, `ingest.test.ts`).

- [ ] **Step 5: Commit** — `feat(jobs): refreshProfile atualiza o catálogo e resolve troca de @`

---

### Task 4: Lógica das linhas do drawer (funções puras)

**Files:**
- Create: `apps/web/src/lib/profile-lines.ts`
- Test: `apps/web/test/connections/profile-lines.test.ts`

**Interfaces:**
- Consumes: `looseHandle`, `sameProfile` de `@/lib/queries/connections`; `Platform`.
- Produces:
  - `splitPasted(text: string): string[]` — divide por `/[\s,]+/`, sem vazios.
  - `toInput(line: string, platform: Platform): string` — no LinkedIn, identificador sem host (`/^[a-z0-9-]{3,100}$/i`) vira `https://www.linkedin.com/in/<id>`; senão devolve `line.trim()`.
  - `lineError(line: string, platform: Platform, ctx: { own: { platform: Platform; handle: string }[]; others: string[] }): string | null` — `null` para linha vazia ou válida.

- [ ] **Step 1: Testes que falham** (casos com os textos exatos):
  - `splitPasted('@a, @b\n\n  linkedin.com/in/c ,')` → `['@a', '@b', 'linkedin.com/in/c']`.
  - Instagram: `'@dra.juliana'`, `'instagram.com/dra.juliana/'` → `null`; `'linkedin.com/in/x-y'` → `'Esse link é do LinkedIn'`; `'@'`, `'instagram.com/p/ABC'`, `'nome com espaço?'` → `'Não reconhecemos esse perfil'`.
  - LinkedIn: `'https://www.linkedin.com/in/juliana-smile'`, `'juliana-smile'` → `null`; `'instagram.com/fulano'` → `'Esse link é do Instagram'`; `'@fulano'`, `'linkedin.com/company/x'` → `'Não reconhecemos esse perfil'`.
  - `toInput('juliana-smile', 'linkedin')` → `'https://www.linkedin.com/in/juliana-smile'`; `toInput('@x', 'instagram')` → `'@x'`.
  - Repetido: `lineError('@A', 'instagram', { own: [], others: ['a'] })` → `'Repetido'` (compara `looseHandle`, sem caixa e sem `@`).
  - Sua conta: `own: [{ platform: 'instagram', handle: 'clinicasorriso' }]`, linha `'@ClinicaSorriso'` → `'Essa é a sua conta'`.

- [ ] **Step 2: Rodar e ver falhar** — `pnpm --filter web test test/connections/profile-lines.test.ts`.

- [ ] **Step 3: Implementar.** Instagram válido = após `looseHandle`, casa `/^[a-z0-9._]{1,30}$/` e não é caminho reservado (`p, reel, reels, tv, stories, explore, accounts, direct`) — espelho leve de `packages/core/src/normalize.ts`. LinkedIn válido = `toInput` casa `linkedin.com/in/<id>`. Ordem: outra rede → formato → sua conta → repetido.

- [ ] **Step 4: Rodar** — verde.

- [ ] **Step 5: Commit** — `feat(web): regras das linhas do drawer de perfis de inspiração`

---

### Task 5: `AddProfilesDrawer` no lugar do formulário inline

**Files:**
- Create: `apps/web/src/components/connections/AddProfilesDrawer.tsx`
- Modify: `apps/web/src/components/connections/RivalsSection.tsx`
- Delete: `apps/web/src/components/connections/AddCreatorForm.tsx` (conferir com `grep -rn "AddCreatorForm\|splitInputs" apps/web` que não há outro uso)
- Modify: `apps/web/test/connections/connections.test.tsx` (troca os 3 testes do formulário antigo, linhas ~698–731)
- Modify: `apps/web/e2e/connections.spec.ts` (novo teste de adicionar pelo drawer)

**Interfaces:**
- Consumes: Task 4 (`splitPasted`, `toInput`, `lineError`); `Drawer`, `Segmented`, `Input`, `Button`, `useToast` de `@/components/ui`; `useAddAccount`, `useAccounts`, `connectionErrorMessage` de `@/lib/queries/connections`; `usePlatformFilter`, `PLATFORM_LABEL` de `@/lib/platform`.
- Produces: `AddProfilesDrawer({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void })`.

- [ ] **Step 1: Testes que falham** em `connections.test.tsx` (mesmo harness `renderPage`/`callsTo`/`bodyOf`; `db.account` com a `own` `clinicasorriso`):
  - `não há mais o formulário inline`: sem `'Nome do perfil (opcional)'` nem `'@ ou links do perfil'`.
  - `o botão Adicionar perfis abre o drawer, também no estado vazio` (sem rivais: botão dentro do `EmptyState`; com rivais: embaixo da lista) → `dialog` com nome `'Adicionar perfis de inspiração'`.
  - `Enter cria linha nova focada; Backspace em linha vazia volta`: digitar `@a{Enter}` → 2 linhas, foco na 2ª; `{Backspace}` → 1 linha, foco na 1ª.
  - `colar uma lista vira uma linha por perfil`: `user.paste('@a\n@b, @c')` → 3 linhas preenchidas + 1 vazia.
  - `rede padrão vem do ?rede=`: com `?rede=linkedin` o `Segmented` começa em LinkedIn e o placeholder é `linkedin.com/in/nome`.
  - `envia uma por vez sem nome nem pessoa`: `@a`, `@b` → `POST /v1/accounts` com `{ input: '@a', kind: 'rival' }` e `{ input: '@b', kind: 'rival' }` exatamente; drawer fecha; toast `'2 perfis adicionados. Coletando os posts.'`.
  - `no LinkedIn, identificador puro é enviado como link`: body `{ input: 'https://www.linkedin.com/in/juliana-smile', kind: 'rival' }`.
  - `falha parcial mantém só as que falharam, com o erro da api`: api devolve `account_exists` para `@b` → drawer aberto, uma linha `@b` com `'Essa conta já foi adicionada'`; toast `'1 perfil adicionado. Coletando os posts.'`.
  - `linha inválida bloqueia o envio e mostra o erro`: `instagram.com/p/x` → `'Não reconhecemos esse perfil'`, botão `'Adicionar 0 perfis'` desabilitado e nenhum POST.
  - `clicar duas vezes não duplica`: dois cliques rápidos em `'Adicionar 1 perfil'` → 1 POST.

- [ ] **Step 2: Rodar e ver falhar** — `pnpm --filter web test test/connections/connections.test.tsx`.

- [ ] **Step 3: Implementar `AddProfilesDrawer`.**
  - Estado: `platform` (inicial `usePlatformFilter() ?? 'instagram'`, reavaliado ao abrir), `lines: { id: string; value: string; error: string | null }[]` (sempre termina com uma vazia), `sending`.
  - Um `Input` por linha com `aria-label={`Perfil ${i + 1}`}` e placeholder `@usuario` (Instagram) / `linkedin.com/in/nome` (LinkedIn). Enter: insere linha após a atual e foca (refs por `id`). Backspace com valor vazio e mais de uma linha: remove e foca o fim da anterior. `onPaste` com mais de um item em `splitPasted`: substitui a linha atual pelos itens.
  - Erro calculado com `lineError` ao sair da linha (`onBlur`) e de todas ao enviar ou trocar de rede; erros da api ficam na linha até ela ser editada.
  - Botão `Adicionar ${n} ${n === 1 ? 'perfil' : 'perfis'}`, `loading={sending}`, desabilitado com `n === 0` ou alguma linha preenchida com erro local. Envio sequencial com `add.mutateAsync({ input: toInput(v, platform), kind: 'rival' })`.
  - Ao fim: se nenhuma falha, `onOpenChange(false)` e reset; toast `${ok} ${ok === 1 ? 'perfil adicionado' : 'perfis adicionados'}. Coletando os posts.` quando `ok > 0`.
  - Ao fechar, limpa as linhas.

- [ ] **Step 4: `RivalsSection`.** Remover `<AddCreatorForm />`; estado `adding`; `<Button icon={Plus} variant="secondary" onClick={() => setAdding(true)}>Adicionar perfis</Button>` depois de `AnalyzedOnlyList` (e passado como ação do `EmptyState` no estado vazio — conferir a prop de ação em `empty-state.tsx`); renderizar `<AddProfilesDrawer open={adding} onOpenChange={setAdding} />`. Apagar `AddCreatorForm.tsx`.

- [ ] **Step 5: E2E** em `connections.spec.ts`: `Conexões: adicionar dois perfis de inspiração pelo drawer` — clica "Adicionar perfis", digita `@e2e_drawer_a{Enter}@e2e_drawer_b`, envia, espera os dois cartões (`article` com `@e2e_drawer_a`/`@e2e_drawer_b`) na seção "Perfis de inspiração" (jobs ficam na fila, sem workers).

- [ ] **Step 6: Rodar**
  Run: `pnpm --filter web test && pnpm --filter web typecheck && pnpm build && pnpm --filter web e2e e2e/connections.spec.ts`
  Expected: tudo verde.

- [ ] **Step 7: Commit** — `feat(web): drawer para adicionar perfis de inspiração por rede`

---

### Task 6: Documentar e verificar o branch

**Files:**
- Modify: `CLAUDE.md` (seção "Regras que valem sempre" e "Pendente antes de produção")

- [ ] **Step 1: `CLAUDE.md`.** Uma regra nova logo depois da de tenancy: "**Exceção: catálogo global de perfis.** `social_profile` não tem `company_id`: um perfil por `(platform, handle)`, ligado por `account.social_profile_id` (trigger `security definer` no insert; o worker completa no `refreshProfile`). RLS sem policies: só workers e `suggest_social_profiles` (só `service_role`) leem; nenhuma company vê o que outra usa." E, em pendências: aplicar `20261019000001..0002` na nuvem e conferir `select count(*) from account where social_profile_id is null` = 0.

- [ ] **Step 2: Verificação completa**
  Run: `pnpm typecheck && pnpm test && pnpm --filter web e2e`
  Expected: tudo verde; colar o resumo da saída no relatório.

- [ ] **Step 3: Backfill no seed** — `pnpm seed:dev` (local) e `psql "$DATABASE_URL_LOCAL" -c "select count(*) from account where social_profile_id is null"` → `0`.

- [ ] **Step 4: Commit** — `docs: regra do catálogo global de perfis no CLAUDE.md`

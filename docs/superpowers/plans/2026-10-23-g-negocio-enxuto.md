# G — Meu negócio enxuto Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Perfil de negócio em 2 passos e 11 campos à vista. Sete campos vão para "Mais detalhes", dois saem da tela, e o assistente pede o que faltar.

**Architecture:** Só web e um playbook. `BusinessSections.tsx` troca os 4 blocos por `BusinessEssentials`, `ContentEssentials` e `BusinessDetails`. O onboarding vai de 8 para 6 passos, com a constante `ONBOARDING_STEP`. O `_regras.md` ganha uma linha. Sem migration e sem mudança de contrato no MCP.

**Tech Stack:** Next.js 16, React, vitest e Testing Library, Playwright, pnpm e turbo.

**Spec:** `docs/superpowers/specs/2026-10-23-g-negocio-enxuto-design.md`

## Global Constraints

- Nada muda em `packages/core/src/business-profile.ts`, no banco, no MCP nem na pesquisa do dia.
- O guia de voz (`VoiceGuideSection`) e `configuracoes/page.tsx` não são tocados.
- Em `StepConnections` e `StepOwnAccount`, só a renumeração.
- Ordem dos passos: `ONBOARDING_STEP = { conta: 1, inspiracao: 2, negocio: 3, conteudo: 4, redes: 5, assistente: 6 }`.
- Rótulos dos passos: `ONBOARDING_STEPS = ['Conta', 'Inspiração', 'Negócio', 'Conteúdo', 'Redes', 'Assistente']`.
- Commits pequenos com pathspec e a linha `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Nunca rodar `supabase db reset`. No E2E, usar porta livre.

## Review Focus

1. Perfil com `tools`/`publish_platforms` preenchidos, salvo em Configurações: os dois **não** podem ir no PATCH (Task 1).
2. A pessoa escolhe um tipo de CTA, escreve o detalhe e depois desmarca o tipo: o input some, mas o detalhe **não** pode ir como `null` (Task 1).
3. A contagem de "Mais detalhes" vê só os 7 campos dele, e texto só com espaços não conta (Task 1).
4. Um `?passo=7` ou `?passo=8` antigo cai no passo 6 sem quebrar (Task 2).
5. "Pular" no passo 4 depois de mexer em campos não salva nada e vai ao 5 (Task 2).

---

### Task 1: Seções enxutas e Configurações → Meu negócio

**Files:**
- Modify: `apps/web/src/components/business/BusinessSections.tsx`
- Modify: `apps/web/src/components/settings/BusinessForm.tsx`
- Test: `apps/web/test/settings/business.test.tsx`

**Interfaces:**
- Produces:
  - `requiredErrors(v: BusinessProfile): Partial<Record<keyof BusinessProfile, string>>` (sem o parâmetro `step`), com os erros `niche` 'Informe seu nicho', `what_you_do` 'Conte o que você faz' e `audience` 'Descreva seu público'.
  - Componentes `BusinessEssentials`, `ContentEssentials` e `BusinessDetails`, todos com `(props: BusinessStepProps)`.
  - `DETAIL_KEYS` e `countFilled(v: BusinessProfile, keys: readonly (keyof BusinessProfile)[]): number`.
  - `ctaDetailLabel(kind: CtaKind): string | null`.
  - `changedFields` igual ao de hoje.

- [ ] **Step 1: Write the failing tests** (reescreva `business.test.tsx`)
  - `'shows two blocks and a closed Mais detalhes'`:
    - os headings 'Seu negócio' e 'Seu conteúdo' aparecem, e 'Seu público', 'Sua voz' e 'Seu momento' não;
    - `screen.getByText(/Mais detalhes/).closest('details')` sem o atributo `open`;
    - nenhum botão 'Notion' nem 'TikTok' (`queryByRole('button', { name: 'Notion' })` é null).
  - `'does not send hidden fields'`:
    - `db.row` com `tools: ['Notion']`, `publish_platforms: ['TikTok']` e `audience: 'Dentistas'`;
    - a pessoa digita em 'O que você faz' e salva;
    - `patchBody()` é igual a `{ what_you_do: '…' }`.
  - `'CTA detail follows the kind'`:
    - sem tipo, nenhum input 'Palavra-chave' nem 'Link';
    - clicar 'DM/palavra-chave' mostra o input 'Palavra-chave', e a pessoa digita 'QUERO';
    - clicar 'Site' troca o rótulo para 'Link', com o valor 'QUERO';
    - clicar 'Site' de novo (desmarca) esconde o input;
    - ao salvar, o patch é `{ cta_detail: 'QUERO' }`, sem `cta_detail: null` e sem `cta_kind`.
  - `'Mais detalhes counts only its fields'`:
    - `db.row` com `story: 'Comecei em 2019'`, `market: 'b2c'`, `current_situation: '   '` e `tools: ['Notion']`;
    - o summary mostra 'Mais detalhes · 2 preenchidos';
    - um campo só mostra '· 1 preenchido', e nenhum mostra só 'Mais detalhes (opcional)'.
  - Os testes atuais de "clear sends null" (com `story`, dentro do `<details>`) e de "failed save" ficam.
  - O teste de valores salvos usa `weekly_videos` ('Todo dia') e 'B2C'/'B2B' de dentro de "Mais detalhes".
  - O `describe('requiredErrors')` passa a ser:
    - vazio dá `{ niche, what_you_do, audience }`;
    - `niche: '  '` com o resto preenchido dá só `niche`.

- [ ] **Step 2: Run, expect FAIL**

  Run: `pnpm --filter web test test/settings/business.test.tsx`. Expected: FAIL (headings e rótulos novos inexistentes).

- [ ] **Step 3: Implement in `BusinessSections.tsx`**
  - `BusinessEssentials` tem, nesta ordem:
    - Nicho (Input);
    - 'O que você faz' (Textarea `rows={2}`, placeholder 'Ex.: ajudo dentistas a lotar a agenda com Instagram');
    - 'Quem é o seu público' (Textarea `rows={2}`, placeholder 'Ex.: donos de clínica pequena que não têm tempo de postar');
    - Oferta;
    - 'CTA principal';
    - o detalhe do CTA, só quando `cta_kind && ctaDetailLabel(cta_kind)`.
  - Rótulos de `ctaDetailLabel`:

    | Tipo | Rótulo |
    |---|---|
    | `dm_keyword` | 'Palavra-chave' |
    | `site` | 'Link' |
    | `whatsapp` | 'Número ou link' |
    | `link_bio` | 'O que tem no link' |
    | `follow` | `null` |

  - `ContentEssentials` tem:
    - 'Pilares de conteúdo';
    - 'Dores do público';
    - 'Tom';
    - 'Nunca fazer' (com sugestões);
    - 'Vídeos por semana'.
  - `BusinessDetails` tem:
    - 'Mercado';
    - 'Desejos do público';
    - 'Objetivo do conteúdo';
    - 'Sempre fazer' (com sugestões);
    - 'Fase';
    - 'Situação atual';
    - 'História e diferencial'.
  - `DETAIL_KEYS = ['market', 'desires', 'goals', 'always_do', 'stage', 'current_situation', 'story'] as const`.
  - `countFilled`: lista conta se não estiver vazia; texto conta se `.trim()` não for vazio; enum conta se não for nulo.
  - Remover `BusinessStep`, `AudienceStep`, `VoiceStep` e `MomentStep`, e os imports de `PUBLISH_PLATFORM_OPTIONS` e `TOOL_OPTIONS`.
  - O rótulo do público muda para 'Quem é o seu público'. Atualizar o teste que buscava 'Quem é o público'.

- [ ] **Step 4: Implement in `BusinessForm.tsx`**
  - Blocos `Block 'Seu negócio'` (`BusinessEssentials`) e `Block 'Seu conteúdo'` (`ContentEssentials`).
  - Depois deles, `<details className="…">` com o `<summary>` abaixo, a linha 'Seu assistente também preenche estes campos na conversa.' (`text-sm text-text-secondary`) e `<BusinessDetails>`:
    - com zero preenchidos: `Mais detalhes (opcional)`;
    - com N preenchidos: `Mais detalhes · N preenchido(s)`.
  - O `<details>` não tem `open` controlado: é sempre fechado ao montar.

- [ ] **Step 5: Run, expect PASS**

  Run: `pnpm --filter web test test/settings/business.test.tsx`. Expected: PASS.

- [ ] **Step 6: Commit**

  `git commit -m "feat(web): Meu negócio enxuto — 11 campos à vista e Mais detalhes" -- apps/web/src/components/business/BusinessSections.tsx apps/web/src/components/settings/BusinessForm.tsx apps/web/test/settings/business.test.tsx`

---

### Task 2: Onboarding em 6 passos com `ONBOARDING_STEP`

**Files:**
- Modify:
  - `apps/web/src/components/onboarding/OnboardingShell.tsx`
  - `apps/web/src/components/onboarding/StepBusiness.tsx`
  - `apps/web/src/app/onboarding/page.tsx`
  - `apps/web/src/components/onboarding/StepConnections.tsx` (só `CONNECT_NETWORKS_HREF` e comentários)
  - `apps/web/src/components/onboarding/StepAssistant.tsx` (só o comentário)
  - `apps/web/src/components/home/SetupChecklist.tsx`
- Test:
  - `apps/web/test/onboarding/business.test.tsx`
  - `apps/web/test/onboarding/steps-7-8.test.tsx`, renomeado com `git mv` para `steps-redes-assistente.test.tsx`
  - `apps/web/test/onboarding/onboarding.test.tsx`
  - `apps/web/test/home/setup-checklist.test.tsx`

**Interfaces:**
- Consumes (Task 1): `BusinessEssentials`, `ContentEssentials`, `requiredErrors(v)` e `changedFields`.
- Produces:
  - `export const ONBOARDING_STEP` (Global Constraints) e `export type OnboardingStepNumber = (typeof ONBOARDING_STEP)[keyof typeof ONBOARDING_STEP]`.
  - `export const onboardingHref = (n: OnboardingStepNumber) => \`/onboarding?passo=${n}\``.
  - `BusinessStepNumber = 3 | 4`.

- [ ] **Step 1: Update tests first**
  - `business.test.tsx`:
    - 'PASSO 3 DE 6';
    - o passo 3 sem nada mostra os três erros, incluindo 'Descreva seu público';
    - o passo 3 preenchido (nicho, o que faz, 'Quem é o seu público') manda um patch só com as 3 chaves, avança para `'/onboarding?passo=4'` e mostra o heading 'Seu conteúdo';
    - `'step 4 can be skipped without saving'`: clicar 'Direto', clicar 'Pular esta etapa', resultado `replace('/onboarding?passo=5')` e `patches()` vazio;
    - `'step 4 Continuar saves'`: 'Todo dia' + Continuar dá `[{ weekly_videos: 'daily' }]` e `passo=5`, sem botão 'Concluir';
    - remover os testes de 5, 6 e de 'Seu público'.
  - `steps-redes-assistente.test.tsx`:
    - trocar 7 por 5 e 8 por 6 em `renderStep`, nas expectativas de `replace` e no href `'/conectar/redes?returnTo=%2Fonboarding%3Fpasso%3D5'`;
    - `'?passo=9 cai no 6'`.
  - `onboarding.test.tsx`: `'passo fora de 1–6 é limitado ao último'`, com `?passo=9` caindo no assistente.
  - Teste novo `'?passo=8 antigo cai no 6 (Seu assistente)'`.
  - `setup-checklist.test.tsx`: assistente em `'/onboarding?passo=6'` e redes em `'/onboarding?passo=5'`.

- [ ] **Step 2: Run, expect FAIL**

  Run: `pnpm --filter web test test/onboarding test/home/setup-checklist.test.tsx`. Expected: FAIL nos números e headings.

- [ ] **Step 3: Implement**
  - `OnboardingShell`: as constantes acima, o comentário "seis passos" e `step` de 1 a 6.
  - `StepBusiness`:
    - passo 3: título 'Seu negócio', subtítulo 'O básico para seu assistente escrever com a sua cara.', `Fields: BusinessEssentials`, `required: true`;
    - passo 4: título 'Seu conteúdo', subtítulo 'Pode pular: seu assistente completa com você depois.', `Fields: ContentEssentials`, pulável;
    - a linha do guia de voz passa a aparecer em `step === 4`.
  - `page.tsx`:
    - `LAST_STEP = ONBOARDING_STEP.assistente`;
    - todos os `setStep(n)` e comparações usam `ONBOARDING_STEP.*`;
    - o bloco de negócio vira `step === negocio || step === conteudo`;
    - o docstring passa a dizer 6 passos.
  - `StepConnections`: `CONNECT_NETWORKS_HREF` usa `onboardingHref(ONBOARDING_STEP.redes)` e o comentário diz "Passo de redes".
  - `SetupChecklist`: os hrefs usam `onboardingHref(ONBOARDING_STEP.assistente)` e `onboardingHref(ONBOARDING_STEP.redes)`.

- [ ] **Step 4: Run, expect PASS**

  Run: `pnpm --filter web test`. Expected: todos PASS.

- [ ] **Step 5: Commit** com o pathspec dos arquivos acima (incluindo o `git mv`):

  `feat(web): onboarding em 6 passos (Negócio e Conteúdo) com ONBOARDING_STEP`

---

### Task 3: Assistente pede os campos vazios

**Files:**
- Modify: `packages/core/src/mcp/prompts/_regras.md` e `packages/core/src/mcp/markdown.generated.ts` (gerado)
- Test: `packages/core/test/mcp/business-profile.test.ts`

- [ ] **Step 1: Failing test**

  `'every playbook tells the assistant to ask for empty fields'`: `for (const p of PROMPTS) expect(p.render({}), p.name).toContain('Se o playbook precisa de um campo do perfil que está vazio')`.

- [ ] **Step 2: Run, expect FAIL**

  Run: `pnpm --filter @repo/core test test/mcp/business-profile.test.ts`. Expected: FAIL. A stack local tem de estar de pé.

- [ ] **Step 3: Add the line** logo depois da linha do `get_business_profile` em `_regras.md`, com o texto exato do spec:

  "- Se o playbook precisa de um campo do perfil que está vazio (pilares, dores, oferta, CTA, vídeos por semana), pergunte à pessoa e ofereça gravar com `update_business_profile`; os campos de 'Mais detalhes' (fase, situação, história, desejos, objetivo, mercado, ferramentas, onde publica) só quando ela trouxer o assunto."

  Depois rode `pnpm --filter @repo/core gen:md`.

- [ ] **Step 4: Run, expect PASS**

  Run: o mesmo de Step 2, e também `test/mcp/prompts.test.ts test/mcp/playbook.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit**

  `feat(core): playbooks pedem campos vazios do perfil de negócio` (pathspec: os 3 arquivos)

---

### Task 4: E2E e CLAUDE.md

**Files:**
- Modify: `apps/web/e2e/onboarding.spec.ts` e `CLAUDE.md`

- [ ] **Step 1: Update the E2E**
  - O passo 3 preenche Nicho, 'O que você faz' e 'Quem é o seu público', e Continuar leva ao heading 'Seu conteúdo'.
  - O passo 4 tem uma Dor ('Dores do público': 'Agenda vazia', Enter) e Continuar leva a `passo=5`. Pular o 5 leva ao 6.
  - As URLs esperadas vão de 8 para 6.
  - O trecho que esperava `passo=4` com o público passa a esperar `passo=3`.
  - Em Configurações, o 'Quem é o seu público' tem o valor salvo.

- [ ] **Step 2: Run if the stack and free ports allow**

  `pnpm build && E2E_API_PORT=<livre> NEXT_PUBLIC_API_URL=http://localhost:<livre> pnpm --filter web e2e e2e/onboarding.spec.ts`. Expected: PASS. Se as portas 3000 ou 8787 estiverem ocupadas por outra sessão, registre como pendência e não derrube nada.

- [ ] **Step 3: Update `CLAUDE.md`**
  - Na seção do perfil de negócio, "onboarding de 6 passos" vira "dois passos de negócio (Negócio, Conteúdo pulável); Configurações → Meu negócio mostra 11 campos e 'Mais detalhes' (fechado); `publish_platforms`/`tools` só pelo MCP".
  - No bloco de Configurar uma vez, "8 passos" vira "6 passos (`ONBOARDING_STEP` em `OnboardingShell.tsx`)" e o `returnTo` vira `passo=5`.
  - Citar o spec G.

- [ ] **Step 4: Commit**

  `docs: onboarding de 6 passos e Meu negócio enxuto no CLAUDE.md; e2e` (pathspec: os 2 arquivos)

---

### Verificação final

`nvm use && pnpm install && pnpm typecheck && pnpm --filter web test && pnpm --filter @repo/core test`. Expected: tudo verde. Cole a saída no relatório.

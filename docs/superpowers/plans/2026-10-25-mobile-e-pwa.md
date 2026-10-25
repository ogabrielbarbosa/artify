# Celular e PWA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Todas as telas do `apps/web` funcionando bem a 375 px e o app instalável como PWA.

**Architecture:** Base (viewport, safe-area, variante `coarse`) no layout raiz e no `globals.css`; shell
novo abaixo de `md` (`MobileHeader` + `BottomNav`); ajustes de kit (16 px, toque ≥ 40 px); telas com
tabelas largas ganham cartões abaixo de `md`; a Pipeline ganha snap e "Mover para…"; manifest e ícones
por rotas de metadata do Next.

**Tech Stack:** Next 16 (App Router, `MetadataRoute.Manifest`, `next/og` `ImageResponse`), Tailwind v4,
@dnd-kit, vitest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-25-mobile-e-pwa-design.md`

## Global Constraints

- Celular = abaixo de `md` (768 px). O desktop (≥ `md`, mouse) não muda de aparência.
- Fonte de campo ≥ 16 px abaixo de `md`; alvos de toque ≥ 40 px em `pointer: coarse`.
- Nada de service worker, push ou share target. Nenhum PNG binário no repo (ícones por `ImageResponse`).
- Cores: fundo `#09090b` (`--color-bg`), marca `#ea643c` (`--color-brand`), glifo `#1a0904`.
- Só `apps/web`. Antes de escrever código Next, consulte `apps/web/node_modules/next/dist/docs/`.
- Copy em pt-BR, no tom das telas existentes.

## Review Focus

1. Página com rolagem lateral a 375 px por um filho largo (tabela, heatmap, código) → o bloco rola, a
   página não. (E2E de `scrollWidth`, Task 7.)
2. "Mover para… Publicado" sem post ligado → abre o seletor de post como o arraste faz, não move.
   (Teste na Task 4.)
3. App já instalado → "Instalar app" não aparece. (Teste na Task 2.)
4. Volta do OAuth em outra janela sem o nonce → mensagem que manda terminar no navegador, não erro
   genérico. (Teste na Task 6.)
5. Editor de carrossel: sem barra inferior do app sobrepondo a barra dele. (Teste na Task 1.)

---

### Task 1: Base + shell móvel (viewport, safe-area, MobileHeader, BottomNav)

**Files:**
- Modify: `apps/web/src/app/layout.tsx` (export `viewport`, `metadata.appleWebApp`)
- Modify: `apps/web/src/app/globals.css` (`@custom-variant coarse`, utilitários `pt-safe`, `pb-safe`)
- Create: `apps/web/src/components/shell/BottomNav.tsx`, `MobileHeader.tsx`
- Delete: `apps/web/src/components/shell/MobileTopMenu.tsx`
- Modify: `AppShell.tsx`, `AppSidebar.tsx` (UserMenuItems ganha Configurações/Admin no celular), `JobIndicator.tsx`
- Test: `apps/web/src/components/shell/BottomNav.test.tsx`

**Interfaces:**
- Produces: `BottomNav()` (sem props; usa `usePathname`, `usePlatformFilter`, `MAIN_NAV`, `isActivePath`,
  `withPlatform`); `hidesBottomNav(pathname: string): boolean` (true em `/carrosseis/*`);
  variante Tailwind `coarse:`; utilitários `pt-safe`/`pb-safe` (padding = `env(safe-area-inset-*)`).

- [ ] Teste: renderiza 4 links (Dashboard, Biblioteca, Pipeline, Conexões); `aria-current="page"` no da
  rota; com `?rede=linkedin` os hrefs levam `rede=linkedin`; `hidesBottomNav('/carrosseis/x') === true`,
  `hidesBottomNav('/pipeline') === false`.
- [ ] Rodar e ver falhar; implementar; rodar e passar.
- [ ] `viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#09090b' }`.
- [ ] Shell: abaixo de `md`, `MobileHeader` (h-14 + `pt-safe`; logo + avatar com menu: nome/projeto,
  Configurações, Admin se superadmin, slot do "Instalar app" da Task 2, Sair) e `BottomNav` (fixa,
  `md:hidden`, h-14 + `pb-safe`, itens com ícone e rótulo `text-micro`). `main` com
  `pb-[calc(theme(spacing.28)+env(safe-area-inset-bottom))]`; `JobIndicator` em
  `bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-6`.
- [ ] typecheck + vitest do web; commit.

### Task 2: PWA (manifest, ícones, Instalar app)

**Files:**
- Create: `apps/web/src/app/manifest.ts`, `app/icon.tsx`, `app/apple-icon.tsx`,
  `app/pwa-icon/[size]/route.tsx` (192, 512, `maskable`), `src/lib/brand-icon.tsx` (JSX do ícone compartilhado)
- Create: `apps/web/src/lib/use-install-prompt.ts`, `components/shell/InstallAppItem.tsx`
- Test: `apps/web/src/app/manifest.test.ts`, `apps/web/src/lib/use-install-prompt.test.ts`

**Interfaces:**
- Produces: `useInstallPrompt(): { mode: 'prompt' | 'ios' | null; install(): Promise<void> }`
  (`prompt` com `beforeinstallprompt` guardado; `ios` no Safari de iPhone/iPad sem standalone; `null`
  instalado ou sem caminho). `InstallAppItem` = `DropdownMenuItem` "Instalar app" que chama `install()`
  ou abre o Modal com o passo a passo do iOS.

- [ ] Testes: `manifest()` tem `display: 'standalone'`, `start_url: '/'`, `theme_color: '#09090b'`, ícones
  192/512 e um `purpose: 'maskable'`, atalhos `/pipeline` e `/biblioteca`. Hook: evento disparado →
  `mode === 'prompt'` e `install()` chama `prompt()`; UA de iPhone sem evento → `'ios'`;
  `matchMedia('(display-mode: standalone)').matches` → `null`.
- [ ] Falhar → implementar → passar. Ícone: quadrado `#ea643c` com o glifo do `Logo.tsx` em `#1a0904`
  (SVG inline no `ImageResponse`); maskable com o glifo em 60% do lado.
- [ ] `metadata.appleWebApp = { capable: true, title: 'autor.ai', statusBarStyle: 'black-translucent' }`.
- [ ] `pnpm --filter web build` e conferir `/manifest.webmanifest` e os ícones respondendo; commit.

### Task 3: Kit de UI (16 px, toque, modal)

**Files:** `components/ui/field.tsx`, `button.tsx`, `dropdown-menu.tsx`, `modal.tsx`, inputs crus achados
por `grep -rn "<input\|<textarea" apps/web/src/components` (ex.: `PublishBlock.tsx`, `CardEditor.tsx`).

- [ ] `fieldBox`: `text-base md:text-body`; inputs crus idem.
- [ ] `coarse:` em button (`sm`→`coarse:h-10`, `icon`/`icon-sm`→`coarse:size-10`), item de dropdown
  `coarse:h-11`, X do Modal/Drawer como botão `size-8 coarse:size-10`. Rodapé do Modal `flex-wrap`.
- [ ] vitest do web verde (snapshots/classes que quebrarem são atualizados só se a mudança for esta);
  commit.

### Task 4: Pipeline (snap, indicador, Mover para…)

**Files:** `components/pipeline/Board.tsx`, `Column.tsx`, `PipelineCard.tsx`, `SortableList.tsx`;
Create `components/pipeline/MoveToMenu.tsx`; Test `components/pipeline/MoveToMenu.test.tsx`

**Interfaces:**
- Produces: `MoveToMenu({ card, columns, onMove, onNeedsPublishedPost })`, onde
  `onMove(input: { id; status; beforeCardId: null; afterCardId: string | null })` vai no topo da coluna
  de destino (`afterCardId` = primeiro card dela).

- [ ] Teste: menu lista os 3 outros status; escolher "Roteiro" chama `onMove` com `status: 'script'` e o
  primeiro card de Roteiro como `afterCardId`; escolher "Publicado" num card sem `published_post_id`
  chama `onNeedsPublishedPost(id)` e não chama `onMove`.
- [ ] Falhar → implementar → passar.
- [ ] Board abaixo de `md`: `snap-x snap-mandatory`, coluna `w-[85vw] max-w-85 snap-start md:w-68`,
  `DndContext autoScroll`; fileira de rótulos das colunas (clique rola até ela, a visível destacada
  por `IntersectionObserver`). "+" da coluna e alça com `coarse:size-10`.
- [ ] Card ganha botão ⋮ (`coarse:size-10`, visível em `hover:none`) com o `MoveToMenu`; clique nele não
  abre o card nem inicia arraste.
- [ ] vitest; commit.

### Task 5: Tabelas → cartões, Dashboard e editor de carrossel

**Files:** `components/library/PostsView.tsx` (+ alternador de visão), `components/connections/JobHistory.tsx`,
`components/admin/CompaniesTable.tsx`, `components/dashboard/PostingHeatmap.tsx`,
`PostsPerformanceChart.tsx`, `components/library/PostCard.tsx`, `components/carousel/deck/DeckEditor.tsx`,
`VisualPanel.tsx`, `app/(app)/carrosseis/[id]/page.tsx` (export `viewport` com `maximumScale: 1`).
Test: `components/connections/JobHistory.test.tsx` (existente ou novo).

- [ ] Teste: `JobHistory` renderiza, para cada job, um cartão `md:hidden` com link para
  `/conexoes/coletas/<id>` e a tabela dentro de `hidden md:block`.
- [ ] Biblioteca: abaixo de `md` usa a grade mesmo com `view=table` (hook `useIsMobile` via
  `matchMedia('(max-width: 767px)')`) e esconde o alternador; menu do `PostCard` `coarse:size-10`.
- [ ] Admin: cartões abaixo de `md`, tabela em `hidden md:block`.
- [ ] Heatmap: grade com `min-w-[480px]` dentro de `overflow-x-auto`; gráficos `YAxis width` 40 abaixo de `md`.
- [ ] Editor: `min-h-[560px]` só em `md:`; `pb-safe` na barra móvel e no sheet; aviso fixo com
  `bottom-[calc(1rem+env(safe-area-inset-bottom))]`.
- [ ] vitest; commit.

### Task 6: Volta do OAuth sem nonce

**Files:** `lib/queries/networks.ts` (grava o nonce também no `localStorage`), `components/networks/ConnectReturn.tsx`
(lê sessão, senão local; apaga os dois; sem nonce → motivo `other_window`), `CONNECTION_ERRORS.other_window`
= "A conexão voltou numa janela diferente da que começou. Abra o autor.ai no navegador e conecte de novo
por lá." Test: `components/networks/ConnectReturn.test.tsx`.

- [ ] Teste: com nonce só no `localStorage` chama `/complete` com ele; sem nonce nenhum não chama a api e
  vai para `/conexoes?rede=instagram&resultado=erro&motivo=other_window`.
- [ ] Falhar → implementar → passar; commit.

### Task 7: E2E no iPhone e verificação

**Files:** `apps/web/playwright.config.ts` (projeto `mobile` com `devices['iPhone 13']`, só `e2e/mobile.spec.ts`),
Create `apps/web/e2e/mobile.spec.ts`.

- [ ] Spec: para `/login`, `/cadastro`, `/`, `/biblioteca`, `/pipeline`, `/conexoes`, `/conexoes/inspiracao`,
  `/conexoes/assistente`, `/conexoes/coletas`, `/configuracoes`: `scrollWidth <= innerWidth`; barra
  inferior visível com 4 links; `link[rel=manifest]` e `meta[name=theme-color]` presentes; na Pipeline
  "Mover para… → Roteiro" muda o card de coluna.
- [ ] Rodar com a stack local (`pnpm exec supabase start`, `pnpm build`,
  `E2E_API_PORT=8797 pnpm --filter web e2e --project=mobile`); passar.
- [ ] `pnpm typecheck`, `pnpm --filter web test`, `pnpm --filter web lint`; commit; CLAUDE.md (seção Web:
  shell móvel e PWA).

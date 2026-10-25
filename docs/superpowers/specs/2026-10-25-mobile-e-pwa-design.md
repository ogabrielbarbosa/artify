# Celular e PWA: todas as telas no celular, app instalável

Data: 2026-10-25. Pedido do Gabriel: "todas as telas responsivas e mobile, que funcione bem no celular, e
um PWA bem feito".

## Decisões do Gabriel

- **Tudo igual ao desktop:** nenhuma tela ou ação fica "só no computador".
- **PWA instalável de verdade.** Fora: modo offline/service worker, notificação push e share target.
- **Navegação por barra inferior** no celular.
- **Pipeline com colunas deslizando** (kanban mantido, uma coluna por tela com snap).

## Escopo

- Celular = abaixo de `md` (768 px), o breakpoint que o app já usa. **O desktop não muda.**
- Só `apps/web`. Nada de banco, api, MCP ou core.

## Pronto quando

1. Toda rota abre a 375 px sem rolagem lateral da página (`document.documentElement.scrollWidth ≤
   innerWidth`); tabelas largas viram cartões, e o que rola de lado rola dentro do próprio bloco.
2. Nenhum campo de texto dispara o zoom do Safari no iPhone (fonte ≥ 16 px abaixo de `md`).
3. Alvos de toque ≥ 40 px em telas de toque (`pointer: coarse`).
4. Nada preso embaixo fica sob a barra de gestos do iPhone (safe-area).
5. O Chrome do Android oferece "Instalar"; no iPhone, "Adicionar à Tela de Início" abre em tela cheia com
   ícone, nome e cor certos.

## Ponto de partida (auditoria de 2026-10-25)

O app já teve uma passada de celular: `MobileTopMenu` (hambúrguer) abaixo de `md`, `h-dvh`, modais com
`w-[calc(100vw-32px)]`, `TabsList` rolando, `PostCard` com menu em `hover:none`, e o editor de carrossel
com barra inferior própria e painel Visual em bottom sheet. Falta:

- sem `viewport`/`themeColor`, sem safe-area, sem `public/`, manifest ou ícones;
- `ui/field.tsx` em 14 px (zoom do iOS em todo input), e inputs soltos em `PublishBlock`/`CardEditor`;
- botões `icon-sm`/`sm` de 32 px, itens de dropdown de 34 px, X do Modal/Drawer de 16 px, `size-6` em
  alça, "+" da coluna e menu do `PostCard`;
- Pipeline: colunas `w-68` sem snap, sem jeito de mover card além de arrastar;
- `PostTable` (≈1100 px), `JobHistory` (9 colunas, 960 px) e `CompaniesTable` rolando de lado;
- editor de carrossel com `min-h-[560px]` (quebra com o teclado aberto).

## 1. Base e PWA

- **`export const viewport`** no `app/layout.tsx`: `width: 'device-width'`, `initialScale: 1`,
  `viewportFit: 'cover'` e `themeColor` = a cor de fundo escura do tema (o app é sempre `dark`).
- **Safe-area** no `globals.css`: utilitários (`pb-safe`, `pt-safe`, `bottom-safe`) com
  `env(safe-area-inset-*)`, usados em tudo que é preso embaixo: barra inferior, `JobIndicator`, barra do
  editor de carrossel, `VisualPanel` (sheet), aviso "O Claude mudou este texto" e toasts.
- **`app/manifest.ts`** (`MetadataRoute.Manifest`): `name` "autor.ai", `short_name` "autor.ai",
  `description` a do `metadata`, `lang` `pt-BR`, `start_url` `/`, `scope` `/`, `display` `standalone`,
  `orientation` `portrait`, `background_color`/`theme_color` = fundo escuro, `icons` (192, 512 e 512
  maskable) e `shortcuts` para Pipeline (`/pipeline`) e Biblioteca (`/biblioteca`).
- **Ícones gerados por código** a partir do logo (quadrado laranja com o "A" do `Logo.tsx`), com
  `ImageResponse` do `next/og`: `app/icon.tsx` (favicon), `app/apple-icon.tsx` (180, sem transparência)
  e rotas de ícone do manifest (192, 512 e o maskable com margem de 20% de área segura). Nenhum PNG
  binário no repo.
- **Apple:** `metadata.appleWebApp = { capable: true, title: 'autor.ai', statusBarStyle:
  'black-translucent' }` (o conteúdo vai até o topo; o topo do app usa `pt-safe`).
- **"Instalar app"** no menu do avatar (`UserMenuItems`), via um hook `useInstallPrompt`:
  - Android/Chrome: guarda o `beforeinstallprompt` e chama `prompt()` no clique.
  - iPhone/iPad (Safari, sem o evento): abre um Modal com o passo a passo (Compartilhar → Adicionar à
    Tela de Início).
  - Some quando já instalado (`matchMedia('(display-mode: standalone)')` ou `navigator.standalone`) ou
    quando o navegador não oferece nenhum dos dois caminhos.
- **Sem service worker:** o Chrome não exige mais para instalar, e offline ficou fora.

## 2. Shell

- Abaixo de `md`, o `MobileTopMenu` (hambúrguer) sai e entram:
  - **`MobileHeader`** (topo, 56 px + `pt-safe`): logo (link para o Dashboard) e avatar com o menu da
    conta: nome/projeto, Configurações, Admin (só superadmin), Instalar app, Perfil, Sair.
  - **`BottomNav`** (embaixo, 56 px + `pb-safe`): os 4 itens de `MAIN_NAV` (Dashboard, Biblioteca,
    Pipeline, Conexões) com ícone e rótulo, item ativo por `isActivePath`, preservando `?rede=` como o
    `SidebarLink` (`withPlatform`). Alvo de toque de 48 px.
- O seletor de rede continua onde está hoje (filtros de cada página).
- `main` ganha espaço embaixo para a barra (`pb` = barra + safe-area abaixo de `md`); o `JobIndicator`
  sobe acima dela.
- O editor de carrossel (`/carrosseis/[id]`) fica sem a barra inferior: tem a barra dele. (Rota já
  usa o shell; a barra some por rota.)

## 3. Kit de UI

- **Campos em 16 px abaixo de `md`** (`text-base md:text-body`) em `ui/field.tsx` e nos inputs soltos
  (`PublishBlock.tsx` datetime, `CardEditor.tsx`, e qualquer outro `<input>`/`<textarea>` cru achado no
  plano).
- **Toque:** em `@media (pointer: coarse)`, botão `icon-sm`/`sm` e `icon` sobem a 40 px, itens de
  `DropdownMenu` a 44 px, X do `Modal`/`Drawer` vira botão de 40 px. Desktop com mouse não muda.
- **Rodapé do Modal** quebra linha (`flex-wrap`), botões ocupam a largura toda abaixo de `sm`.
- **Tooltip:** nenhum ícone depende só dele para ter nome (conferir `aria-label` no `TopBar` do deck e
  nos gráficos).

## 4. Telas

- **Pipeline** (`Board.tsx`, `Column.tsx`, `PipelineCard.tsx`):
  - Abaixo de `md`: colunas com `w-[85vw]` (máx. 340 px), `snap-x snap-mandatory`, `snap-start`, e uma
    fileira de pontos/rótulos indicando a coluna visível (clique leva à coluna).
  - Arrastar por toque longo segue (`TouchSensor` delay 200); o `DndContext` usa `autoScroll` para rolar
    o board ao chegar na borda.
  - **"Mover para…"** no menu do card (todas as larguras): lista os outros status e chama a mesma
    mutação do soltar entre colunas. Reserva para quem não consegue arrastar.
  - "+" da coluna e alça do `SortableList` com 40 px no toque.
  - `CardEditor` já vai à largura toda; só os campos (16 px).
- **Biblioteca:** abaixo de `md` a visão de tabela não aparece (o alternador some e mostra a grade);
  menu do `PostCard` com 40 px.
- **Coletas** (`JobHistory.tsx`): abaixo de `md`, lista de cartões (tipo, conta, status, progresso,
  quando) com o mesmo link para `/conexoes/coletas/[id]`.
- **Admin** (`CompaniesTable`): cartões abaixo de `md`.
- **Dashboard:** `PostingHeatmap` com rolagem lateral própria e células de pelo menos 32 px;
  `YAxis` dos gráficos mais estreito no celular; o `RivalsSummary` mantém a rolagem dentro do bloco.
- **Editor de carrossel:** tirar o `min-h-[560px]` abaixo de `md`; safe-area na barra e no sheet;
  o texto do slide tem a fonte da escala do slide (menor que 16 px), então a rota
  `/carrosseis/[id]` exporta o próprio `viewport` com `maximumScale: 1`: o Safari não dá zoom no foco e
  o slide não muda. Só nessa rota (no Chrome do Android isso também trava o pinça, aceitável num editor
  de tela cheia).
- **Auth, onboarding, consentimento, post, Conexões (Minhas redes, Inspiração, Assistente),
  Configurações:** só o que vem da base e do kit; conferir no E2E.

## 5. OAuth no app instalado

No iPhone instalado, o OAuth do Instagram/LinkedIn sai do escopo e pode voltar em outra janela (Safari),
sem o `nonce` que a aba guardou no `sessionStorage`. Sem mudar o protocolo: quando `/conexoes/retorno`
não acha o `nonce`, mostra "Termine a conexão no navegador" com o link para `/conexoes` em vez de um
erro genérico. Confirmar no teste manual; se o fluxo quebrar no Android também, vira um ciclo próprio.

## 6. Testes

- **Vitest:** `BottomNav` (item ativo, `?rede=` preservado, some no editor de carrossel),
  `useInstallPrompt` (Android com evento, iOS sem evento, já instalado), "Mover para…" (chama a mutação
  com o status certo), `manifest()` (campos e ícones), cartões de `JobHistory` no celular.
- **E2E Playwright** com o perfil `iPhone 13` (projeto novo no `playwright.config`): passa por todas as
  rotas logadas e de auth e confere `scrollWidth ≤ innerWidth`; na Pipeline move um card pelo "Mover
  para…"; confere `<link rel="manifest">` e o `theme-color`.
- **Manual no celular do Gabriel** (depois do deploy): instalar no iPhone e no Android, navegar as
  telas, conectar uma rede pelo app instalado.

## Fora

Service worker/offline, push, share target, layout de tablet específico, mudanças no desktop.

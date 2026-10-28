# Landing em `/` e volta ao verde — design

Data: 2026-10-28 · Aprovado no chat pelo Gabriel (trabalho direto na `main`).

## Objetivo

1. O `/` vira a landing pública do autor.ai (frame "autor.ai · Landing" do `untitled.pen`), aberta
   logado ou deslogado. Deslogado: "Entrar" e "Criar conta". Logado: um botão só, "Abrir o app".
2. O dashboard sai do `/` e vai para `/dashboard`.
3. A cor da marca volta do laranja (`29bf912`) para o verde-limão do `.pen`, em tudo: app, favicon e
   ícones do PWA, editor de carrossel e extensão.

Fora do escopo: templates de e-mail em `supabase/templates/` (não commitados, de outra sessão), página de
preços, termos e privacidade.

## 1. Rotas

- `app/(app)/page.tsx` → `app/(app)/dashboard/page.tsx` (mesmo shell).
- `app/page.tsx` (fora de `(app)`): landing, server component.
- `proxy.ts`: `/` público só na raiz exata (não entra no `matches` por prefixo).
- Tudo que levava a `/` passa a `/dashboard`: padrão do `safeNext`, logado em `/login`/`/cadastro`,
  fim do onboarding (`replace` e `finish`), `ResetForm`, logo e item "Dashboard" (`AppSidebar`,
  `MobileHeader`, `BottomNav`), `switchCompany` do `workspace.tsx` e o `redirectToLogin` do `api.ts`.
- PWA: `start_url: '/dashboard'`; `id` e `scope` seguem `/` (quem instalou não perde o app).

## 2. Landing

- Componentes em `apps/web/src/components/landing/`, uma seção por arquivo quando passar de ~80 linhas.
  Tokens do `globals.css` (Outfit/Roboto, tema escuro); celular abaixo de `md` com as regras do app
  (`pt-safe`, alvos de toque ≥ 40 px).
- Sessão: `app/page.tsx` lê `getClaims()` no servidor e passa `signedIn` para as seções.
  - Deslogado: nav "Entrar" (`/login`) + "Criar conta" (`/cadastro`); CTAs do hero e do fim
    "Criar conta".
  - Logado: nav, hero e fim mostram só "Abrir o app" (`/dashboard`).
- Conteúdo: **igual ao `.pen`** (decisão do Gabriel em 2026-10-28), textos, números, depoimentos,
  links e seções como estão no frame. Só os botões de entrar/criar conta mudam com a sessão. Âncoras
  internas apontam para as seções; links sem página (Preços, Termos, Privacidade, Contato, Agendar demo,
  Como medimos etc.) ficam como `#`. Fotos do hero baixadas para `public/landing/`.

## 3. Verde

- `globals.css`: brand e escala de outlier voltam aos valores de antes do `29bf912` (iguais às
  variáveis do `.pen`: `--brand #e4ff57`, `--brand-foreground #0b0d02`, `--brand-lime #f9ffbd`,
  `--outlier-hit #a8c23a`, `--outlier-above #5f6e2b`, `--outlier-above-fg #c8d68f`).
- `lib/brand-icon.tsx` (favicon, apple-icon, ícones do PWA), degradê do `TopBar` do editor,
  `apps/extension/src/ui/logo.ts` e `entrypoints/popup/style.css`.

## 4. Testes

- Unitário: `safeNext` cai em `/dashboard`; proxy deixa `/` aberto e segue fechando o resto.
- E2E: landing deslogada (Entrar, Criar conta) e logada (Abrir o app); login sem `next` → `/dashboard`;
  ajustar `admin`, `onboarding`, `mobile` (manifest `start_url`), `platform`, `library`.
- CLAUDE.md: rota do dashboard e a landing.

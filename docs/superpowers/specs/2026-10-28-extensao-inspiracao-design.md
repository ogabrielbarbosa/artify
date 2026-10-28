# Extensão do navegador: adicionar perfis de inspiração

Data: 2026-10-28. Status: aprovado em conversa (Gabriel: "pode escrever a spec e criar sozinho").

## 1. O que é

Uma extensão do Chrome (Manifest V3) para quem usa o autor.ai. Ela faz uma coisa só, por enquanto:
**adicionar perfis de inspiração** (`account.kind = 'rival'`) enquanto a pessoa navega no Instagram ou
no LinkedIn.

- No perfil de alguém (Instagram ou LinkedIn): botão "Adicionar à inspiração". Se o perfil já está na
  lista da company, mostra "Já é inspiração".
- No Instagram, no modal **Seguindo** de um perfil: uma caixa de seleção em cada linha e uma barra
  "Adicionar N perfis". Quem já é inspiração aparece marcado e desabilitado.
- No LinkedIn não há lista de seguidos (a rede não mostra quem outra pessoa segue): só o perfil.

Público: todo cliente do SaaS, publicada na Chrome Web Store. A publicação (conta de desenvolvedor,
textos, imagens da loja, política de privacidade) é um passo manual depois do código; o código já sai
pronto para o pacote da loja (`zip`).

Fora do escopo: Firefox/Safari, outras ações (analisar post, mandar ideia para a pipeline), números de
seguidores na lista, limite de quantos adicionar por vez (igual à tela de Inspiração: sem limite novo).

## 2. Decisões

| Decisão | Escolha | Por quê |
|---|---|---|
| Lista de seguidos | Lida do DOM do modal que a pessoa abriu | Grátis, instantânea, é o que a pessoa já vê; passa melhor na revisão da loja que scraping no servidor |
| Login | Pelo site (`/extensao/conectar`), com sessão própria da extensão | Sem tela de login duplicada; a rotação de refresh token do Supabase impede compartilhar a sessão do web |
| Gravação | `POST /v1/accounts` (`kind: 'rival'`), a mesma ação do web | "Um caso de uso, dois transportes": a extensão é mais um cliente do `/v1` |
| Origem | `origin = 'web'`, `origin_detail = 'extension'` | Rastreia de onde veio sem mexer no enum `origin` |
| Lote | Um `POST` por vez, em sequência, com progresso | Não dispara dezenas de requisições juntas; o custo é o mesmo de adicionar pelo web |
| Framework | WXT (Vite, MV3, TypeScript) | Gera manifest, content scripts com shadow DOM e o zip da loja; build rápido no monorepo |

## 3. Login (sessão própria da extensão)

O Supabase da nuvem tem `enable_refresh_token_rotation = true`: dois clientes renovando o mesmo refresh
token derrubam um ao outro. Por isso a extensão não reaproveita a sessão do web; ela ganha uma nova.

Fluxo:

1. Popup sem sessão → botão "Entrar no autor.ai" abre `WEB_PUBLIC_URL/extensao/conectar?ext=<id da extensão>`
   numa aba.
2. A página exige login (o `proxy.ts` já manda para `/login?next=…`). Logada, mostra
   "Conectar a extensão como <e-mail>" e um botão.
3. O botão chama `POST /v1/extension/link` (JWT do web, company atuante). A api, com a service role,
   chama `auth.admin.generateLink({ type: 'magiclink', email })` do usuário do JWT e devolve só
   `{ tokenHash, email, companyId }` (nunca o link inteiro; nenhum e-mail é enviado).
4. A página entrega `{ tokenHash, companyId }` à extensão com `chrome.runtime.sendMessage(<id>, …)`.
   O manifest declara `externally_connectable.matches` só com as origens do web (produção e
   `localhost:3100`); o service worker confere `sender.origin` contra a mesma lista.
5. O service worker chama `supabase.auth.verifyOtp({ token_hash, type: 'magiclink' })` → sessão nova,
   guardada em `chrome.storage.local` (storage do supabase-js apontado para ele), com refresh automático.
6. A página mostra "Extensão conectada. Pode fechar esta aba." Se a extensão não responde (não instalada,
   outro id), mostra o erro e o link da loja.

Sem `SUPABASE_SERVICE_ROLE_KEY`, `POST /v1/extension/link` responde `503 not_configured`.
O `tokenHash` é de uso único e vence com o padrão do Supabase (1 h); só trafega da api para a página e
dela para a extensão.

**Sair:** o popup chama `supabase.auth.signOut({ scope: 'local' })` (só a sessão da extensão) e limpa o
storage.

**Company:** a extensão guarda a `companyId` recebida na conexão e manda em `x-company-id`. O popup mostra
o nome da company (`GET /v1/me`); com mais de uma company em `/v1/me.companies`, um seletor troca.
`403` numa company que deixou de dar acesso → volta para a própria (sem `x-company-id`).

## 4. Api

- **CORS:** `/v1/*` libera também as origens `chrome-extension://<id>` de `EXTENSION_ORIGINS`
  (env, lista separada por vírgula; padrão vazio). O id da extensão publicada é fixo (chave no manifest);
  em dev, o id da extensão descompactada vai no `.env`.
- **`POST /v1/extension/link`** (rota nova, `apps/api/src/routes/extension.ts`): exige JWT do web e company
  (middlewares atuais). Corpo vazio. Devolve `{ tokenHash, email, companyId }`. Erros: `503 not_configured`
  (sem service role), `502 link_failed` (o Auth recusou). Só é chamada pelo web (a extensão não chama: não
  tem sessão ainda).
- **Origem `extension`:** o middleware `company` lê o header `x-client: extension` e passa
  `originDetail: 'extension'` ao `resolveRequestContext` (qualquer outro valor é ignorado). Entra em
  `allowHeaders` do CORS.
- Nada muda no `addAccount` nem no banco: sem migration.

## 5. Web

- Página `apps/web/src/app/(app)/extensao/conectar/page.tsx` (dentro do shell autenticado, sem item de menu).
  Lê `?ext=` (validado: 32 letras `a-p`); sem ele, usa `NEXT_PUBLIC_EXTENSION_ID`.
- Estados: pronto ("Conectar a extensão"), conectando, conectado, erro (`not_installed`, `not_configured`,
  genérico) com "Tentar de novo".
- `NEXT_PUBLIC_EXTENSION_ID` e `NEXT_PUBLIC_EXTENSION_STORE_URL` no `.env.example` do web.

## 6. Extensão (`apps/extension`)

Pacote `extension` no workspace, WXT + TypeScript, sem React (UI pequena, DOM puro com shadow DOM).

| Arquivo | O que faz |
|---|---|
| `wxt.config.ts` | Manifest: `permissions: ['storage']`, `host_permissions` da api e do Supabase, `externally_connectable` do web, `key` fixa (id estável) |
| `src/config.ts` | `API_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `WEB_URL` de `import.meta.env` (`WXT_*`), padrões de dev |
| `src/lib/detect.ts` | URL da página → `{ platform, handle } \| null` e "é o modal Seguindo?" (usa `detectProfile` de `@repo/core/normalize`) |
| `src/lib/following.ts` | Parser do modal Seguindo do Instagram: raiz `[role=dialog]` → `{ handle, name, avatar }[]` a partir dos links `/<handle>/`; acha o contêiner que rola |
| `src/lib/profile-name.ts` | Nome de exibição do perfil aberto (Instagram: `header h2`/`og:title`; LinkedIn: `h1`) |
| `src/lib/session.ts` | supabase-js com storage em `chrome.storage.local`; `connect(tokenHash)`, `signOut()`, `getAccessToken()` |
| `src/lib/api.ts` | `addInspiration(handleOrUrl, displayName)` → `POST /v1/accounts` com `x-client: extension`; `listInspirations(platform)` lê pelo Supabase (`account` da company com `kind = 'rival'`, só `handle`) |
| `entrypoints/background.ts` | Service worker: recebe a mensagem externa do web (confere origem), guarda sessão e company, atende as mensagens dos content scripts (`status`, `existing`, `add`) |
| `entrypoints/instagram.content.ts` | Botão no perfil; observa o modal Seguindo e injeta as caixas e a barra |
| `entrypoints/linkedin.content.ts` | Botão no perfil `/in/<id>` |
| `entrypoints/popup/` | Estado do login, company (seletor), "Sair", atalho para `/conexoes/inspiracao` |
| `src/ui/` | Botão flutuante e barra de lote em shadow DOM (não herdam nem vazam CSS da rede) |

Os content scripts não falam com a api nem guardam token: pedem ao service worker por
`chrome.runtime.sendMessage`. Instagram e LinkedIn são SPAs: os scripts reagem à troca de URL
(`wxt:locationchange`) e ao DOM (`MutationObserver` com debounce).

**Botão do perfil:** fixo no canto inferior direito da página, só em página de perfil. Estados:
"Adicionar à inspiração" → "Adicionando…" → "Adicionado" (link para o app) ou "Já é inspiração"; sem sessão,
"Entrar no autor.ai" (abre o fluxo do §3). Erro mostra o texto da api (`invalid_handle`,
`unsupported_platform`, genérico). `account_exists` vira "Já é inspiração".

**Modal Seguindo (Instagram):** ao abrir `/<handle>/following/` (o modal), cada linha ganha uma caixa à
esquerda; a barra fixa no rodapé do modal mostra "N selecionados · Adicionar". Novas linhas que aparecem
ao rolar ganham caixa. "Adicionar" manda um por vez; a barra mostra "3 de 7" e no fim "7 adicionados"
(ou "6 adicionados, 1 falhou" com o motivo no título da linha). O modal fechado ou não reconhecido:
nada é injetado e o botão do perfil segue funcionando.

**Já é inspiração:** ao entrar num perfil ou abrir o modal, o service worker carrega uma vez os handles
`rival` da company na rede (cache de 60 s, invalidado a cada adição).

## 7. Erros

| Situação | Comportamento |
|---|---|
| Sem sessão / refresh falhou | Botão vira "Entrar no autor.ai"; popup mostra "Conectar" |
| `401` da api | Tenta um refresh; falhou → sem sessão |
| `403` da company | Volta para a própria company, refaz uma vez |
| `account_exists` | "Já é inspiração" (não é erro) |
| HTML do Instagram mudou | Parser devolve vazio → nada injetado no modal; o botão do perfil (só URL) segue |
| Rede fora (fetch falhou) | "Sem conexão com o autor.ai, tente de novo" |

## 8. Testes

- **Extensão (vitest + jsdom):** `detect` (URLs de perfil, reservadas, `following`, LinkedIn `/in/`),
  `following` com fixtures de HTML salvas do modal (sintéticas, com a estrutura real de links), nome do
  perfil, cliente da api com `fetch` falso (headers `authorization`, `x-company-id`, `x-client`; mapeamento
  de `account_exists`), e o handler de mensagem externa (recusa origem fora da lista).
- **Api:** CORS libera `chrome-extension://<id>` de `EXTENSION_ORIGINS` e não outras; `x-client: extension`
  vira `origin_detail = 'extension'` na conta criada; `POST /v1/extension/link` com service role falsa
  (`generateLink` fake) devolve `tokenHash`, sem ela `503`, e exige JWT.
- **Web (vitest):** a página `/extensao/conectar` com `chrome.runtime` falso: sucesso, extensão ausente,
  `not_configured`.
- Manual: carregar a extensão descompactada (`pnpm --filter extension build` → `apps/extension/.output/chrome-mv3`),
  conectar, adicionar um perfil do Instagram, um do LinkedIn e 3 pelo modal Seguindo; conferir em
  `/conexoes/inspiracao`.

## 9. Deploy e publicação

1. `fly secrets`/`[env]`: `EXTENSION_ORIGINS=chrome-extension://<id>` na api; `fly deploy --remote-only`.
2. Vercel (web): `NEXT_PUBLIC_EXTENSION_ID` e `NEXT_PUBLIC_EXTENSION_STORE_URL`; merge em `main`.
3. `pnpm --filter extension zip` com `WXT_API_URL`, `WXT_WEB_URL`, `WXT_SUPABASE_URL`, `WXT_SUPABASE_ANON_KEY`
   de produção → enviar o zip na Chrome Web Store (conta de desenvolvedor, US$ 5), com a justificativa das
   permissões (`storage`, hosts do Instagram/LinkedIn para o botão, da api e do Supabase) e a política de
   privacidade (a extensão só lê a página quando a pessoa clica, e só envia o @ e o nome escolhidos).
4. A `key` do manifest fixa o id; ele é o mesmo em dev e na loja.

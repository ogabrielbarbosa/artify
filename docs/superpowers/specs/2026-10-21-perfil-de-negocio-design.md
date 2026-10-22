# Perfil de negócio — design

Data: 2026-10-21 · Status: aprovado em conversa, aguardando revisão do spec

## Objetivo

A pessoa conta ao autor.ai **o que ela faz, para quem e como quer falar**, para
que o modelo dela (via MCP) escreva ideias e roteiros com o tom, a oferta e o
público certos, e para que a pesquisa do dia ranqueie ideias pelo que importa
para o negócio. Hoje o único contexto é `company.niche` (texto livre).

Critérios de sucesso:

- Preencher no onboarding sem ser chato: quase tudo em opções clicáveis, só 3
  campos obrigatórios (nicho, o que faz, público), passos de voz e momento
  com "pular".
- Editável depois em Configurações → **Meu negócio**, com os mesmos componentes.
- O MCP expõe o perfil (`get_business_profile`/`update_business_profile`) e o
  `get_workspace` traz um resumo; os playbooks de ideia e roteiro mandam lê-lo.
- A pesquisa do dia usa o perfil no planejamento e na avaliação.

Fora do escopo: pré-preenchimento por IA a partir da bio/posts (decisão do
Gabriel: a pessoa preenche tudo); qualquer coleta em TikTok/YouTube/X/Threads
(as "plataformas onde publica" são só informação).

## Campos

`*` = obrigatório no onboarding. Opções prontas vivem no código
(`packages/core/src/business-profile.ts`, exportadas para o web); no banco os
campos de opção múltipla são `text[]` livres, para o "+ outro" funcionar.

### Passo 3 — Seu negócio

| Campo | Coluna | Tipo | Opções |
|---|---|---|---|
| Nicho* | `company.niche` (existente) | texto curto | — |
| O que você faz* | `what_you_do` | texto, até 500 | — |
| Mercado | `market` | única, `check` | `b2c` · `b2b` · `both` |
| Oferta | `offers` | várias + outro | Mentoria · Curso · Consultoria · Serviço/agência · SaaS/produto · Infoproduto · Produto físico · Ainda não vendo |
| CTA principal | `cta_kind` (`check`) + `cta_detail` (texto, até 200) | única + texto | `link_bio` · `dm_keyword` · `site` · `whatsapp` · `follow` |
| Plataformas onde publica | `publish_platforms` | várias | Instagram · LinkedIn · TikTok · YouTube · X · Threads |
| Ferramentas | `tools` | várias + outro | Notion · ChatGPT · Claude · CapCut · Canva · Figma · n8n · Make · Zapier · Hotmart · Kiwify · Stripe · HubSpot · Google Workspace · Airtable |

### Passo 4 — Seu público

| Campo | Coluna | Tipo |
|---|---|---|
| Quem é o público* | `audience` | texto, até 500 |
| Dores | `pains` | lista, até 5 itens |
| Desejos | `desires` | lista, até 5 itens |
| Pilares de conteúdo | `pillars` | lista, até 5 itens |

### Passo 5 — Sua voz

| Campo | Coluna | Tipo | Opções / sugestões |
|---|---|---|---|
| Tom | `tones` | várias, até 3 + outro | Direto · Didático · Bem-humorado · Provocador · Inspirador · Técnico · Próximo/amigo · Sério/autoridade |
| Objetivo do conteúdo | `goals` | várias | Audiência · Autoridade · Leads · Vendas · Comunidade |
| Sempre fazer | `always_do` | lista, até 10 + sugestões | Falar com exemplos reais · Ir direto ao ponto nos 3 primeiros segundos · Fechar com CTA · Mostrar a tela |
| Nunca fazer | `never_do` | lista, até 10 + sugestões | Palavrão · Prometer resultado garantido · Clickbait sem entregar · Falar mal de concorrente · Jargão sem explicar |

### Passo 6 — Seu momento

| Campo | Coluna | Tipo | Opções |
|---|---|---|---|
| Fase | `stage` | única, `check` | `starting` · `growing` · `scaling` · `established` |
| Vídeos por semana | `weekly_videos` | única, `check` | `1` · `2-3` · `4-6` · `daily` |
| Situação atual | `current_situation` | texto, até 1000 | — |
| História e diferencial | `story` | texto, até 1000 | — |

Itens de lista: cada um até 120 caracteres, aparados, sem vazios nem
duplicados (comparação sem caixa).

## Banco

Migration `supabase/migrations/20261021000001_business_profile.sql`; schema
Drizzle em `packages/db` (dono único).

- `public.business_profile`: `company_id uuid primary key references
  company(id) on delete cascade` (1:1), as colunas acima (texto nulo, arrays
  `text[] not null default '{}'`), `updated_at timestamptz not null default
  now()`, `updated_by uuid references profile(id)`.
- `check` nos enums (`market`, `cta_kind`, `stage`, `weekly_videos`) e no
  tamanho dos arrays (`cardinality(...) <= N`). Tamanho dos textos e dos itens é
  validado no `core` (zod).
- RLS: select `to authenticated, app_user` e insert/update `to app_user`, todas
  com `company_id in (select public.current_company_ids())`. Sem delete.
- `grant select ... to authenticated, app_user`; `grant insert, update (cols
  editáveis) ... to app_user`.
- `niche` continua em `company` (a pesquisa, o filtro do cron e o
  `get_workspace` já o leem; movê-lo exigiria deploy casado). A migration só
  soma: código antigo contra a nuvem continua funcionando, então o
  `db push` pode vir antes do deploy.

## Core (`packages/core`)

- `src/business-profile.ts`: opções prontas (rótulo + valor), limites, schema
  zod do patch e `businessProfileToText(profile, niche)`, que gera o markdown
  curto usado pelo MCP (seções só com o que estiver preenchido).
- Ação `updateBusinessProfile(deps, ctx, patch)` em
  `src/actions/business-profile.ts`: patch parcial validado; upsert em
  `business_profile` com `updated_by` do `RequestContext`; se `niche` vier no
  patch, grava em `company` (reaproveita a regra de `updateCompany`: vazio →
  nulo). Tudo numa transação `withUser`. Patch vazio → `invalid_body`.
- Consulta `getBusinessProfile(deps, ctx)`: devolve o perfil (ou os padrões
  vazios se não houver linha) junto com o `niche`.

## Transportes

- **api:** `GET /v1/business-profile` não é necessário (o web lê pelo
  PostgREST); `PATCH /v1/business-profile` chama a ação.
- **MCP:** tools `get_business_profile` (devolve o perfil estruturado e o texto
  de `businessProfileToText`) e `update_business_profile` (patch parcial, mesmo
  schema; erros `invalid_args`). O `get_workspace` ganha `business_profile:
  { filled: boolean, summary: string | null }` (resumo de 1 parágrafo) e, nas
  linhas de texto, "Antes de criar ideias ou roteiros, chame
  `get_business_profile`." Os playbooks/prompts de ideia e roteiro (incluindo
  `desenvolver_ideia` e `escrever_post_linkedin`) ganham um passo inicial: ler o
  perfil e respeitar tom, sempre/nunca fazer, oferta e CTA.

## Pesquisa do dia (`packages/jobs/src/research/`)

- `context.ts` lê `business_profile` da company; `ResearchContext` ganha
  `business` (o que estiver preenchido).
- `plan.ts` e `evaluate.ts` acrescentam ao prompt: o que faz, público, dores,
  desejos, pilares, objetivo e nunca fazer. O `jobs` não importa o `core`: a
  formatação dessas linhas fica no próprio `jobs`.
- O critério de "tem contexto" e o filtro do cron não mudam: o nicho é
  obrigatório no onboarding, então quem tem perfil já entra.

## Web (`apps/web`)

- Onboarding passa de 2 para 6 passos (`?passo=1..6`): os 2 atuais, depois
  Seu negócio, Seu público, Sua voz e Seu momento. O passo 3 exige nicho e o
  que faz; o passo 4 exige o público (os demais campos deles são opcionais);
  os passos 5 e 6 têm "pular". Cada
  passo salva ao avançar (`PATCH /v1/business-profile`), então sair no meio não
  perde o que foi feito. "Concluir" sai do passo 2 e vai para o 6.
- Configurações ganha a seção **Meu negócio** (acima de Projeto) com os mesmos
  quatro blocos; o campo Nicho sai do `ProjectForm` e vai para cá.
- Componentes novos em `components/ui`: `ChipGroup` (única ou várias, limite
  opcional, "+ outro" que vira chip removível) e `ListInput` (itens curtos,
  Enter adiciona, sugestões clicáveis, limite).
- Leitura: `business_profile` pelo PostgREST filtrando por `company_id` do
  workspace.
- Quem já tinha feito o onboarding: banner na home "Complete seu perfil de
  negócio" enquanto `what_you_do` ou `audience` estiverem vazios, com link para
  Configurações → Meu negócio; o banner pode ser fechado (lembrado no
  `localStorage`).

## Testes

- `@repo/db`: tenancy e RLS de `business_profile` (outra company não lê nem
  escreve; `authenticated` não escreve; superadmin lê).
- `@repo/core`: ação com patch parcial, `niche` gravado em `company`, limites
  (itens, tamanho, enums), patch vazio; `businessProfileToText` só com campos
  preenchidos.
- `@repo/mcp`: `get_business_profile`/`update_business_profile` com
  isolamento entre companies; `get_workspace` com o resumo.
- `@repo/jobs`: `loadResearchContext` inclui o perfil; prompts de plano e
  avaliação levam as linhas (fake do Gemini).
- web: vitest de `ChipGroup`, `ListInput` e dos passos; E2E que faz o
  onboarding completo e confere em Configurações.

## Deploy

Migration só soma: `supabase db push` na nuvem e depois redeploy de api, mcp e
web. Atualizar o `CLAUDE.md` (MCP: tools novas; pesquisa: perfil no contexto).

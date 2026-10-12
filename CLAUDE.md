# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## O que é

**autor.ai** — SaaS que organiza a criação de conteúdo de um criador. Junta três
fontes de ideia (próprios posts, posts de rivais, Reddit em alta), analisa com
IA e oferece um agente de chat que transforma ideias em roteiros numa pipeline.
Não gera vídeo nem imagem e não publica.

O Gabriel vende mentoria/implementação por cima do SaaS, por isso existe o
**superadmin** que entra em qualquer company.

**Design do MVP — leia antes de mexer em qualquer coisa:**
[`docs/superpowers/specs/2026-10-12-autor-ai-mvp-design.md`](docs/superpowers/specs/2026-10-12-autor-ai-mvp-design.md).
Telas, schema, fluxos de coleta, tools e ordem de construção estão lá; este
arquivo só guarda as regras que valem em todo turno.

`../gabriel-ai` é **só referência** (schema, outlier por mediana, análise de
vídeo, tools de MCP, frameworks em `workspace/systems/content-engine/`). Nada é
herdado por padrão.

> **Estado:** nada foi scaffoldado ainda. Os comandos abaixo são o alvo;
> confirme que existem antes de citá-los como funcionando.

## Arquitetura

Monorepo **pnpm workspaces + Turborepo**, TypeScript. **Não usa o devkit** do
gabriel-ai (nada de `.devkit/`, gates, `/spec`, `/adr`); o processo é o
Superpowers, abaixo.

| Caminho | O que é |
|---|---|
| `apps/web/` | Next.js (App Router) + Supabase Auth + Realtime |
| `apps/api/` | Hono, servidor contínuo (Railway): `/v1`, chat em streaming, workers pg-boss |
| `apps/mcp/` | Servidor MCP (Streamable HTTP), token pessoal |
| `packages/core/` | Regras de domínio e **as tools** |
| `packages/agent/` | Mastra: agente, prompts, workflows |
| `packages/jobs/` | Jobs e agendamentos do pg-boss |
| `packages/integrations/` | Apify (Instagram, Reddit) e OpenAI; nomes de modelo ficam aqui |
| `packages/db/` | Schema Drizzle + client; dono único do schema |
| `supabase/` | Migrations numeradas (fonte da verdade), seed, config |

### Regras que valem sempre

- **Uma tool, dois consumidores.** Tools vivem em `packages/core`; o agente
  Mastra as chama direto e o `apps/mcp` as expõe. `api` e `mcp` só autenticam e
  delegam — nunca reimplementam tool ou regra.
- **Tenancy por `company_id` + RLS** em toda tabela de domínio, via
  `current_company_ids()` (inclui todas se `profile.is_platform_admin`). O
  `core` acessa o banco **como o usuário**; só os workers da fila usam service
  role, e só para gravar dados coletados. Nenhuma tool usa service role.
- **Leitura pelo Supabase, ação pela API:** o `web` lê direto com o JWT; tudo
  com efeito colateral ou IA passa pelo `apps/api`.
- **Séries temporais só crescem:** `account_snapshot` e `post_snapshot` usam
  `captured_at timestamptz` e nunca são sobrescritos; `post_analysis` é
  versionado por `model`.
- **Drizzle descreve, Supabase CLI aplica.**
- **IA é OpenAI** (via Mastra no chat). Não trocar de provedor sem decisão
  explícita do Gabriel.
- Nomes de pacote neutros (`@repo/*`), sem o nome do produto.
- Apify e OpenAI nunca são chamados em teste: use fixtures gravadas.

## Comandos (alvo)

```bash
pnpm install
pnpm dev                          # turbo dev — web + api
pnpm turbo typecheck
pnpm turbo test
pnpm --filter @repo/api test -- path/to/file.test.ts   # um teste
pnpm exec supabase start          # stack local (Docker)
pnpm exec supabase db reset       # reaplica migrations + seed
```

## Processo de desenvolvimento (Superpowers)

Use as skills do plugin Superpowers via `Skill`, nesta ordem:

1. `superpowers:brainstorming` — antes de qualquer feature ou mudança de comportamento.
2. `superpowers:writing-plans` — transforma o design aprovado em plano.
3. `superpowers:using-git-worktrees` — isola a feature antes de executar o plano.
4. `superpowers:subagent-driven-development` (ou `executing-plans`) para executar,
   com `superpowers:test-driven-development` em cada task.
5. `superpowers:verification-before-completion` — nada é "pronto" sem saída de
   comando que prove.
6. `superpowers:requesting-code-review` → `superpowers:finishing-a-development-branch`.

Bug ou teste falhando: `superpowers:systematic-debugging` antes de propor correção.

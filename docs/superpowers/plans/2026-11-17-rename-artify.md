# Rename autor.ai → artify Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** trocar todo nome visível `autor.ai` (e identificadores `autor-ai` voltados ao usuário) por `artify`.
**Architecture:** substituição textual nos fontes, prompts regenerados, testes ajustados; infra intocada.
**Tech Stack:** pnpm/turbo, vitest. **Spec:** `docs/superpowers/specs/2026-11-17-rename-artify-design.md`

## Global Constraints
- Sempre `artify`, minúsculo (inclusive no início de frase e no wordmark).
- Não tocar: `fly.toml`, `[remotes.autor-ai]` e URLs `autor-ai-umber` no `supabase/config.toml`, `.env*.example`
  (falam do projeto Supabase `autor-ai`), `supabase/migrations/`, `docs/` antigos, `untitled.pen`.

## Review Focus
- Texto gerado (`packages/core/src/mcp/markdown.generated.ts`) tem de bater com os `.md` (regenerar, não editar à mão).
- Concordância: "do autor.ai" → "do artify" lê bem; conferir frases com "O autor.ai".
- Nenhum `autor.ai` restante fora da lista de exclusões (`git grep` no fim).

---

### Task 1: Trocar o nome nos fontes
**Files:** os ~75 arquivos de `git grep -il 'autor\.ai'` fora das exclusões; `ClientTabs.tsx` e `connect.test.tsx`
(`autor-ai` → `artify`); `packages/integrations/src/trends/source.ts` e `test/trends.test.ts` (`artify-research`).
- [ ] Substituir; regenerar o `markdown.generated.ts` pelo script do core.
- [ ] `git grep -i 'autor\.ai'` só lista exclusões.
- [ ] `pnpm typecheck` e testes de web, extension, core (prompts), integrations e mcp (protocolo) passam.
- [ ] Commit.

### Task 2: CLAUDE.md
- [ ] Trocar o nome do produto no `CLAUDE.md`, mantendo os nomes de infra (`autor-ai`, URLs). Commit.

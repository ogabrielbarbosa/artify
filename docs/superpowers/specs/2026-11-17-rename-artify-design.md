# Renomear autor.ai → artify

**Por quê:** o Gabriel trocou o nome do produto para **artify** (sempre minúsculo). A migração para a
estrutura própria (Supabase no Coolify, R2) fica para depois.

## Objetivo
Todo nome visível do produto passa a ser `artify`: wordmark do logo (glifo igual), landing, título/PWA,
e-mails do Supabase (`supabase/templates/`), nome e instruções do servidor MCP, textos de tools e
playbooks (`packages/core/src/mcp`, incluindo o `markdown.generated.ts` regenerado), extensão, textos do
web, `CLAUDE.md`; identificadores voltados ao usuário: `claude mcp add … artify`, `mcpServers.artify`,
user-agent `artify-research`. Testes atualizados.

## Fora do escopo (endereços; mudam com a migração)
Projeto Supabase `autor-ai`, app Fly `autor-ai-api`, projetos/URL da Vercel (`autor-ai-umber.vercel.app`),
`[remotes.autor-ai]` no `config.toml`, specs antigas em `docs/`, `untitled.pen`, migrations já aplicadas.

## Com o Gabriel
Renomear o conector no Claude.ai e a pasta `autoria` → `artify` no fim (a memória do Claude é movida junto).

## Abordagens
Única sensata: trocar o nome visível e manter endereços. Trocar também infra agora obrigaria refazer
OAuth (Meta, LinkedIn, MCP) e redeploy duas vezes, já que a migração vai mudar tudo de novo.

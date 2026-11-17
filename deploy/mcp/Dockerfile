# Servidor MCP (apps/mcp) num processo contínuo na VPS (Coolify).
# Contexto do build: a raiz do repo. Só enfileira: os workers rodam no apps/api.
FROM node:22-bookworm-slim
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NODE_ENV=production
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile --prod=false --filter "@repo/mcp..." \
  && pnpm turbo run build --filter=@repo/mcp...
EXPOSE 8788
HEALTHCHECK --interval=60s --timeout=5s CMD curl -fs http://127.0.0.1:8788/health || exit 1
CMD ["pnpm", "--filter", "@repo/mcp", "start"]

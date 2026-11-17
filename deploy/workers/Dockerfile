# Workers do pg-boss (apps/api com ENABLE_WORKERS=true) num servidor contínuo (VPS, Coolify).
# Contexto do build: a raiz do repo (o fly.toml da raiz aponta para este arquivo).
FROM node:22-bookworm-slim
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NODE_ENV=production
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile --prod=false --filter "@repo/api..." \
  && pnpm turbo run build --filter=@repo/api...
EXPOSE 8787
HEALTHCHECK --interval=60s --timeout=5s CMD curl -fs http://127.0.0.1:8787/v1/health || exit 1
CMD ["pnpm", "--filter", "@repo/api", "start"]

#!/usr/bin/env bash
# Sobe os workers (apps/api com ENABLE_WORKERS=true) na VPS da Vultr, em Docker.
# Uso: scripts/deploy-workers.sh [ref]   (padrão: main; o env fica em /opt/autor-ai/.env no servidor)
set -euo pipefail
HOST="${WORKERS_HOST:-root@216.238.119.178}"
REF="${1:-main}"

git archive --format=tar "$REF" | ssh "$HOST" 'rm -rf /opt/autor-ai/src && mkdir -p /opt/autor-ai/src && tar -x -C /opt/autor-ai/src'
ssh "$HOST" 'set -e
  test -f /opt/autor-ai/.env || { echo "falta /opt/autor-ai/.env no servidor"; exit 1; }
  docker build -q -t autor-ai-workers -f /opt/autor-ai/src/deploy/workers/Dockerfile /opt/autor-ai/src
  docker rm -f autor-ai-workers >/dev/null 2>&1 || true
  docker run -d --name autor-ai-workers --restart unless-stopped --memory 1536m \
    --env-file /opt/autor-ai/.env -e ENABLE_WORKERS=true -e PORT=8787 \
    -p 127.0.0.1:8787:8787 autor-ai-workers
  docker image prune -f >/dev/null'
echo "workers no ar em $HOST (logs: ssh $HOST docker logs -f autor-ai-workers)"

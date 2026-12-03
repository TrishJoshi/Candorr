#!/usr/bin/env bash
# From your machine: deploy what is on GitHub main to the server.
#   deploy/deploy.sh          git pull on the server, install deps, restart, health check
#   deploy/deploy.sh --env    also copy the local .env first (the only file written directly)
set -euo pipefail
HOST=${CANDORR_HOST:-root@86.38.182.55}
cd "$(dirname "$0")/.."
[ -z "$(git status --porcelain)" ] || { echo "Uncommitted changes; commit and push first."; exit 1; }
git fetch -q origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || { echo "HEAD is not origin/main; push first."; exit 1; }
if [ "${1:-}" = "--env" ]; then
  scp -q .env "$HOST:/opt/candorr/app/.env"
  ssh "$HOST" 'chown candorr:candorr /opt/candorr/app/.env && chmod 600 /opt/candorr/app/.env'
  echo "Sent .env"
fi
ssh "$HOST" 'bash /opt/candorr/app/deploy/update.sh'

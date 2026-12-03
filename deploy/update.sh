#!/usr/bin/env bash
# On the server: pull main from GitHub, install deps, restart, health check.
set -euo pipefail
APP=/opt/candorr/app
VENV=/opt/candorr/venv
sudo -u candorr git -C "$APP" pull --ff-only -q
export UV_PYTHON_INSTALL_DIR=/opt/candorr/python UV_CACHE_DIR=/opt/candorr/uv-cache
uv pip install -q -p "$VENV" -r "$APP/requirements.txt"
systemctl daemon-reload
systemctl restart candorr
bash "$APP/deploy/nginx-select.sh"
for i in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:8000/api/health >/dev/null 2>&1; then
    echo "OK $(git -C "$APP" log -1 --format='%h %s')"; exit 0
  fi
  sleep 1
done
echo "Health check failed"; journalctl -u candorr -n 40 --no-pager; exit 1

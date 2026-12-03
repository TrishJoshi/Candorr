#!/usr/bin/env bash
# One-time (idempotent) server setup. Run on the server from the git checkout:
#   git clone https://github.com/TrishJoshi/Candorr.git /opt/candorr/app && bash /opt/candorr/app/deploy/setup.sh
# Everything it installs comes from this repo (systemd unit and nginx site are linked, not copied).
set -euo pipefail
APP=/opt/candorr/app
VENV=/opt/candorr/venv

apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nginx git curl ca-certificates >/dev/null

id candorr >/dev/null 2>&1 || useradd --system --home-dir /opt/candorr/home --create-home --shell /usr/sbin/nologin candorr
chown -R candorr:candorr "$APP"
git config --system --add safe.directory "$APP" || true

# uv: pinned Python 3.12 (umap/hdbscan/torch wheels) independent of the system Python
command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=/usr/local/bin UV_NO_MODIFY_PATH=1 sh
export UV_PYTHON_INSTALL_DIR=/opt/candorr/python UV_CACHE_DIR=/opt/candorr/uv-cache
[ -x "$VENV/bin/python" ] || uv venv -q -p 3.12 "$VENV"
uv pip install -q -p "$VENV" torch --index-url https://download.pytorch.org/whl/cpu
uv pip install -q -p "$VENV" -r "$APP/requirements.txt"
chown -R candorr:candorr /opt/candorr/venv /opt/candorr/python

systemctl link "$APP/deploy/candorr.service"
systemctl daemon-reload
systemctl enable candorr >/dev/null

ln -sf "$APP/deploy/nginx-candorr.conf" /etc/nginx/sites-enabled/candorr
rm -f /etc/nginx/sites-enabled/default
nginx -t -q && systemctl reload nginx

[ -f "$APP/.env" ] || echo "WARNING: $APP/.env is missing; run deploy/deploy.sh --env from your machine"
bash "$APP/deploy/update.sh"

#!/usr/bin/env bash
# On the server: get/renew the Let's Encrypt certificate (webroot; certbot never edits nginx config).
set -euo pipefail
APP=/opt/candorr/app
DOMAIN=86.38.182.55.compute.verda.run
command -v certbot >/dev/null || DEBIAN_FRONTEND=noninteractive apt-get install -y -qq certbot >/dev/null
bash "$APP/deploy/nginx-select.sh"     # HTTP site serves the challenge
certbot certonly --webroot -w /var/www/certbot -d "$DOMAIN" --non-interactive --agree-tos \
  --register-unsafely-without-email --keep-until-expiring --deploy-hook "systemctl reload nginx"
bash "$APP/deploy/nginx-select.sh"     # switch to HTTPS

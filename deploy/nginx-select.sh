#!/usr/bin/env bash
# Link the HTTPS site once its certificate exists, else the HTTP-only site; reload nginx.
set -euo pipefail
APP=/opt/candorr/app
DOMAIN=86.38.182.55.compute.verda.run
mkdir -p /var/www/certbot
if [ -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then SITE=nginx-https.conf; else SITE=nginx-http.conf; fi
ln -sfn "$APP/deploy/$SITE" /etc/nginx/sites-enabled/candorr
rm -f /etc/nginx/sites-enabled/default
nginx -t -q && systemctl reload nginx
echo "nginx: $SITE"

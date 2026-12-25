#!/usr/bin/env bash
# Installs or updates the PRGLauncher site and functions on the Oracle server.
# Run as the sudo user from the unpacked release folder:  bash server/setup.sh
# Safe to run again; it leaves /etc/prglauncher/env (the keys) untouched once
# it exists and does not touch other nginx sites.
set -euo pipefail

HOST=prg.145-241-163-181.sslip.io
# The address people see. It has its own nginx file and certificate, so trouble
# with DuckDNS leaves the first address, which launchers call, working.
PUBLIC_HOST=prglauncher.duckdns.org
SRC="$(cd "$(dirname "$0")/.." && pwd)"
APP=/opt/prglauncher
WEB=/var/www/prglauncher
ENV_DIR=/etc/prglauncher

id prglauncher >/dev/null 2>&1 || sudo useradd --system --no-create-home --shell /usr/sbin/nologin prglauncher

# Functions: only the server wrapper and the two handlers.
sudo install -d -m 755 "$APP/server" "$APP/netlify/functions"
sudo install -m 644 "$SRC/server/functions-server.cjs" "$SRC/server/vpn-key.js" "$APP/server/"
sudo install -m 644 "$SRC/netlify/functions/rawg-search.js" "$SRC/netlify/functions/steam-library.js" "$APP/netlify/functions/"

# Site: the guest page, swapped in whole.
sudo install -d -m 755 "$WEB.new"
sudo cp -r "$SRC/web-dashboard/." "$WEB.new/"
sudo rm -rf "$WEB.new/_retired" "$WEB.new/README.md"
sudo find "$WEB.new" -type d -exec chmod 755 {} + && sudo find "$WEB.new" -type f -exec chmod 644 {} +
if [ -d "$WEB" ]; then sudo rm -rf "$WEB.old" && sudo mv "$WEB" "$WEB.old"; fi
sudo mv "$WEB.new" "$WEB" && sudo rm -rf "$WEB.old"

# Keys: created once with the public Firebase web key only.
sudo install -d -m 700 "$ENV_DIR"
# The folder is readable by root only, so the check needs sudo: without it the
# file always looks missing and the keys would be overwritten.
if ! sudo test -e "$ENV_DIR/env"; then
  printf 'FIREBASE_WEB_API_KEY=AIzaSyBL-IHjUiSlmJ2N_caWx_MWAI8v2RL4Rpw\nRAWG_API_KEY=\nSTEAM_WEB_API_KEY=\n' | sudo tee "$ENV_DIR/env" >/dev/null
  sudo chmod 600 "$ENV_DIR/env"
fi

sudo install -m 644 "$SRC/server/prglauncher-functions.service" /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now prglauncher-functions >/dev/null
sudo systemctl restart prglauncher-functions

# Browser VPN: a user that can only forward connections, over the SSH that is
# already here. The limits come before the user can log in, and a refused SSH
# setting is taken back, so it can never lock the owner out.
id prgvpn >/dev/null 2>&1 || sudo useradd --system --home-dir /nonexistent --no-create-home --shell /bin/sh prgvpn
sudo install -m 755 "$SRC/server/prg-vpn-keys" "$SRC/server/prg-vpn-firewall" /usr/local/sbin/
sudo install -m 644 "$SRC/server/prg-vpn-firewall.service" /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable prg-vpn-firewall >/dev/null 2>&1
sudo systemctl restart prg-vpn-firewall
sudo install -m 644 "$SRC/server/sshd-prgvpn.conf" /etc/ssh/sshd_config.d/70-prgvpn.conf
if sudo sshd -t; then sudo systemctl reload ssh; else sudo rm /etc/ssh/sshd_config.d/70-prgvpn.conf; echo "SSH refused the VPN settings; they were removed"; exit 1; fi

# nginx: install the HTTP site once; certbot then adds HTTPS to the same file.
if [ ! -f /etc/nginx/sites-available/prglauncher ]; then
  sudo install -m 644 "$SRC/server/nginx-prglauncher.conf" /etc/nginx/sites-available/prglauncher
  sudo ln -sf /etc/nginx/sites-available/prglauncher /etc/nginx/sites-enabled/prglauncher
  sudo nginx -t
  sudo systemctl reload nginx
fi
if ! sudo test -d "/etc/letsencrypt/live/$HOST"; then
  sudo certbot --nginx -d "$HOST" --non-interactive --agree-tos --register-unsafely-without-email --redirect
fi
if [ ! -f /etc/nginx/sites-available/prglauncher-public ]; then
  sed -E "/^limit_req_zone/d; s/server_name .*;/server_name $PUBLIC_HOST;/" "$SRC/server/nginx-prglauncher.conf" | sudo tee /etc/nginx/sites-available/prglauncher-public >/dev/null
  sudo ln -sf /etc/nginx/sites-available/prglauncher-public /etc/nginx/sites-enabled/prglauncher-public
  sudo nginx -t
  sudo systemctl reload nginx
fi
if ! sudo test -d "/etc/letsencrypt/live/$PUBLIC_HOST"; then
  # The first address must be updated even when this certificate is refused.
  sudo certbot --nginx -d "$PUBLIC_HOST" --non-interactive --agree-tos --register-unsafely-without-email --redirect || echo "No certificate for $PUBLIC_HOST yet"
fi
# Compression, and HTTP/2 on this site's HTTPS server (certbot wrote it without).
sudo install -m 644 "$SRC/server/nginx-performance.conf" /etc/nginx/conf.d/prglauncher-performance.conf
sudo sed -i -E '/http2/! s/^(\s*listen (\[::\]:)?443 ssl)( ipv6only=on)?;/\1 http2\3;/' /etc/nginx/sites-available/prglauncher /etc/nginx/sites-available/prglauncher-public
# A site installed before 1.4.0 has no cache rule yet.
grep -q 'expires -1;' /etc/nginx/sites-available/prglauncher || sudo sed -i -E 's/^(\s*)charset utf-8;/&\n\1expires -1;/' /etc/nginx/sites-available/prglauncher
sudo nginx -t && sudo systemctl reload nginx

sleep 1
systemctl is-active prglauncher-functions
echo "Site: https://$PUBLIC_HOST/ and https://$HOST/"

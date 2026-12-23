#!/usr/bin/env bash
set -euo pipefail

# YKsocial One-Shot Ubuntu VPS Bootstrap Script
# Usage: sudo bash deploy/vps-setup.sh social.yourdomain.com

DOMAIN="${1:-}"
APP_DIR="/var/www/yksocial"
REPO_URL="https://github.com/muhammednnnawar-ops/YKsocial.git"

echo "==> Installing Node.js 22, PM2, Nginx, and Certbot..."
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get update -y
apt-get install -y nodejs nginx git certbot python3-certbot-nginx
npm install -g pm2

echo "==> Cloning or updating YKsocial in ${APP_DIR}..."
mkdir -p /var/www
if [ -d "${APP_DIR}/.git" ]; then
  cd "${APP_DIR}" && git pull origin main
else
  git clone "${REPO_URL}" "${APP_DIR}"
  cd "${APP_DIR}"
fi

if [ ! -f "${APP_DIR}/.env" ]; then
  cp "${APP_DIR}/.env.example" "${APP_DIR}/.env"
  echo "Created ${APP_DIR}/.env — edit it to add FIREBASE_SERVICE_ACCOUNT_PATH, GEMINI_API_KEY, and OAuth keys."
fi

echo "==> Building application..."
npm install
npm run build
npm prune --omit=dev

echo "==> Starting YKsocial with PM2..."
pm2 delete yksocial 2>/dev/null || true
pm2 start server.js --name yksocial --env production
pm2 save
pm2 startup systemd -u root --hp /root || true

if [ -n "${DOMAIN}" ]; then
  echo "==> Configuring Nginx + HTTPS for ${DOMAIN}..."
  sed "s/DOMAIN_PLACEHOLDER/${DOMAIN}/g" "${APP_DIR}/deploy/nginx-yksocial.conf" > "/etc/nginx/sites-available/yksocial"
  ln -sf /etc/nginx/sites-available/yksocial /etc/nginx/sites-enabled/yksocial
  nginx -t && systemctl reload nginx
  certbot --nginx -d "${DOMAIN}" --non-interactive --agree-tos -m "admin@${DOMAIN}" || true
fi

echo "==> Done! YKsocial is running on port 8080 via PM2."

#!/usr/bin/env bash
set -euo pipefail

VPS_IP="${1:-162.35.229.37}"
DOMAIN="${2:-$(echo "${VPS_IP}" | tr . -).sslip.io}"
APP_DIR="/opt/hitrate"
DB_NAME="hitrate"
DB_USER="hitrate"
DB_PASS="hitrate_vps_2026"

echo "==> [1/6] Установка PostgreSQL, Nginx и curl..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq postgresql postgresql-contrib nginx curl ca-certificates gnupg

echo "==> [2/6] Проверка Node.js..."
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -qq nodejs
fi
echo "Node.js: $(node -v)"

echo "==> [3/6] Настройка PostgreSQL и таблиц..."
systemctl enable --now postgresql

sudo -u postgres psql -tc "SELECT 1 FROM pg_roles WHERE rolname='${DB_USER}'" | grep -q 1 || \
  sudo -u postgres psql -c "CREATE USER ${DB_USER} WITH PASSWORD '${DB_PASS}';"

sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'" | grep -q 1 || \
  sudo -u postgres psql -c "CREATE DATABASE ${DB_NAME} OWNER ${DB_USER};"

sudo -u postgres psql -d "${DB_NAME}" -c "GRANT ALL PRIVILEGES ON SCHEMA public TO ${DB_USER};" >/dev/null

PGPASSWORD="${DB_PASS}" psql -h 127.0.0.1 -U "${DB_USER}" -d "${DB_NAME}" -f "${APP_DIR}/db/schema.sql"
PGPASSWORD="${DB_PASS}" psql -h 127.0.0.1 -U "${DB_USER}" -d "${DB_NAME}" -f "${APP_DIR}/db/seed.sql"

echo "==> [4/6] Установка зависимостей сервера и настройка .env..."
cd "${APP_DIR}/server"
npm install --omit=dev --no-audit --no-fund

if [ ! -f "${APP_DIR}/server/.env" ]; then
  cp "${APP_DIR}/server/.env.example" "${APP_DIR}/server/.env"
fi

# Обновляем PORT, PUBLIC_BASE_URL и DATABASE_URL под VPS (сохраняя AI_* переменные)
grep -vE '^(PORT|PUBLIC_BASE_URL|DATABASE_URL)=' "${APP_DIR}/server/.env" > "${APP_DIR}/server/.env.tmp" || true
{
  echo "PORT=3000"
  echo "PUBLIC_BASE_URL=https://${DOMAIN}"
  echo "DATABASE_URL=postgresql://${DB_USER}:${DB_PASS}@127.0.0.1:5432/${DB_NAME}"
  cat "${APP_DIR}/server/.env.tmp"
} > "${APP_DIR}/server/.env"
rm -f "${APP_DIR}/server/.env.tmp"
chmod 600 "${APP_DIR}/server/.env"

echo "==> [5/6] Настройка systemd-сервиса hitrate..."
cat >/etc/systemd/system/hitrate.service <<EOF
[Unit]
Description=HitRate API & QR Redirect Server
After=network.target postgresql.service

[Service]
Type=simple
WorkingDirectory=${APP_DIR}/server
ExecStart=/usr/bin/node src/index.js
Restart=always
RestartSec=3
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable hitrate
systemctl restart hitrate

echo "==> [6/6] Настройка Nginx и HTTPS (Let's Encrypt)..."
cat >/etc/nginx/sites-available/hitrate <<EOF
server {
    listen 80 default_server;
    server_name ${DOMAIN};

    client_max_body_size 25M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    }
}
EOF

rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/hitrate /etc/nginx/sites-enabled/hitrate
nginx -t
systemctl enable --now nginx
systemctl reload nginx

# Открываем порты 80/443, если включён ufw
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp || true
  ufw allow 443/tcp || true
fi

# TLS-сертификат Let's Encrypt (certbot правит конфиг Nginx и включает редирект 80 -> 443)
apt-get install -y -qq certbot python3-certbot-nginx
certbot --nginx -d "${DOMAIN}" --non-interactive --agree-tos --register-unsuggested --email "admin@${DOMAIN}" --redirect || echo "ВНИМАНИЕ: сертификат не выпущен, сервер работает по HTTP"
systemctl reload nginx
sleep 2
echo "==> Проверка работы сервера:"
curl -sS "https://${DOMAIN}/api/health"
echo ""
echo "ГОТОВО! Сервер доступен по адресу: https://${DOMAIN}"

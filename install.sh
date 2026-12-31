#!/usr/bin/env bash
set -euo pipefail

# HesabYar — Isolated One-Command Linux VPS Installer
# Installs everything cleanly inside /opt/hesabyar without modifying system Node or existing services.

INSTALL_DIR="/opt/hesabyar"
REPO_URL="${HESABYAR_REPO:-https://github.com/itsimyasi/hesabyar.git}"

if [ "$(id -u)" -ne 0 ]; then
  echo "Please run this installer as root (e.g. sudo bash install.sh)"
  exit 1
fi

ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64) NODE_ARCH="x64"; CADDY_ARCH="amd64" ;;
  aarch64|arm64) NODE_ARCH="arm64"; CADDY_ARCH="arm64" ;;
  *) echo "Unsupported architecture: $ARCH"; exit 1 ;;
esac

echo ""
echo "=================================================="
echo "   HesabYar (حساب‌یار هوشمند) — Linux VPS Installer"
echo "=================================================="
echo ""

# Ensure basic tools exist (curl, tar, xz, git)
if ! command -v curl >/dev/null 2>&1 || ! command -v git >/dev/null 2>&1 || ! command -v xz >/dev/null 2>&1; then
  if command -v apt-get >/dev/null 2>&1; then
    apt-get update -qq
    apt-get install -y -qq curl git xz-utils ca-certificates
  else
    echo "Please install curl, git, and xz first."
    exit 1
  fi
fi

# Interactive configuration (reads from /dev/tty when piped via curl | bash)
read -r -p "Port to run HesabYar on [4000]: " APP_PORT < /dev/tty || APP_PORT=""
APP_PORT="${APP_PORT:-4000}"

read -r -p "Domain for automatic HTTPS (optional, e.g. finance.example.com — leave empty for IP:PORT): " APP_DOMAIN < /dev/tty || APP_DOMAIN=""

read -r -p "Web dashboard login password (recommended for public servers): " APP_PASSWORD < /dev/tty || APP_PASSWORD=""

read -r -p "Gemini API Key from aistudio.google.com (optional, can add later in UI): " GEMINI_API_KEY < /dev/tty || GEMINI_API_KEY=""

read -r -p "Telegram Bot Token from @BotFather (optional, can add later in UI): " TELEGRAM_BOT_TOKEN < /dev/tty || TELEGRAM_BOT_TOKEN=""

echo ""
echo "==> Setting up directory: ${INSTALL_DIR}"
mkdir -p "${INSTALL_DIR}/runtime" "${INSTALL_DIR}/data"

# Install isolated Node.js 24 LTS (includes native node:sqlite)
if [ ! -x "${INSTALL_DIR}/runtime/node/bin/node" ]; then
  echo "==> Downloading isolated Node.js 24 LTS (${NODE_ARCH})..."
  NODE_VER=$(curl -fsSL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt | grep -m1 "linux-${NODE_ARCH}.tar.xz" | sed -E "s/.*node-(v[0-9.]+)-linux-${NODE_ARCH}.tar.xz/\1/")
  curl -fsSL "https://nodejs.org/dist/latest-v24.x/node-${NODE_VER}-linux-${NODE_ARCH}.tar.xz" -o /tmp/hesabyar-node.tar.xz
  mkdir -p "${INSTALL_DIR}/runtime/node"
  tar -xJf /tmp/hesabyar-node.tar.xz -C "${INSTALL_DIR}/runtime/node" --strip-components=1
  rm -f /tmp/hesabyar-node.tar.xz
fi
echo "Node version: $(${INSTALL_DIR}/runtime/node/bin/node -v)"

# Clone or update source code
if [ -d "${INSTALL_DIR}/app/.git" ]; then
  echo "==> Updating existing HesabYar repository..."
  git -C "${INSTALL_DIR}/app" pull --ff-only
else
  echo "==> Cloning HesabYar repository..."
  rm -rf "${INSTALL_DIR}/app"
  git clone --depth 1 "${REPO_URL}" "${INSTALL_DIR}/app"
fi

# Build project
echo "==> Installing dependencies and building HesabYar..."
cd "${INSTALL_DIR}/app"
PATH="${INSTALL_DIR}/runtime/node/bin:$PATH" npm install --no-audit --no-fund
PATH="${INSTALL_DIR}/runtime/node/bin:$PATH" npm run build

# Link persistent data directory & write .env (preserve existing .env if present)
ln -sfn "${INSTALL_DIR}/data" "${INSTALL_DIR}/app/data"
if [ ! -f "${INSTALL_DIR}/app/.env" ]; then
  cat > "${INSTALL_DIR}/app/.env" <<EOF
GEMINI_API_KEY=${GEMINI_API_KEY}
GEMINI_MODEL=gemini-helium
TELEGRAM_BOT_TOKEN=${TELEGRAM_BOT_TOKEN}
TELEGRAM_ALLOWED_USERS=
APP_PASSWORD=${APP_PASSWORD}
PORT=${APP_PORT}
EOF
  chmod 600 "${INSTALL_DIR}/app/.env"
fi

# Create systemd service for HesabYar
cat > /etc/systemd/system/hesabyar.service <<EOF
[Unit]
Description=HesabYar Personal & Business Finance Manager
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}/app
ExecStart=${INSTALL_DIR}/runtime/node/bin/node ${INSTALL_DIR}/app/dist/server/index.js
Restart=always
RestartSec=3
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now hesabyar.service

# Optional automatic HTTPS via isolated Caddy
if [ -n "${APP_DOMAIN}" ]; then
  echo "==> Setting up isolated Caddy for automatic HTTPS (${APP_DOMAIN})..."
  if [ ! -x "${INSTALL_DIR}/runtime/caddy" ]; then
    curl -fsSL "https://caddyserver.com/api/download?os=linux&arch=${CADDY_ARCH}" -o "${INSTALL_DIR}/runtime/caddy"
    chmod +x "${INSTALL_DIR}/runtime/caddy"
  fi

  cat > "${INSTALL_DIR}/Caddyfile" <<EOF
{
  storage file_system {
    root ${INSTALL_DIR}/runtime/caddy-data
  }
}

${APP_DOMAIN} {
  encode zstd gzip
  reverse_proxy 127.0.0.1:${APP_PORT}
}
EOF

  cat > /etc/systemd/system/hesabyar-caddy.service <<EOF
[Unit]
Description=HesabYar HTTPS Reverse Proxy (Caddy)
After=network-online.target hesabyar.service
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}
ExecStart=${INSTALL_DIR}/runtime/caddy run --config ${INSTALL_DIR}/Caddyfile --adapter caddyfile
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

  systemctl daemon-reload
  systemctl enable --now hesabyar-caddy.service
fi

sleep 2
echo ""
echo "=================================================="
echo " ✅ HesabYar installed and running!"
if [ -n "${APP_DOMAIN}" ]; then
  echo " 🌐 URL: https://${APP_DOMAIN}"
else
  SERVER_IP=$(curl -fsS --max-time 4 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')
  echo " 🌐 URL: http://${SERVER_IP}:${APP_PORT}"
fi
echo " 📁 Data & SQLite DB: ${INSTALL_DIR}/data/hesabyar.db"
echo " 🔧 Manage service: systemctl status|restart|stop hesabyar"
echo "=================================================="

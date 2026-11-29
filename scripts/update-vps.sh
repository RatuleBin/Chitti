#!/usr/bin/env bash
set -euo pipefail

echo "==> Updating Chitti on VPS..."

APP_DIR=""
for candidate in "/root/Chitti" "$HOME/Chitti" "/var/www/Chitti" "/var/www/chitti" "/opt/Chitti" "/opt/chitti" "$(pwd)"; do
  if [ -d "$candidate/.git" ]; then
    APP_DIR="$candidate"
    break
  fi
done

if [ -z "$APP_DIR" ]; then
  echo "==> Cloning RatuleBin/Chitti into /root/Chitti..."
  git clone https://github.com/RatuleBin/Chitti.git /root/Chitti
  APP_DIR="/root/Chitti"
fi

echo "==> Using app directory: $APP_DIR"
cd "$APP_DIR"

# Preserve .env if it lived in the old /chitti subdirectory before repo consolidation
if [ ! -f "$APP_DIR/.env" ] && [ -f "$APP_DIR/chitti/.env" ]; then
  echo "==> Migrating .env from legacy chitti/.env to $APP_DIR/.env"
  cp "$APP_DIR/chitti/.env" "$APP_DIR/.env"
fi

echo "==> Fetching latest main branch from GitHub..."
git fetch origin main
git reset --hard origin/main

if [ -f "docker-compose.yml" ] && command -v docker >/dev/null 2>&1 && docker compose ps --status running 2>/dev/null | grep -q chitti; then
  echo "==> Rebuilding and restarting Docker Compose stack..."
  docker compose up -d --build
else
  echo "==> Installing dependencies and building production bundle..."
  npm ci
  npm run build

  if command -v pm2 >/dev/null 2>&1; then
    echo "==> Updating PM2 process to run from $APP_DIR..."
    pm2 delete chitti >/dev/null 2>&1 || true
    pm2 start npm --name "chitti" --cwd "$APP_DIR" -- start
    pm2 save
  elif systemctl list-unit-files 2>/dev/null | grep -q '^chitti\.service'; then
    echo "==> Restarting systemd service chitti..."
    sudo systemctl restart chitti
  else
    echo "==> Build complete! Start the server with: npm start"
  fi
fi

echo "==> Chitti VPS update complete!"

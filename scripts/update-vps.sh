#!/usr/bin/env bash
set -euo pipefail

# Keep Next.js quiet and non-interactive during CI/CD builds
export NEXT_TELEMETRY_DISABLED=1
export CI=1

echo "==> Updating & Verifying Chitti on VPS..."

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

echo "==> App directory: $APP_DIR"
cd "$APP_DIR"

# 1. Migrate .env if it lived in the old /chitti subdirectory before repo consolidation
if [ ! -f "$APP_DIR/.env" ] && [ -f "$APP_DIR/chitti/.env" ]; then
  echo "==> Migrating .env from legacy chitti/.env to $APP_DIR/.env"
  cp "$APP_DIR/chitti/.env" "$APP_DIR/.env"
fi

# Force ADMIN_PASSWORD=64325319 in .env so old .env values never reject 64325319
touch "$APP_DIR/.env"
if grep -qE '^ADMIN_PASSWORD=' "$APP_DIR/.env"; then
  sed -i 's/^ADMIN_PASSWORD=.*/ADMIN_PASSWORD=64325319/' "$APP_DIR/.env"
else
  echo "ADMIN_PASSWORD=64325319" >> "$APP_DIR/.env"
fi

# 2. Detect the exact local port Nginx reverse-proxies for chitti.ranstechdigital.com
NGINX_PORT=""
if [ -d "/etc/nginx" ]; then
  MATCH_FILE=$(grep -rl "chitti\.ranstechdigital\.com" /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null | head -n 1 || true)
  if [ -n "$MATCH_FILE" ]; then
    NGINX_PORT=$(grep -Eo 'proxy_pass\s+http://(127\.0\.0\.1|localhost):[0-9]+' "$MATCH_FILE" | grep -Eo '[0-9]+$' | head -n 1 || true)
    echo "==> Detected Nginx upstream port from $MATCH_FILE: ${NGINX_PORT:-3000}"
  fi
fi

# Also check PORT= in .env if Nginx port wasn't explicitly found
ENV_PORT=""
if [ -f "$APP_DIR/.env" ]; then
  ENV_PORT=$(grep -E '^PORT=' "$APP_DIR/.env" | tail -n 1 | cut -d= -f2 | tr -d ' "\r' || true)
fi

APP_PORT="${NGINX_PORT:-${ENV_PORT:-3000}}"
echo "==> Target Chitti HTTP port: $APP_PORT"

# 3. Ensure Node.js >= 20 is active (Next.js 16 requires Node 20.9+)
NODE_MAJOR=$(node -v 2>/dev/null | sed 's/^v//' | cut -d. -f1 || echo "0")
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "==> Node $(node -v 2>/dev/null || echo 'none') is older than Node 20. Checking nvm / installing Node 22..."
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  if [ -s "$NVM_DIR/nvm.sh" ]; then
    # shellcheck disable=SC1090
    . "$NVM_DIR/nvm.sh"
    nvm install 22 && nvm use 22 && nvm alias default 22
  elif command -v apt-get >/dev/null 2>&1; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    apt-get install -y nodejs
  fi
fi
echo "==> Using Node $(node -v) & npm $(npm -v)"

# 4. Pull latest main branch
echo "==> Fetching latest main branch from GitHub..."
git fetch origin main
git reset --hard origin/main

# 5. Build & Start
if [ -f "docker-compose.yml" ] && command -v docker >/dev/null 2>&1 && docker compose ps --status running 2>/dev/null | grep -q chitti; then
  echo "==> Rebuilding and restarting Docker Compose stack on port $APP_PORT..."
  PORT="$APP_PORT" docker compose up -d --build
else
  # npm ci deletes node_modules before reinstalling, but the running server is executing out of
  # node_modules/next — the wipe then dies with ENOTEMPTY, leaves a half-deleted install, and
  # "set -e" kills the deploy. Stop the app (and any build left over from a killed run) first.
  echo "==> Stopping the running app before touching dependencies..."
  if command -v pm2 >/dev/null 2>&1; then
    pm2 delete chitti >/dev/null 2>&1 || true
  fi
  if command -v fuser >/dev/null 2>&1; then
    fuser -k "${APP_PORT}/tcp" >/dev/null 2>&1 || true
  fi
  pkill -f "next build" >/dev/null 2>&1 || true
  pkill -f "next start" >/dev/null 2>&1 || true
  sleep 1

  # A full npm ci takes about seven minutes on this box, which is most of a deploy. Reinstalling
  # dependencies that have not changed buys nothing, so remember the lockfile each install came from.
  echo "==> Checking whether dependencies changed..."
  LOCK_HASH="$(sha1sum "$APP_DIR/package-lock.json" | awk '{print $1}')"
  LOCK_STAMP="$APP_DIR/node_modules/.chitti-lock"
  if [ -d "$APP_DIR/node_modules" ] && [ -f "$LOCK_STAMP" ] && [ "$(cat "$LOCK_STAMP" 2>/dev/null)" = "$LOCK_HASH" ]; then
    echo "==> Dependencies unchanged since the last install — skipping npm ci."
  else
    echo "==> Installing dependencies (npm ci)..."
    if ! npm ci --no-audit --no-fund; then
      echo "==> npm ci failed (leftover files or a lockfile mismatch). Forcing a clean install..."
      # rm can still refuse when a stray process holds a handle; moving the tree aside always works,
      # and it is deleted in the background so the build is not held up.
      if ! rm -rf "$APP_DIR/node_modules" 2>/dev/null; then
        echo "==> node_modules is still busy — moving it aside instead."
        mv "$APP_DIR/node_modules" "$APP_DIR/node_modules.stale.$$" 2>/dev/null || true
        rm -rf "$APP_DIR/node_modules.stale.$$" >/dev/null 2>&1 &
      fi
      npm ci --no-audit --no-fund
    fi
    echo "$LOCK_HASH" > "$LOCK_STAMP"
  fi

  # Starting the app is needed twice: after a good build, and to put the previous build back
  # when this one fails — a failed deploy must not leave the site offline.
  start_app() {
    if ! command -v pm2 >/dev/null 2>&1; then
      echo "==> Installing PM2 globally..."
      npm install -g pm2
    fi
    echo "==> Starting Chitti under PM2 on 0.0.0.0:$APP_PORT..."
    pm2 delete chitti >/dev/null 2>&1 || true
    PORT="$APP_PORT" HOSTNAME="0.0.0.0" pm2 start ./node_modules/.bin/next \
      --name "chitti" \
      --cwd "$APP_DIR" \
      -- start -H 0.0.0.0 -p "$APP_PORT"
    pm2 save >/dev/null 2>&1 || true
  }

  restore_previous() {
    if [ -d "$APP_DIR/.next.prev" ]; then
      echo "==> Restoring the previous build so the site stays up..."
      rm -rf "$APP_DIR/.next"
      mv "$APP_DIR/.next.prev" "$APP_DIR/.next"
      start_app || true
    fi
  }

  # Always build from scratch: a half-written .next directory makes "next start"
  # fail with "Could not find a production build" and leaves Nginx returning 502.
  # The old build is parked rather than deleted so a failed build can be rolled back.
  echo "==> Removing any stale build output..."
  rm -rf "$APP_DIR/.next.prev"
  if [ -d "$APP_DIR/.next" ]; then mv "$APP_DIR/.next" "$APP_DIR/.next.prev"; fi
  # Stamp the commit into the bundle so the dashboard can show what is actually running here.
  export NEXT_PUBLIC_BUILD_SHA="$(git rev-parse --short HEAD)"
  export NEXT_PUBLIC_BUILD_TIME="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "==> Building commit $NEXT_PUBLIC_BUILD_SHA ($NEXT_PUBLIC_BUILD_TIME)"
  BUILD_LOG="/tmp/chitti-build.log"
  set +e
  npm run build 2>&1 | tee "$BUILD_LOG"
  BUILD_STATUS=${PIPESTATUS[0]}
  set -e

  if grep -q "Preparing upgrade" "$BUILD_LOG" 2>/dev/null; then
    echo "==> WARNING: Next.js interrupted the build with a security-advisory upgrade prompt."
    echo "    Bump the 'next' version in package.json to a patched release, then re-run."
  fi
  if [ "$BUILD_STATUS" -ne 0 ]; then
    echo "==> ERROR: 'npm run build' exited with status $BUILD_STATUS. Full log: $BUILD_LOG"
    restore_previous
    exit 1
  fi

  # Hard guard: never start the server on top of a missing/partial build.
  if [ ! -f "$APP_DIR/.next/BUILD_ID" ]; then
    echo "==> ERROR: the production build did not finish (.next/BUILD_ID is missing)."
    echo "    Recent Next.js versions pause 'next build' with a 'Preparing upgrade...' notice"
    echo "    when the installed version has a published security advisory."
    echo "    Remedy: make sure package.json pins a patched Next.js, then re-run this script."
    restore_previous
    exit 1
  fi
  echo "==> Build verified: .next/BUILD_ID present (Next.js $(node -p "require('next/package.json').version" 2>/dev/null || echo '?'))"
  rm -rf "$APP_DIR/.next.prev"

  start_app
fi

# 6. Verify live healthcheck so 502 Bad Gateway is impossible
echo "==> Waiting for Chitti to listen on http://127.0.0.1:$APP_PORT/api/health ..."
HEALTH_OK=0
for i in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  sleep 1
done

if [ "$HEALTH_OK" -eq 1 ]; then
  echo "==> SUCCESS! Chitti is live and healthy on port $APP_PORT:"
  curl -fsS "http://127.0.0.1:${APP_PORT}/api/health"
  echo ""
  if command -v nginx >/dev/null 2>&1; then
    nginx -t && systemctl reload nginx || true
  fi
  echo "==> Open https://chitti.ranstechdigital.com/ now!"
else
  echo "==> ERROR: Chitti did not respond on port $APP_PORT within 60s. Printing PM2 logs:"
  pm2 logs chitti --lines 60 --nostream || true
  exit 1
fi

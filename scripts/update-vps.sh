#!/usr/bin/env bash
set -euo pipefail

# Keep Next.js quiet and non-interactive during CI/CD builds
export NEXT_TELEMETRY_DISABLED=1
export CI=1

# Set by .github/workflows/deploy.yml, optional when run by hand:
#   DEPLOY_SHA     the exact commit to check out (default: whatever origin/main is now)
#   PREBUILT_NEXT  a .next/ built by GitHub Actions for that commit, as a tar.gz. Without it the
#                  build happens here, which is the slow path (8-10 minutes on this box).
DEPLOY_SHA="${DEPLOY_SHA:-}"
PREBUILT_NEXT="${PREBUILT_NEXT:-}"

# Every "==>" line carries the seconds since the start, and the last line adds up each phase, so a
# slow deploy says which step was slow instead of leaving everyone guessing. The trap makes sure
# the summary is printed even when the script stops halfway.
T0=$SECONDS
LAP="setup"
LAP_T0=$SECONDS
LAPS=()
say() { echo "==> [+$((SECONDS - T0))s] $*"; }
lap() { LAPS+=("$LAP=$((SECONDS - LAP_T0))s"); LAP="$1"; LAP_T0=$SECONDS; }
finish() { LAPS+=("$LAP=$((SECONDS - LAP_T0))s"); echo "TIMING ${LAPS[*]} total=$((SECONDS - T0))s"; }
trap finish EXIT
say "Updating & Verifying Chitti on VPS..."

APP_DIR=""
for candidate in "/root/Chitti" "$HOME/Chitti" "/var/www/Chitti" "/var/www/chitti" "/opt/Chitti" "/opt/chitti" "$(pwd)"; do
  if [ -d "$candidate/.git" ]; then
    APP_DIR="$candidate"
    break
  fi
done

if [ -z "$APP_DIR" ]; then
  say "Cloning RatuleBin/Chitti into /root/Chitti..."
  git clone https://github.com/RatuleBin/Chitti.git /root/Chitti
  APP_DIR="/root/Chitti"
fi

say "App directory: $APP_DIR"
cd "$APP_DIR"

# 1. Migrate .env if it lived in the old /chitti subdirectory before repo consolidation
if [ ! -f "$APP_DIR/.env" ] && [ -f "$APP_DIR/chitti/.env" ]; then
  say "Migrating .env from legacy chitti/.env to $APP_DIR/.env"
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
    say "Detected Nginx upstream port from $MATCH_FILE: ${NGINX_PORT:-3000}"
    # Recordings reach the app in parts of about 12 MB. Nginx refuses request bodies over 1 MB by
    # default, which turned every "Save recording" into a 413 before the app saw the upload. 20 MB
    # leaves room for a part; the app enforces its own 400 MB cap per recording. An existing limit
    # anywhere (someone may have raised it globally) is left alone.
    if [ -w "$MATCH_FILE" ] && ! grep -rq 'client_max_body_size' /etc/nginx/nginx.conf /etc/nginx/conf.d "$MATCH_FILE" 2>/dev/null; then
      PROXY_LINE=$(grep -n 'proxy_pass' "$MATCH_FILE" | head -n 1 | cut -d: -f1)
      SERVER_LINE=$(awk -v p="${PROXY_LINE:-0}" 'NR<=p && /^[[:space:]]*server[[:space:]]*\{/ {s=NR} END{print s+0}' "$MATCH_FILE")
      if [ "$SERVER_LINE" -gt 0 ]; then
        sed -i "${SERVER_LINE}a\\    client_max_body_size 20m;  # Chitti recordings upload in parts" "$MATCH_FILE"
        say "Allowed 20 MB request bodies in $MATCH_FILE (recording uploads)"
      else
        say "NOTE: could not find the server block in $MATCH_FILE — add 'client_max_body_size 20m;' there by hand so recordings can be saved."
      fi
    fi
  fi
fi

# Also check PORT= in .env if Nginx port wasn't explicitly found
ENV_PORT=""
if [ -f "$APP_DIR/.env" ]; then
  ENV_PORT=$(grep -E '^PORT=' "$APP_DIR/.env" | tail -n 1 | cut -d= -f2 | tr -d ' "\r' || true)
fi

APP_PORT="${NGINX_PORT:-${ENV_PORT:-3000}}"
say "Target Chitti HTTP port: $APP_PORT"

# 3. Ensure Node.js >= 20 is active (Next.js 16 requires Node 20.9+)
NODE_MAJOR=$(node -v 2>/dev/null | sed 's/^v//' | cut -d. -f1 || echo "0")
if [ "$NODE_MAJOR" -lt 20 ]; then
  say "Node $(node -v 2>/dev/null || echo 'none') is older than Node 20. Checking nvm / installing Node 22..."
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
say "Using Node $(node -v) & npm $(npm -v)"

# PM2 is not always on the PATH of a non-interactive SSH session. Look where npm puts it before
# falling back to a global install, which used to happen on every deploy and takes minutes here.
find_pm2() {
  command -v pm2 2>/dev/null && return 0
  for c in "$(npm prefix -g 2>/dev/null)/bin/pm2" "$HOME/.npm-global/bin/pm2" /usr/local/bin/pm2 /usr/bin/pm2; do
    if [ -x "$c" ]; then echo "$c"; return 0; fi
  done
  return 1
}
PM2_BIN="$(find_pm2 || true)"

# 4. Pull the commit being deployed. DEPLOY_SHA is the commit the uploaded bundle was built from,
#    so a newer push to main cannot leave the checkout and the running bundle disagreeing.
lap fetch
if [ -n "$DEPLOY_SHA" ] && [ "$(git rev-parse --verify -q "$DEPLOY_SHA^{commit}" 2>/dev/null || true)" = "$DEPLOY_SHA" ]; then
  say "Commit ${DEPLOY_SHA:0:7} is already checked out — no fetch needed."
else
  say "Fetching from GitHub..."
  # Bounded: a stalled connection fails with this message instead of hanging the deploy for minutes.
  if ! timeout 180 git fetch origin main; then
    say "ERROR: could not fetch from GitHub within 3 minutes — check the server's network and re-run the deploy."
    exit 1
  fi
fi
git reset --hard "${DEPLOY_SHA:-origin/main}"
say "Checked out commit $(git rev-parse --short HEAD)"
lap deps

# 5. Build & Start
if [ -f "docker-compose.yml" ] && command -v docker >/dev/null 2>&1 && docker compose ps --status running 2>/dev/null | grep -q chitti; then
  say "Rebuilding and restarting Docker Compose stack on port $APP_PORT..."
  PORT="$APP_PORT" docker compose up -d --build
else
  # npm ci deletes node_modules before reinstalling, but the running server is executing out of
  # node_modules/next — the wipe then dies with ENOTEMPTY, leaves a half-deleted install, and
  # "set -e" kills the deploy. So the app has to be down before dependencies are touched, and
  # before the build directory is swapped. It is NOT stopped any earlier than that: with the
  # bundle arriving from GitHub Actions the site used to sit offline for the whole compile.
  stop_app() {
    say "Stopping the running app..."
    if [ -n "$PM2_BIN" ]; then
      "$PM2_BIN" delete chitti >/dev/null 2>&1 || true
    fi
    if command -v fuser >/dev/null 2>&1; then
      fuser -k "${APP_PORT}/tcp" >/dev/null 2>&1 || true
    fi
    # Also clear out any build left over from a killed run.
    pkill -f "next build" >/dev/null 2>&1 || true
    pkill -f "next start" >/dev/null 2>&1 || true
    sleep 1
  }

  # A full npm ci takes about seven minutes on this box, which is most of a deploy. Reinstalling
  # dependencies that have not changed buys nothing, so remember the lockfile each install came from.
  say "Checking whether dependencies changed..."
  LOCK_HASH="$(sha1sum "$APP_DIR/package-lock.json" | awk '{print $1}')"
  LOCK_STAMP="$APP_DIR/node_modules/.chitti-lock"
  if [ -d "$APP_DIR/node_modules" ] && [ -f "$LOCK_STAMP" ] && [ "$(cat "$LOCK_STAMP" 2>/dev/null)" = "$LOCK_HASH" ]; then
    say "Dependencies unchanged since the last install — skipping npm ci."
  else
    stop_app
    say "Installing dependencies (npm ci)..."
    # --prefer-offline: the lockfile pins exact versions and integrity hashes, so a tarball already
    # in npm's cache is as good as a fresh download and skips most of the network time.
    if ! npm ci --prefer-offline --no-audit --no-fund; then
      say "npm ci failed (leftover files or a lockfile mismatch). Forcing a clean install..."
      # rm can still refuse when a stray process holds a handle; moving the tree aside always works,
      # and it is deleted in the background so the build is not held up.
      if ! rm -rf "$APP_DIR/node_modules" 2>/dev/null; then
        say "node_modules is still busy — moving it aside instead."
        mv "$APP_DIR/node_modules" "$APP_DIR/node_modules.stale.$$" 2>/dev/null || true
        rm -rf "$APP_DIR/node_modules.stale.$$" >/dev/null 2>&1 &
      fi
      npm ci --prefer-offline --no-audit --no-fund
    fi
    echo "$LOCK_HASH" > "$LOCK_STAMP"
  fi

  # Starting the app is needed twice: after a good build, and to put the previous build back
  # when this one fails — a failed deploy must not leave the site offline.
  start_app() {
    if [ -z "$PM2_BIN" ]; then
      say "Installing PM2 globally (first deploy on this server)..."
      npm install -g pm2 >/dev/null 2>&1
      PM2_BIN="$(find_pm2)" || { say "ERROR: PM2 did not install."; exit 1; }
    fi
    say "Starting Chitti under PM2 on 0.0.0.0:$APP_PORT..."
    "$PM2_BIN" delete chitti >/dev/null 2>&1 || true
    PORT="$APP_PORT" HOSTNAME="0.0.0.0" "$PM2_BIN" start ./node_modules/.bin/next \
      --name "chitti" \
      --cwd "$APP_DIR" \
      -- start -H 0.0.0.0 -p "$APP_PORT"
    "$PM2_BIN" save >/dev/null 2>&1 || true
  }

  restore_previous() {
    if [ -d "$APP_DIR/.next.prev" ]; then
      say "Restoring the previous build so the site stays up..."
      rm -rf "$APP_DIR/.next"
      mv "$APP_DIR/.next.prev" "$APP_DIR/.next"
      start_app || true
    fi
  }

  # The slow path (manual runs, or a bundle that failed its checks): compile here.
  build_here() {
    lap build-on-vps
    # Always build from scratch: a half-written .next directory makes "next start"
    # fail with "Could not find a production build" and leaves Nginx returning 502.
    # The old build is parked rather than deleted so a failed build can be rolled back.
    stop_app
    say "Removing any stale build output..."
    rm -rf "$APP_DIR/.next.prev"
    if [ -d "$APP_DIR/.next" ]; then mv "$APP_DIR/.next" "$APP_DIR/.next.prev"; fi
    # Stamp the commit into the bundle so the dashboard can show what is actually running here.
    export NEXT_PUBLIC_BUILD_SHA="$(git rev-parse --short HEAD)"
    export NEXT_PUBLIC_BUILD_TIME="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    say "Building commit $NEXT_PUBLIC_BUILD_SHA ($NEXT_PUBLIC_BUILD_TIME)"
    BUILD_LOG="/tmp/chitti-build.log"
    set +e
    npm run build 2>&1 | tee "$BUILD_LOG"
    BUILD_STATUS=${PIPESTATUS[0]}
    set -e

    if grep -q "Preparing upgrade" "$BUILD_LOG" 2>/dev/null; then
      say "WARNING: Next.js interrupted the build with a security-advisory upgrade prompt."
      echo "    Bump the 'next' version in package.json to a patched release, then re-run."
    fi
    if [ "$BUILD_STATUS" -ne 0 ]; then
      say "ERROR: 'npm run build' exited with status $BUILD_STATUS. Full log: $BUILD_LOG"
      restore_previous
      exit 1
    fi

    # Hard guard: never start the server on top of a missing/partial build.
    if [ ! -f "$APP_DIR/.next/BUILD_ID" ]; then
      say "ERROR: the production build did not finish (.next/BUILD_ID is missing)."
      echo "    Recent Next.js versions pause 'next build' with a 'Preparing upgrade...' notice"
      echo "    when the installed version has a published security advisory."
      echo "    Remedy: make sure package.json pins a patched Next.js, then re-run this script."
      restore_previous
      exit 1
    fi
    say "Build verified: .next/BUILD_ID present (Next.js $(node -p "require('next/package.json').version" 2>/dev/null || echo '?'))"
  }

  # The fast path: GitHub Actions compiled this exact commit on a runner in seconds and uploaded
  # .next/ as a tar.gz. "next start" is happy with a bundle from another machine as long as it
  # comes from the same Next.js version, which the shared lockfile guarantees. The archive is only
  # trusted once its BUILD_ID is seen inside it, and anything odd falls back to build_here, so a
  # bad upload cannot leave the site down. Returns non-zero (with the old build back in place)
  # when the bundle is missing or unusable.
  install_prebuilt() {
    if [ -z "$PREBUILT_NEXT" ] || [ ! -s "$PREBUILT_NEXT" ]; then
      say "No prebuilt bundle given — compiling on this server."
      return 1
    fi
    # The listing goes to a file first. Under "set -o pipefail", "tar | grep -q" fails at random:
    # grep stops reading as soon as it matches, tar is killed by SIGPIPE, the pipeline counts as
    # failed — and a perfectly good bundle was sent to the slow build-on-the-server path.
    tar -tzf "$PREBUILT_NEXT" > /tmp/chitti-bundle-list.txt 2>/dev/null || true
    if ! grep -qE '(^|/)\.next/BUILD_ID$' /tmp/chitti-bundle-list.txt; then
      say "$PREBUILT_NEXT is not a build archive (no .next/BUILD_ID inside) — compiling on this server."
      return 1
    fi
    stop_app
    rm -rf "$APP_DIR/.next.prev"
    if [ -d "$APP_DIR/.next" ]; then mv "$APP_DIR/.next" "$APP_DIR/.next.prev"; fi
    if ! tar -xzf "$PREBUILT_NEXT" -C "$APP_DIR" \
      || [ ! -f "$APP_DIR/.next/BUILD_ID" ] \
      || [ ! -f "$APP_DIR/.next/required-server-files.json" ]; then
      say "Could not unpack the prebuilt bundle — compiling on this server."
      # Leave the tree as build_here expects to find it: the previous good build in place.
      rm -rf "$APP_DIR/.next"
      if [ -d "$APP_DIR/.next.prev" ]; then mv "$APP_DIR/.next.prev" "$APP_DIR/.next"; fi
      return 1
    fi
    say "Installed the bundle built by GitHub Actions (BUILD_ID $(cat "$APP_DIR/.next/BUILD_ID"), Next.js $(node -p "require('next/package.json').version" 2>/dev/null || echo '?'))."
    rm -f "$PREBUILT_NEXT"
  }

  # The previous build stays parked until the healthcheck below passes, so a bundle that installs
  # cleanly but will not start is rolled back instead of leaving Nginx returning 502.
  lap install
  if install_prebuilt; then
    :
  else
    build_here
  fi

  lap start
  start_app
fi
lap health

# 6. Verify live healthcheck so 502 Bad Gateway is impossible
say "Waiting for Chitti to listen on http://127.0.0.1:$APP_PORT/api/health ..."
HEALTH_OK=0
for i in $(seq 1 60); do
  if curl -fsS --max-time 3 "http://127.0.0.1:${APP_PORT}/api/health" >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  sleep 1
done

if [ "$HEALTH_OK" -eq 1 ]; then
  lap cleanup
  say "SUCCESS! Chitti is live and healthy on port $APP_PORT:"
  curl -fsS --max-time 10 "http://127.0.0.1:${APP_PORT}/api/health"
  echo ""
  # Only now is the build that was running before this deploy no longer needed.
  rm -rf "$APP_DIR/.next.prev"
  if command -v nginx >/dev/null 2>&1; then
    nginx -t && systemctl reload nginx || true
  fi
  say "Open https://chitti.ranstechdigital.com/ now!"
else
  say "ERROR: Chitti did not respond on port $APP_PORT within 60s. Printing PM2 logs:"
  [ -n "$PM2_BIN" ] && "$PM2_BIN" logs chitti --lines 60 --nostream || true
  # Put back the build that was serving traffic a minute ago instead of leaving the site down.
  # (start_app only exists on the npm/PM2 path; Docker has its own restart policy.)
  if [ -d "$APP_DIR/.next.prev" ] && declare -F start_app >/dev/null 2>&1; then
    say "Rolling back to the previous build so the site stays up..."
    stop_app
    rm -rf "$APP_DIR/.next"
    mv "$APP_DIR/.next.prev" "$APP_DIR/.next"
    start_app || true
  fi
  exit 1
fi

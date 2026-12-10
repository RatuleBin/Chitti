#!/usr/bin/env bash
# READ-ONLY. Answers "why is Chitti not starting, or starting with an empty workspace, on this
# server?" It changes nothing here: no restart, no checkout, no env edit. Apart from reading, the
# only thing it does is sign in to the local dashboard to count what the owner is being shown.
#
# .github/workflows/deploy.yml sends it with its "Read the server's log" action:
#   bash scripts/vps-ssh.sh put scripts/mask-log.sed /tmp/chitti-mask.sed
#   bash scripts/vps-ssh.sh put scripts/db-schema-check.mjs /tmp/chitti-db-schema-check.mjs
#   bash scripts/vps-ssh.sh run 'bash -s' < scripts/vps-diagnose.sh
#
# It never prints a credential. DATABASE_URL is reported as where it points (this server, a Docker
# container, another machine) and never as its value, and every log line goes through mask-log.sed.
set -uo pipefail

MASK_FILE="${MASK_FILE:-/tmp/chitti-mask.sed}"

APP_DIR=""
for candidate in "/root/Chitti" "$HOME/Chitti" "/var/www/Chitti" "/var/www/chitti" "/opt/Chitti" "/opt/chitti" "$(pwd)"; do
  if [ -d "$candidate/.git" ]; then APP_DIR="$candidate"; break; fi
done

say() { printf '%s\n' "$*"; }
mask() {
  if [ -f "$MASK_FILE" ]; then sed -E -f "$MASK_FILE" 2>/dev/null || cat; else cat; fi | cut -c1-240
}

say "== server =="
say "time on server: $(date -u '+%Y-%m-%d %H:%M UTC')   up: $(uptime -p 2>/dev/null)   load: $(cut -d' ' -f1-3 /proc/loadavg 2>/dev/null)"
say "memory: $(awk '/^MemTotal/{t=$2}/^MemAvailable/{a=$2}END{printf "%d MB total, %d MB available",t/1024,a/1024}' /proc/meminfo 2>/dev/null)"
say "disk: $(df -hP "${APP_DIR:-/}" 2>/dev/null | awk 'NR==2{print $5" of "$2" used, "$4" free ("$6")"}')   inodes: $(df -iP "${APP_DIR:-/}" 2>/dev/null | awk 'NR==2{print $5" used"}')"

say "== app =="
if [ -z "$APP_DIR" ]; then
  say "app directory: NOT FOUND in the usual places"
else
  say "app directory: $APP_DIR"
  say "checked out: $(TZ=UTC git -C "$APP_DIR" log -1 --format='%h, committed %cd, %s' --date=format-local:'%Y-%m-%d %H:%M UTC' 2>/dev/null | cut -c1-120)"
  say "node $(node -v 2>/dev/null || echo '?'), npm $(npm -v 2>/dev/null || echo '?'), next $(node -p "require('$APP_DIR/node_modules/next/package.json').version" 2>/dev/null || echo '?')"
  if [ -f "$APP_DIR/.next/BUILD_ID" ]; then
    say "build in place: installed $(date -u -r "$APP_DIR/.next/BUILD_ID" '+%Y-%m-%d %H:%M UTC' 2>/dev/null) (BUILD_ID $(cut -c1-12 "$APP_DIR/.next/BUILD_ID"))"
  else
    say "build in place: NONE (.next/BUILD_ID is missing), so 'next start' cannot run"
  fi
  if [ -d "$APP_DIR/.next.prev" ]; then say "a previous build is still parked in .next.prev"; fi
fi

# Next.js reads .env.production.local, then .env.local, then .env.production, then .env; the first
# file that has a setting wins, so that is the order looked at here.
DB_WHERE=""; DB_PORT=""; DB_LOCAL=0
say "== configuration (values are never printed) =="
if [ -n "$APP_DIR" ]; then
  seen=0
  for f in "$APP_DIR/.env.production.local" "$APP_DIR/.env.local" "$APP_DIR/.env.production" "$APP_DIR/.env"; do
    [ -f "$f" ] || continue
    say "env file present: $(basename "$f"), $(grep -cE '^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*=' "$f" 2>/dev/null) settings"
    line="$(grep -E '^[[:space:]]*(export[[:space:]]+)?DATABASE_URL=' "$f" 2>/dev/null | tail -n 1)"
    [ -n "$line" ] || continue
    val="$(printf '%s' "${line#*=}" | tr -d ' \t\r"'"'"'')"
    scheme="${val%%://*}"
    rest="${val#*//}"
    hostpart="${rest%%/*}"
    dbpart=""
    if [ "$rest" != "$hostpart" ]; then dbpart="${rest#*/}"; fi
    pass="without a password"
    if [ "${hostpart#*@}" != "$hostpart" ]; then
      userinfo="${hostpart%@*}"
      hostpart="${hostpart##*@}"
      case "$userinfo" in *:*) pass="with a user name and password" ;; *) pass="with a user name, no password" ;; esac
    fi
    host="${hostpart%%:*}"
    DB_PORT="${hostpart#*:}"
    if [ "$DB_PORT" = "$hostpart" ]; then DB_PORT="5432"; fi
    dbpart="${dbpart%%\?*}"
    case "$host" in
      127.0.0.1|localhost) DB_WHERE="on this server ($host)"; DB_LOCAL=1 ;;
      postgres|db) DB_WHERE="the Docker container named '$host' (a name that only resolves inside Docker's own network)" ;;
      host.docker.internal) DB_WHERE="this server, as seen from inside a Docker container" ;;
      "") DB_WHERE="an empty value" ;;
      *) DB_WHERE="another machine (its name is not shown)" ;;
    esac
    say "DATABASE_URL: in $(basename "$f"): $scheme, $DB_WHERE, port $DB_PORT, database '$dbpart', $pass"
    seen=1
    break
  done
  if [ "$seen" = 0 ]; then say "DATABASE_URL: not set in any env file, so Chitti keeps its data in its own local folder and PostgreSQL is not involved"; fi
fi

say "== Chitti under PM2 =="
find_pm2() {
  command -v pm2 2>/dev/null && return 0
  for c in "$(npm prefix -g 2>/dev/null)/bin/pm2" "$HOME/.npm-global/bin/pm2" /usr/local/bin/pm2 /usr/bin/pm2; do
    if [ -x "$c" ]; then echo "$c"; return 0; fi
  done
  return 1
}
PM2_BIN="$(find_pm2 2>/dev/null || true)"
OUT_LOG="$HOME/.pm2/logs/chitti-out.log"
ERR_LOG="$HOME/.pm2/logs/chitti-error.log"
if [ -z "$PM2_BIN" ]; then
  say "PM2: not installed here"
elif ! pgrep -f 'PM2 .*God Daemon' >/dev/null 2>&1; then
  # Asking PM2 anything starts its daemon, so it is only asked when it is already running.
  say "PM2: its daemon is not running, so nothing here restarts Chitti or keeps it up"
else
  # pm2 jlist also carries the process's environment, so only these few fields are printed.
  info="$("$PM2_BIN" jlist 2>/dev/null </dev/null | python3 -c '
import json, sys, time
try:
    procs = [p for p in json.load(sys.stdin) if p.get("name") == "chitti"]
except Exception:
    procs = []
if not procs:
    sys.exit(3)
e = procs[0].get("pm2_env", {})
minutes = max(0, int((time.time() * 1000 - e.get("pm_uptime", time.time() * 1000)) / 60000))
print("status %s, restarts %s, up for %d min, folder %s" % (e.get("status"), e.get("restart_time"), minutes, e.get("pm_cwd", "?")))
print(e.get("pm_out_log_path") or "")
print(e.get("pm_err_log_path") or "")
' 2>/dev/null)"
  if [ -z "$info" ]; then
    say "PM2: there is no process named chitti, so PM2 is not serving the site"
  else
    say "pm2 $(printf '%s\n' "$info" | sed -n 1p)"
    p="$(printf '%s\n' "$info" | sed -n 2p)"
    if [ -f "$p" ]; then OUT_LOG="$p"; fi
    p="$(printf '%s\n' "$info" | sed -n 3p)"
    if [ -f "$p" ]; then ERR_LOG="$p"; fi
  fi
fi

say "== what the site answers right now =="
APP_PORT="$(grep -E '^PORT=' "$APP_DIR/.env" 2>/dev/null | tail -n 1 | cut -d= -f2 | tr -d ' \t\r"')"
APP_PORT="${APP_PORT:-3000}"
for port in $(printf '%s\n' 3000 "$APP_PORT" | sort -un); do
  if ss -ltn 2>/dev/null | grep -qE "[:.]$port[[:space:]]"; then say "port $port: something is listening"; else say "port $port: nothing is listening, so Nginx would answer 502"; fi
done
B="http://127.0.0.1:$APP_PORT"
say "health: $(curl -s -m 8 "$B/api/health" 2>/dev/null </dev/null | cut -c1-100)"
if command -v python3 >/dev/null 2>&1 && command -v curl >/dev/null 2>&1; then
  # Only counts are printed, never any row. The dashboard password is the one scripts/update-vps.sh
  # writes into .env on every deploy.
  python3 -c '
import http.cookiejar, json, sys, urllib.request
b = sys.argv[1]
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def get(path):
    try:
        return json.loads(op.open(b + path, timeout=8).read().decode("utf-8"))
    except Exception as e:
        return {"__error": type(e).__name__}
def count(d, key):
    v = d.get(key)
    return len(v) if isinstance(v, list) else "?"
login = urllib.request.Request(b + "/api/auth/login", data=json.dumps({"password": "64325319"}).encode(), headers={"content-type": "application/json"})
try:
    op.open(login, timeout=8).read()
except Exception as e:
    print("dashboard: could not sign in to count the workspace (" + type(e).__name__ + ")")
    sys.exit(0)
t, m, c, h = get("/api/tasks"), get("/api/members"), get("/api/clients"), get("/api/health")
tasks = t.get("tasks") if isinstance(t.get("tasks"), list) else []
line = "dashboard right now: tasks %s (%s not done), teammates %s, clients %s, running build %s" % (
    count(t, "tasks"), sum(1 for x in tasks if x.get("status") != "done"),
    count(m, "members"), count(c, "clients"), str(h.get("commit") or "unknown")[:7])
for name, d in (("tasks", t), ("members", m), ("clients", c)):
    if "__error" in d:
        line += " [%s: %s]" % (name, d["__error"])
print(line)
' "$B" 2>&1 | mask
fi

say "== database =="
if [ -z "$DB_WHERE" ]; then
  say "not applicable (DATABASE_URL is not set)"
elif [ "$DB_LOCAL" = 1 ]; then
  if ss -ltn 2>/dev/null | grep -qE "[:.]$DB_PORT[[:space:]]"; then say "port $DB_PORT on this server: something is listening"; else say "port $DB_PORT on this server: NOTHING is listening, so no database is running there"; fi
  if command -v pg_isready >/dev/null 2>&1; then say "pg_isready: $(pg_isready -h 127.0.0.1 -p "$DB_PORT" 2>&1 </dev/null | cut -c1-80)"; fi
fi
if command -v docker >/dev/null 2>&1; then
  d="$(docker ps -a --format '{{.Names}} | {{.Status}} | {{.Image}}' 2>&1 </dev/null | head -n 12)"
  if [ -n "$d" ]; then say "docker containers:"; printf '%s\n' "$d" | sed 's/^/  /'; else say "docker: installed, but it lists no containers"; fi
fi
s="$(systemctl is-active postgresql 2>/dev/null)" || true
say "postgresql as a system service: ${s:-not installed}"

# Read with the app's own driver and the app's own env files (never printed). Row counts show
# whether the owner's data is still in the database when the dashboard shows an empty workspace.
if [ -n "$APP_DIR" ] && [ -d "$APP_DIR/node_modules/pg" ] && command -v node >/dev/null 2>&1; then
  node - "$APP_DIR" 2>&1 <<'JS' | mask
const path = require("path");
const app = process.argv[2];
// Same order Next.js reads them in: a setting that is already loaded is not replaced.
for (const f of [".env.production.local", ".env.local", ".env.production", ".env"]) {
  try { process.loadEnvFile(path.join(app, f)); } catch {}
}
const url = (process.env.DATABASE_URL || "").trim();
(async () => {
  if (!url || url.startsWith("pglite:")) { console.log("database tables: not read, because DATABASE_URL does not point to PostgreSQL"); return; }
  let c;
  try {
    const { Client } = require(path.join(app, "node_modules/pg"));
    c = new Client({ connectionString: url, connectionTimeoutMillis: 8000, statement_timeout: 20000 });
    await c.connect();
  } catch (e) {
    console.log("database tables: could not connect from here (" + (e.code || e.name) + ")");
    return;
  }
  try {
    const cols = await c.query("select column_name, data_type, is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'memories' order by ordinal_position");
    if (cols.rowCount === 0) console.log("memories table: there is none in this database");
    else console.log("memories table as it is in the database: " + cols.rows.map((r) => r.column_name + " " + r.data_type + (r.is_nullable === "YES" ? "" : " (required)")).join(", "));
    // One table per line: GitHub shortens long lines in an annotation without saying so.
    const tables = await c.query("select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name");
    console.log("rows per table in this database:");
    for (const r of tables.rows) {
      const n = await c.query('select count(*)::int as n from "' + r.table_name.replace(/"/g, '""') + '"').catch(() => null);
      console.log("  " + r.table_name + ": " + (n ? n.rows[0].n : "not counted"));
    }
  } catch (e) {
    console.log("database tables: the check failed (" + (e.code || e.name) + ")");
  } finally {
    await c.end().catch(() => {});
  }
})();
JS
fi

# The app's own tables (src/db/schema.ts) against the tables in this database. A workspace that
# started with an earlier Chitti keeps the table shapes of that time, and a column added later is
# then missing there: the app starts, and fails on it when it first reads or writes it. The check
# was sent next to this script; it only reads, and prints names, types and counts, never a value.
SCHEMA_CHECK="${SCHEMA_CHECK:-/tmp/chitti-db-schema-check.mjs}"
if [ -z "$DB_WHERE" ]; then
  say "the app's tables: not compared, because DATABASE_URL is not set"
elif [ -n "$APP_DIR" ] && [ -f "$SCHEMA_CHECK" ] && [ -d "$APP_DIR/node_modules/pg" ] && command -v node >/dev/null 2>&1; then
  node "$SCHEMA_CHECK" "$APP_DIR" 2>&1 | mask
else
  say "the app's tables: not compared here (the check file, the app's database driver or Node is missing)"
fi

say "== Chitti's own startup lines (oldest first) =="
for f in "$OUT_LOG" "$ERR_LOG"; do
  if [ -f "$f" ]; then say "log file: $f ($(du -h "$f" 2>/dev/null | cut -f1))"; fi
done
n="$(grep -hE '\[chitti\]' "$OUT_LOG" "$ERR_LOG" 2>/dev/null | wc -l)"
if [ "$n" -eq 0 ]; then
  say "no line from Chitti itself (marked [chitti]) in these logs"
else
  say "-- the last $(( n < 24 ? n : 24 )) of $n such lines --"
  grep -hE '\[chitti\]' "$OUT_LOG" "$ERR_LOG" 2>/dev/null | tail -n 24 | mask
fi
say "-- other error lines in the last 400 lines of the error log --"
errs="$(tail -n 400 "$ERR_LOG" 2>/dev/null | grep -iE 'error|ECONN|ENOTFOUND|EAI_AGAIN|authenticat|does not exist|could not|duplicate|refused|unhandled|fatal' | grep -v '\[chitti\]' | tail -n 20)"
if [ -n "$errs" ]; then printf '%s\n' "$errs" | mask; else say "(none)"; fi

say "== Chitti's local data folder (used only while PostgreSQL is not being used) =="
found=0
if [ -n "$APP_DIR" ] && [ -d "$APP_DIR/.cache" ]; then
  for d in "$APP_DIR"/.cache/chitti-pgdata*; do
    [ -e "$d" ] || continue
    found=1
    newest="$(find "$d" -type f -printf '%TY-%Tm-%Td %TH:%TM\n' 2>/dev/null | sort | tail -n 1)"
    say "  $(basename "$d"): $(du -sh "$d" 2>/dev/null | cut -f1), newest file written $newest (server time)"
  done
fi
if [ "$found" = 0 ]; then say "  none"; fi
say "== end of diagnosis =="

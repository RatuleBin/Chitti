#!/usr/bin/env bash
# SSH from the GitHub Actions runner to the VPS. Replaces appleboy/ssh-action for the normal path;
# the workflow falls back to that action if this fails, so deploys never depend on one transport.
#
# Credentials come from the environment, exactly like the secrets the workflow passed before:
#   VPS_HOST, VPS_USER          required
#   VPS_PORT                    optional (default 22)
#   VPS_SSH_KEY                 private key as "cat ~/.ssh/id_ed25519" prints it
#   VPS_PASSWORD                password; used when the key is missing or rejected
#
# Usage:
#   bash vps-ssh.sh setup                       record the server's host key, prepare the key file
#   bash vps-ssh.sh put <local> <remote>        copy a file, checking the byte count that arrives
#   bash vps-ssh.sh run '<remote command>'      run a command; stdin is forwarded to it
#
# Authentication works like the action this replaces: with both a key and a password the key is
# offered first and the password answers if the server asks; with only one, only that is used.
set -euo pipefail

HOST="${VPS_HOST:?VPS_HOST is not set}"
LOGIN="${VPS_USER:?VPS_USER is not set}"
PORT="${VPS_PORT:-22}"
SSH_DIR="$HOME/.ssh"
KEY_FILE="$SSH_DIR/chitti_key"
# PubkeyAcceptedAlgorithms=+ssh-rsa: OpenSSH 8.8+ refuses RSA keys signed with SHA-1 by default,
# which the action this replaces still allowed. It is only used when the server offers nothing newer.
OPTS=(-o ConnectTimeout=20 -o ServerAliveInterval=15 -o StrictHostKeyChecking=yes -o PubkeyAcceptedAlgorithms=+ssh-rsa -p "$PORT")

usage() {
  echo "usage: $0 setup | put <local> <remote> | run '<command>'" >&2
  exit 2
}

# Writes a key file from $1 and checks that ssh can read it as a private key.
write_key() {
  printf '%s\n' "$1" | tr -d '\r' > "$KEY_FILE"
  chmod 600 "$KEY_FILE"
  ssh-keygen -y -P '' -f "$KEY_FILE" >/dev/null 2>&1
}

setup() {
  mkdir -p "$SSH_DIR" && chmod 700 "$SSH_DIR"
  # Trust the server's host key the first time it is seen (ssh-keyscan records what the server
  # presents right now); from then on the connection insists on exactly that key.
  # (A server that cannot be reached makes keyscan exit non-zero; the check below reports it.)
  ssh-keyscan -T 20 -p "$PORT" "$HOST" 2>/dev/null >> "$SSH_DIR/known_hosts" || true
  if [ "$PORT" = "22" ]; then lookup="$HOST"; else lookup="[$HOST]:$PORT"; fi
  if ! ssh-keygen -F "$lookup" -f "$SSH_DIR/known_hosts" >/dev/null 2>&1; then
    echo "::error::Could not reach $HOST on port $PORT over SSH — is the server up, and is VPS_PORT right?"
    exit 1
  fi
  rm -f "$KEY_FILE"
  if [ -n "${VPS_SSH_KEY:-}" ]; then
    if ! write_key "$VPS_SSH_KEY"; then
      # A key pasted as one line with literal "\n" sequences: turn them into real line breaks.
      if ! write_key "$(printf '%s' "$VPS_SSH_KEY" | sed 's/\\n/\n/g')"; then
        echo "::warning title=VPS_SSH_KEY is not a readable private key::The key was ignored. Paste it exactly as 'cat ~/.ssh/id_ed25519' (or id_rsa) prints it, with its BEGIN/END lines."
        rm -f "$KEY_FILE"
      fi
    fi
  fi
  if [ -s "$KEY_FILE" ]; then have="key"; else have="no key"; fi
  if [ -n "${VPS_PASSWORD:-}" ]; then have="$have + password"; fi
  echo "Credentials: $have. Server: $LOGIN@$HOST:$PORT"
  if [ ! -s "$KEY_FILE" ] && [ -z "${VPS_PASSWORD:-}" ]; then
    echo "::error::Neither VPS_SSH_KEY nor VPS_PASSWORD is usable — see the warning above."
    exit 1
  fi
}

# ssh with the credentials the secrets allow; "$@" is the remote command.
ssh_to() {
  local have_key=0 have_pass=0
  [ -s "$KEY_FILE" ] && have_key=1
  [ -n "${VPS_PASSWORD:-}" ] && have_pass=1
  local rc=0
  if [ "$have_key" = 1 ] && [ "$have_pass" = 1 ]; then
    # Key first; sshpass only answers if the server goes on to ask for the password.
    SSHPASS="$VPS_PASSWORD" sshpass -e ssh "${OPTS[@]}" -o PreferredAuthentications=publickey,password -i "$KEY_FILE" "$LOGIN@$HOST" "$@" || rc=$?
  elif [ "$have_key" = 1 ]; then
    ssh "${OPTS[@]}" -o BatchMode=yes -o PreferredAuthentications=publickey -i "$KEY_FILE" "$LOGIN@$HOST" "$@" || rc=$?
  elif [ "$have_pass" = 1 ]; then
    command -v sshpass >/dev/null 2>&1 || sudo apt-get install -y sshpass
    SSHPASS="$VPS_PASSWORD" sshpass -e ssh "${OPTS[@]}" -o PreferredAuthentications=password -o PubkeyAuthentication=no "$LOGIN@$HOST" "$@" || rc=$?
  else
    echo "::error::No SSH credentials: set VPS_SSH_KEY (a private key) or VPS_PASSWORD."
    return 255
  fi
  if [ "$rc" -eq 255 ]; then
    # stderr: "put" captures stdout, and this has to reach the log either way.
    echo "::error title=SSH login to the VPS failed::The server refused the credentials for $LOGIN@$HOST:$PORT (it offers key and/or password login). Check that VPS_SSH_KEY is the private key that is authorised for this user on the server — or remove that secret and keep VPS_PASSWORD — and that VPS_PASSWORD is that user's password." >&2
  fi
  return "$rc"
}

[ $# -ge 1 ] || usage
case "$1" in
  setup)
    setup
    ;;
  put)
    [ $# -eq 3 ] || usage
    local_bytes="$(stat -c %s "$2")"
    remote_bytes="$(ssh_to "cat > '$3' && wc -c < '$3'" < "$2" | tr -d '[:space:]')"
    echo "Sent $remote_bytes of $local_bytes bytes to $HOST:$3"
    [ "$remote_bytes" = "$local_bytes" ] || { echo "::error::Only $remote_bytes of $local_bytes bytes reached the server — retry the deploy."; exit 1; }
    ;;
  run)
    [ $# -eq 2 ] || usage
    ssh_to "$2"
    ;;
  *)
    usage
    ;;
esac

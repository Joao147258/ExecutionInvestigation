#!/usr/bin/env bash
# Provisiona sshd endurecido em loopback (127.0.0.1) dentro de uma sandbox SBX e abre VS Code Remote-SSH.
set -euo pipefail

if [ "$#" -lt 1 ]; then
  echo "Uso: $0 <sandbox-name> [--port 2222] [--workdir /workspace/repos/primary-core] [--no-open]" >&2
  exit 2
fi

SANDBOX_NAME="$1"
shift

PORT="2222"
WORKDIR="/workspace/repos/primary-core"
OPEN_VSCODE="1"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --port)
      PORT="${2:-}"
      shift 2
      ;;
    --workdir)
      WORKDIR="${2:-}"
      shift 2
      ;;
    --no-open)
      OPEN_VSCODE="0"
      shift
      ;;
    *)
      echo "Argumento inválido: $1" >&2
      exit 2
      ;;
  esac
done

if ! [[ "$PORT" =~ ^[0-9]+$ ]] || [ "$PORT" -lt 1024 ] || [ "$PORT" -gt 65535 ]; then
  echo "Porta inválida (esperado 1024..65535): $PORT" >&2
  exit 2
fi

SBX_BIN="$(command -v sbx || true)"
if [ -z "$SBX_BIN" ] && [ -x "$HOME/.local/bin/sbx" ]; then
  SBX_BIN="$HOME/.local/bin/sbx"
fi
if [ -z "$SBX_BIN" ]; then
  echo "Binário 'sbx' não encontrado." >&2
  exit 1
fi

if ! "$SBX_BIN" --no-input daemon status >/dev/null 2>&1; then
  "$SBX_BIN" --no-input daemon start --detach >/dev/null
fi

if ! "$SBX_BIN" --no-input inspect "$SANDBOX_NAME" >/dev/null 2>&1; then
  echo "Sandbox '$SANDBOX_NAME' não encontrada." >&2
  exit 1
fi

# Garante sandbox ativa em modo detached para manter o port-forwarding ativo
"$SBX_BIN" --no-input run --detach --name "$SANDBOX_NAME" >/dev/null 2>&1 || "$SBX_BIN" --no-input exec --no-progress "$SANDBOX_NAME" true

mkdir -p "$HOME/.ssh"
chmod 700 "$HOME/.ssh"
HOST_KEY="$HOME/.ssh/sbx_vscode_ed25519"
if [ ! -f "$HOST_KEY" ]; then
  ssh-keygen -t ed25519 -N "" -C "sbx-vscode-remote" -f "$HOST_KEY" >/dev/null
fi
chmod 600 "$HOST_KEY"
chmod 644 "${HOST_KEY}.pub"

PUB_KEY_CONTENT="$(cat "${HOST_KEY}.pub")"

# shellcheck disable=SC2016
"$SBX_BIN" --no-input exec --no-progress "$SANDBOX_NAME" sh -c '
  set -eu
  PORT="$1"
  PUB_KEY="$2"
  SBX_USER="$(id -un)"

  if ! command -v sshd >/dev/null 2>&1 && [ ! -x /usr/sbin/sshd ]; then
    sudo -n apt-get update -qq
    sudo -n DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends openssh-server >/dev/null
  fi

  mkdir -p "$HOME/.ssh" "$HOME/.ssh/sshd"
  chmod 700 "$HOME/.ssh" "$HOME/.ssh/sshd"
  touch "$HOME/.ssh/authorized_keys"
  chmod 600 "$HOME/.ssh/authorized_keys"
  grep -qxF "$PUB_KEY" "$HOME/.ssh/authorized_keys" || printf "%s\n" "$PUB_KEY" >> "$HOME/.ssh/authorized_keys"

  if [ ! -f "$HOME/.ssh/sshd/ssh_host_ed25519_key" ]; then
    ssh-keygen -t ed25519 -N "" -f "$HOME/.ssh/sshd/ssh_host_ed25519_key" >/dev/null
  fi
  chmod 600 "$HOME/.ssh/sshd/ssh_host_ed25519_key"

  cat > "$HOME/.ssh/sshd/sshd_config" <<EOF
Port ${PORT}
ListenAddress 0.0.0.0
HostKey ${HOME}/.ssh/sshd/ssh_host_ed25519_key
PidFile ${HOME}/.ssh/sshd/sshd.pid
AuthorizedKeysFile ${HOME}/.ssh/authorized_keys
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
PermitRootLogin no
AllowUsers ${SBX_USER}
UsePAM no
Subsystem sftp internal-sftp
EOF
  chmod 600 "$HOME/.ssh/sshd/sshd_config"

  if [ -f "$HOME/.ssh/sshd/sshd.pid" ] && kill -0 "$(cat "$HOME/.ssh/sshd/sshd.pid")" 2>/dev/null; then
    true
  else
    /usr/sbin/sshd -f "$HOME/.ssh/sshd/sshd_config"
  fi
' _ "$PORT" "$PUB_KEY_CONTENT"

"$SBX_BIN" --no-input port publish "$SANDBOX_NAME" "127.0.0.1:${PORT}:${PORT}/tcp4" >/dev/null

SSH_HOST_ALIAS="sbx-${SANDBOX_NAME}"
SSH_CFG="$HOME/.ssh/config"
KNOWN_HOSTS_SBX="$HOME/.ssh/known_hosts_sbx"
touch "$SSH_CFG" "$KNOWN_HOSTS_SBX"
chmod 600 "$SSH_CFG" "$KNOWN_HOSTS_SBX"

SBX_USER_NAME="$("$SBX_BIN" --no-input exec --no-progress "$SANDBOX_NAME" id -un | tr -d '\r\n')"
TMP_CFG="$(mktemp)"
awk -v host="$SSH_HOST_ALIAS" '
  BEGIN { skip=0 }
  $1 == "Host" && $2 == host { skip=1; next }
  $1 == "Host" && skip==1 { skip=0 }
  skip==0 { print }
' "$SSH_CFG" > "$TMP_CFG"
cat >> "$TMP_CFG" <<EOF
Host ${SSH_HOST_ALIAS}
  HostName 127.0.0.1
  Port ${PORT}
  User ${SBX_USER_NAME}
  IdentityFile ${HOST_KEY}
  IdentitiesOnly yes
  StrictHostKeyChecking accept-new
  UserKnownHostsFile ${KNOWN_HOSTS_SBX}
EOF
mv "$TMP_CFG" "$SSH_CFG"
chmod 600 "$SSH_CFG"

ssh -o BatchMode=yes -o ConnectTimeout=5 "$SSH_HOST_ALIAS" true
echo "Remote-SSH pronto: ssh ${SSH_HOST_ALIAS} (127.0.0.1:${PORT})"

if [ "$OPEN_VSCODE" = "1" ] && command -v code >/dev/null 2>&1; then
  code --folder-uri "vscode-remote://ssh-remote+${SSH_HOST_ALIAS}${WORKDIR}"
fi

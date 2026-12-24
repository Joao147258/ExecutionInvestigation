#!/bin/sh
# Wrapper POSIX sh executado no host pelo Docker Desktop Extension SDK.
#
# Pré-requisitos:
#   - Node.js >= 24 acessível no PATH ou via NVM ($HOME/.nvm/versions/node/*/bin/node)
#   - Repositório ExecutionInvestigation configurado via:
#       1) variável de ambiente DEV_BASE_REPO_ROOT
#       2) arquivo XDG ${XDG_CONFIG_HOME:-$HOME/.config}/execution-investigation/repo-root
#       3) resolução via executável dev-base no PATH
#
# Efeitos:
#   - Apenas resolve ambiente e delega argumentos para integrations/docker-desktop-extension/host-bridge.mjs.
#
# Códigos de saída:
#   0 = operação concluída com sucesso pela ponte
#   1 = erro de pré-requisito (NODE_NOT_FOUND, REPO_ROOT_NOT_CONFIGURED, HOST_BRIDGE_NOT_FOUND) ou falha operacional

set -eu

if [ -z "${HOME:-}" ]; then
  HOME="$(getent passwd "$(id -u)" 2>/dev/null | cut -d: -f6 || true)"
  export HOME
fi

if [ -n "${HOME:-}" ] && [ -d "$HOME/.local/bin" ]; then
  PATH="$HOME/.local/bin:$PATH"
  export PATH
fi

NODE_BIN="$(command -v node 2>/dev/null || true)"
if [ -z "$NODE_BIN" ] && [ -n "${HOME:-}" ] && [ -d "$HOME/.nvm/versions/node" ]; then
  for cand in "$HOME"/.nvm/versions/node/*/bin/node; do
    if [ -x "$cand" ]; then
      NODE_BIN="$cand"
    fi
  done
fi

if [ -z "$NODE_BIN" ]; then
  printf '{"schemaVersion":"2.0","contractVersion":"2.0","ok":false,"error":"NODE_NOT_FOUND"}\n'
  exit 1
fi

REPO_ROOT="${DEV_BASE_REPO_ROOT:-}"

if [ -z "$REPO_ROOT" ] && [ -n "${HOME:-}" ]; then
  XDG_CFG="${XDG_CONFIG_HOME:-$HOME/.config}/execution-investigation/repo-root"
  if [ -f "$XDG_CFG" ]; then
    REPO_ROOT="$(head -n 1 "$XDG_CFG" | tr -d '\r\n')"
  fi
fi

if [ -z "$REPO_ROOT" ]; then
  DEV_BASE_CMD="$(command -v dev-base 2>/dev/null || true)"
  if [ -n "$DEV_BASE_CMD" ]; then
    DEV_BASE_REAL="$(readlink -f "$DEV_BASE_CMD" 2>/dev/null || printf '%s' "$DEV_BASE_CMD")"
    REPO_ROOT="$(dirname "$(dirname "$DEV_BASE_REAL")")"
  fi
fi

if [ -z "$REPO_ROOT" ]; then
  printf '{"schemaVersion":"2.0","contractVersion":"2.0","ok":false,"error":"REPO_ROOT_NOT_CONFIGURED","hint":"Defina DEV_BASE_REPO_ROOT ou grave o caminho do repositório em ~/.config/execution-investigation/repo-root"}\n'
  exit 1
fi

BRIDGE_JS="$REPO_ROOT/integrations/docker-desktop-extension/host-bridge.mjs"

if [ ! -f "$BRIDGE_JS" ]; then
  printf '{"schemaVersion":"2.0","contractVersion":"2.0","ok":false,"error":"HOST_BRIDGE_NOT_FOUND"}\n'
  exit 1
fi

if [ "$#" -gt 0 ]; then
  exec "$NODE_BIN" "$BRIDGE_JS" "$@"
else
  exec "$NODE_BIN" "$BRIDGE_JS" "{}"
fi

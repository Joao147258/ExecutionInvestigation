#!/usr/bin/env bash
# Inspeção unilateral e somente leitura (Host -> SBX) de repositórios e runtimes em uma sandbox.
set -euo pipefail

if [ "$#" -lt 1 ]; then
  echo "Uso: $0 <sandbox-name>" >&2
  exit 2
fi

SANDBOX_NAME="$1"

SBX_BIN="$(command -v sbx || true)"
if [ -z "$SBX_BIN" ] && [ -x "$HOME/.local/bin/sbx" ]; then
  SBX_BIN="$HOME/.local/bin/sbx"
fi
if [ -z "$SBX_BIN" ]; then
  echo "Binário 'sbx' não encontrado." >&2
  exit 1
fi

if ! "$SBX_BIN" --no-input inspect "$SANDBOX_NAME" >/dev/null 2>&1; then
  echo "Sandbox '$SANDBOX_NAME' não encontrada." >&2
  exit 1
fi

# shellcheck disable=SC2016
"$SBX_BIN" --no-input exec --no-progress "$SANDBOX_NAME" sh -c '
  set -eu
  echo "=== SANDBOX HOST ==="
  uname -a
  echo "=== REPOS (/workspace/repos) ==="
  if [ -d /workspace/repos ]; then
    for repo in /workspace/repos/*; do
      [ -d "$repo/.git" ] || continue
      branch="$(git -C "$repo" rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
      head="$(git -C "$repo" rev-parse --short HEAD 2>/dev/null || echo unknown)"
      dirty="$(git -C "$repo" status --porcelain 2>/dev/null | wc -l | tr -d " ")"
      echo "repo=$(basename "$repo") branch=$branch head=$head dirty=$dirty"
    done
  else
    echo "NO_WORKSPACE_REPOS"
  fi
  echo "=== RUNTIMES ==="
  for bin in node python3 git go rustc uv; do
    if command -v "$bin" >/dev/null 2>&1; then
      ver="$("$bin" --version 2>/dev/null | head -n 1 || echo available)"
      echo "$bin: $ver"
    fi
  done
'

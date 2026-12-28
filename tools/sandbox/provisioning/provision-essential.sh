#!/usr/bin/env bash
# Verifica as dependências essenciais dentro da sandbox (Node.js >= 24, Git, Bash).
set -euo pipefail

echo "=== Verificação do Perfil SBX Essential ==="
for tool in bash git node; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "MISSING_ESSENTIAL:$tool" >&2
    exit 1
  fi
done

NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if [ "$NODE_MAJOR" -lt 24 ]; then
  echo "UNSUPPORTED_NODE_VERSION:$(node -v) (requer >=24.0.0)" >&2
  exit 1
fi

echo "node: $(node -v)"
echo "git:  $(git --version)"
echo "bash: ${BASH_VERSION:-ok}"
echo "ESSENTIAL_READY"

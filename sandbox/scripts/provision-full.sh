#!/usr/bin/env bash
# Verifica dependências essenciais + auxiliares de validação ampliada no perfil SBX Full.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
"$SCRIPT_DIR/provision-essential.sh"

echo "=== Verificação do Perfil SBX Full (Auxiliares e Validação Ampliada) ==="
for opt in docker shellcheck tsc gitleaks; do
  if command -v "$opt" >/dev/null 2>&1; then
    echo "$opt: AVAILABLE"
  else
    echo "$opt: NOT_RUN (opcional ausente na imagem atual)"
  fi
done

if command -v docker >/dev/null 2>&1; then
  docker compose version >/dev/null 2>&1 && echo "docker-compose: AVAILABLE" || echo "docker-compose: NOT_RUN"
fi

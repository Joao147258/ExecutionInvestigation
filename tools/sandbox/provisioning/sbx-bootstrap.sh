#!/usr/bin/env bash
# Helper de gerenciamento SBX no host (opera mesmo sem Node.js instalado no host).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"
BASE_ENV="$REPO_ROOT/tools/sandbox/configuration/sbxenv.yaml"

usage() {
  cat <<'EOF'
Uso: tools/sandbox/provisioning/sbx-bootstrap.sh <comando> [opções]

Comandos:
  diagnose                        Verifica sbx, KVM e Docker no host
  plan [essential|full]           Executa sbx env plan para o perfil escolhido
  plan-homologation [essential|full]  Planeja sandbox isolada em cópia (sbx env plan --clone; não executa testes)
  homologate [essential|full]     Alias retrocompatível para plan-homologation
  run [essential|full]            Inicia/conecta à sandbox (interativo)
  rm [essential|full]             Remove a sandbox do perfil
EOF
}

require_sbx() {
  if ! command -v sbx >/dev/null 2>&1; then
    echo "BLOCKED: binário 'sbx' não encontrado no PATH. Consulte tools/sandbox/README.md para instalação ou use o modo Native." >&2
    exit 2
  fi
  if [ "$(uname -s)" = "Linux" ] && { [ ! -r /dev/kvm ] || [ ! -w /dev/kvm ]; }; then
    echo "BLOCKED: /dev/kvm sem permissão de leitura/escrita para o usuário atual." >&2
    exit 2
  fi
}

profile_file() {
  local profile="${1:-essential}"
  case "$profile" in
    essential|full)
      echo "$REPO_ROOT/tools/sandbox/configuration/profiles/${profile}.sbxenv.yaml"
      ;;
    *)
      echo "Erro: perfil inválido '$profile' (use essential ou full)." >&2
      exit 2
      ;;
  esac
}

cmd="${1:-help}"
profile="${2:-essential}"

case "$cmd" in
  diagnose)
    echo "OS: $(uname -s) $(uname -m)"
    command -v sbx >/dev/null 2>&1 && sbx --version || echo "sbx: NOT_FOUND"
    command -v docker >/dev/null 2>&1 && docker --version || echo "docker: NOT_FOUND"
    [ -r /dev/kvm ] && [ -w /dev/kvm ] && echo "kvm: READY" || echo "kvm: NOT_ACCESSIBLE"
    ;;
  plan)
    require_sbx
    pf="$(profile_file "$profile")"
    sbx env plan "$BASE_ENV" "$pf"
    ;;
  plan-homologation|homologate)
    require_sbx
    pf="$(profile_file "$profile")"
    echo "INFO: executando apenas planejamento em cópia (sbx env plan --clone). Para execução real, use 'run' e rode os testes dentro da sandbox." >&2
    sbx env plan --clone "$BASE_ENV" "$pf"
    ;;
  run)
    require_sbx
    pf="$(profile_file "$profile")"
    sbx env run "$BASE_ENV" "$pf"
    ;;
  rm)
    require_sbx
    pf="$(profile_file "$profile")"
    sbx env rm "$BASE_ENV" "$pf"
    ;;
  -h|--help|help)
    usage
    ;;
  *)
    usage >&2
    exit 2
    ;;
esac

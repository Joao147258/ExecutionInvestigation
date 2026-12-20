<#
.SYNOPSIS
  Script idempotente em duas fases para instalar o WSL2, provisionar Git + Node.js >=24,
  clonar o ExecutionInvestigation no filesystem Linux do WSL2 e executar a validacao inicial.

.DESCRIPTION
  Por padrao opera em modo somente leitura (-Plan). Passe -Apply para executar alteracoes.
  - Fase 1 (WSL2 ausente): exige PowerShell como Administrador, executa `wsl --install -d <Distro>`
    e solicita reinicializacao manual do Windows.
  - Fase 2 (WSL2 ativo): instala Git e Node.js >=24 (via nvm) dentro da distro se ausentes,
    clona `-RepoUrl` em `-TargetDir` (ext4 do WSL2, evitando /mnt/c/) e executa build, gates e testes.
#>
param(
  [string]$RepoUrl = "",
  [string]$Distro = "Ubuntu",
  [string]$TargetDir = "\$HOME/ExecutionInvestigation",
  [switch]$Apply
)

$ErrorActionPreference = "Stop"

function Test-IsAdmin {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

Write-Host "=== ExecutionInvestigation — Setup WSL2 ($($(if ($Apply) { 'APPLY' } else { 'PLAN' }))) ===" -ForegroundColor Cyan

$wslCmd = Get-Command wsl.exe -ErrorAction SilentlyContinue
$wslReady = $false
if ($wslCmd) {
  & wsl.exe --status *> $null
  if ($LASTEXITCODE -eq 0) {
    $distros = & wsl.exe -l -q 2>$null | ForEach-Object { $_.Trim() -replace "`0", "" } | Where-Object { $_ }
    if ($distros -contains $Distro) {
      $wslReady = $true
    }
  }
}

# === FASE 1: Instalar WSL2 / Distro ===
if (-not $wslReady) {
  Write-Host "[FASE 1] WSL2 ou distro '$Distro' ainda nao estao configurados." -ForegroundColor Yellow
  if (-not $Apply) {
    Write-Host "Plano: executar 'wsl --install -d $Distro' como Administrador e reiniciar o Windows."
    exit 0
  }
  if (-not (Test-IsAdmin)) {
    Write-Host "[BLOCKED] Execute o PowerShell como Administrador para instalar o WSL2." -ForegroundColor Red
    exit 2
  }
  & wsl.exe --install -d $Distro
  if ($LASTEXITCODE -ne 0) {
    Write-Host "[FAIL] Falha ao executar 'wsl --install -d $Distro'." -ForegroundColor Red
    exit 1
  }
  Write-Host "[ACAO NECESSARIA] Reinicie o Windows, abra '$Distro' uma vez para criar seu usuario Linux e execute este script novamente." -ForegroundColor Green
  exit 0
}

# === FASE 2: Configurar ambiente, clonar e validar dentro do WSL2 ===
Write-Host "[FASE 2] WSL2 + '$Distro' ativos." -ForegroundColor Green

if (-not $RepoUrl) {
  Write-Host "[BLOCKED] Informe -RepoUrl <url-do-repositorio> para clonar dentro do WSL2." -ForegroundColor Yellow
  exit 2
}

if (-not $Apply) {
  Write-Host "Plano dentro de '$Distro':"
  Write-Host "  1. Verificar/instalar git, curl e Node.js >=24 (via nvm se necessario)"
  Write-Host "  2. Clonar '$RepoUrl' em '$TargetDir' (se ainda nao existir)"
  Write-Host "  3. Executar build-starter-kit.mjs, verify-all.mjs --profile fast e node --test"
  exit 0
}

$bashScript = @"
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

if ! command -v git >/dev/null 2>&1 || ! command -v curl >/dev/null 2>&1; then
  sudo apt-get update -qq
  sudo apt-get install -y -qq git curl ca-certificates
fi

NEED_NODE=1
if command -v node >/dev/null 2>&1; then
  MAJOR=`$(node -p 'Number(process.versions.node.split(".")[0])')
  if [ "`$MAJOR" -ge 24 ]; then
    NEED_NODE=0
  fi
fi

if [ "`$NEED_NODE" -eq 1 ]; then
  export NVM_DIR="`$HOME/.nvm"
  if [ ! -s "`$NVM_DIR/nvm.sh" ]; then
    curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
  fi
  # shellcheck disable=SC1091
  . "`$NVM_DIR/nvm.sh"
  nvm install 24
  nvm use 24
fi

TARGET="$TargetDir"
if [ ! -d "`$TARGET/.git" ]; then
  git clone "$RepoUrl" "`$TARGET"
fi

cd "`$TARGET"
node scripts/build-starter-kit.mjs
node scripts/verify-all.mjs --target . --profile fast
node --test tests/*/*.test.mjs
"@

& wsl.exe -d $Distro -- bash -lc $bashScript
exit $LASTEXITCODE

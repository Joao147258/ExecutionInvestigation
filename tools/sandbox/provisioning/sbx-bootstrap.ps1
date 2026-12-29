# Preflight para Windows: exige execucao direta dentro do WSL2 (Ubuntu/Debian).
$ErrorActionPreference = "Stop"

Write-Host "=== ExecutionInvestigation (Windows Preflight) ===" -ForegroundColor Cyan

$wslCmd = Get-Command wsl.exe -ErrorAction SilentlyContinue
if (-not $wslCmd) {
  Write-Host "[BLOCKED] WSL2 nao encontrado." -ForegroundColor Yellow
  Write-Host "Execute no PowerShell como Administrador:"
  Write-Host "  wsl --install -d Ubuntu"
  Write-Host "Reinicie o Windows e execute o projeto dentro do terminal Linux do WSL2."
  exit 2
}

$wslStatus = & wsl.exe --status 2>&1
if ($LASTEXITCODE -ne 0) {
  Write-Host "[BLOCKED] WSL2 ainda nao esta configurado." -ForegroundColor Yellow
  Write-Host "Execute: wsl --install -d Ubuntu"
  Write-Host "Detalhes: $wslStatus"
  exit 2
}

Write-Host "[OK] WSL2 detectado." -ForegroundColor Green
Write-Host "Abra o terminal Linux do WSL2, clone o repositorio no filesystem Linux (ex.: ~/ExecutionInvestigation, evitando /mnt/c/) e execute:"
Write-Host "  ./tools/sandbox/provisioning/sbx-bootstrap.sh diagnose"
Write-Host "  node scripts/verify-all.mjs --target . --profile full"
exit 2

# Fronteiras de Confiança

## 1. Limites Impostos pelo Runtime (Verificáveis)

- **Confinamento de caminhos (`assertConfinedPath`):** bloqueia `..`, caminhos absolutos externos e escapes via symlinks (existentes, quebrados ou em diretórios ancestrais).
- **Saída externa obrigatória (`assertExternalOutputDir`):** impede que `investigate collect` grave dentro do workspace investigado, mesmo via caminhos relativos, destinos inexistentes ou symlinks.
- **Execução de subprocessos:** todas as chamadas externas (`git`, `docker`, `sbx`, `shellcheck`, `tsc`, `gitleaks`, `node`) usam `spawnSync(cmd, argsArray)` sem shell.
- **Sanitização antes da escrita:** `sanitizeValue` redige tokens e URLs com credenciais antes de gravar `evidence.json`, `investigation.md` ou exportações de histórico.
- **Isolamento SBX:** manifestos em `sandbox/` e `lab/docker-sandbox/` bloqueiam `writableEnvFiles: true`, socket `/var/run/docker.sock` e montagens de `$HOME`, `~/.ssh`, `~/.gemini`.

## 2. Limites Operacionais (Não Impostos pelo Kernel)

- Instruções em `AGENTS.md` e `.agents/agents/*.md` definem políticas para agentes de IA, mas o bloqueio efetivo depende da sandbox ou do harness em execução.
- `QG-SEC` e `QG-VER` reduzem drasticamente o risco de vazamento, mas não substituem revisão humana antes de publicar histórico ou rotacionar credenciais expostas.

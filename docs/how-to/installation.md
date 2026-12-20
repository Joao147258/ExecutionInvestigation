# Guia de Instalação

## Pré-requisitos
- **Linux** compatível ou **Windows com WSL2** (`wsl --install -d Ubuntu`, clonando e executando o repositório dentro do filesystem Linux do WSL2, evitando `/mnt/c/`). Para automatizar em duas fases no Windows (instalação do WSL2 + provisionamento de Git/Node 24 + clone + validação), utilize `.\sandbox\scripts\setup-wsl2.ps1 -RepoUrl <url> [-Apply]`.
- **Node.js `>=24.0.0`** (`node -v`).
- **Git** (`git --version`).
- Opcional: Docker Engine + Compose (`docker compose version`), ShellCheck (`shellcheck --version`), Gitleaks, TypeScript (`tsc`).

## Instalação Local do Repositório

```bash
git clone https://github.com/Joao147258/ExecutionInvestigation.git
cd ExecutionInvestigation
node scripts/build-starter-kit.mjs
node scripts/verify-all.mjs --target . --profile fast
```

Nenhuma instalação de dependências npm (`npm install`) é necessária para executar as ferramentas principais.

## Verificação Inicial

```bash
node bin/dev-base.mjs --help
node bin/eh-inspect.mjs --help
node --test tests/*/*.test.mjs
```

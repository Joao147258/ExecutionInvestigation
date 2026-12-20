# Contribuindo com o ExecutionInvestigation

Obrigado pelo interesse em contribuir. Este projeto segue princípios de determinismo, portabilidade Linux, zero dependências externas no runtime do núcleo e conformidade verificável com a Feature-Modular Architecture (FMA).

## 1. Pré-requisitos

- **Node.js `>=24.0.0`** (ESM puro).
- **Git** para controle de versão e testes de worktree.
- **Opcional**: Docker Engine + Compose v2/v5 (para validar `compose.yaml` em `QG-CONT`), ShellCheck, Gitleaks e TypeScript (`tsc --noEmit`).

## 2. Fluxo de Desenvolvimento

1. Faça alterações respeitando o perfil FMA declarado em `fma.config.json`:
   - `tools/platform/` nunca importa de features (`tools/execution-history`, `tools/machine`, `tools/projects`, `tools/investigation`), `scripts/` ou `bin/`.
   - Comunicação entre features e CLI ocorre pelos entrypoints públicos `index.mjs`.
2. Adicione testes em `node:test` + `node:assert/strict` para toda correção de bug ou nova capacidade.
3. Reconstrua a distribuição do Starter Kit sempre que alterar arquivos distribuídos:
   ```bash
   node scripts/build-starter-kit.mjs
   ```
4. Execute os quality gates locais antes de abrir um Pull Request:
   ```bash
   node scripts/verify-all.mjs --target . --profile fast
   node scripts/verify-all.mjs --target . --profile full
   node --test tests/*/*.test.mjs
   ```

## 3. Política de Dependências

- O runtime do núcleo (`bin/`, `tools/`, `scripts/`) **não** aceita dependências npm externas, salvo alteração arquitetural explicitamente justificada por ADR e aprovada pelo mantenedor.
- Ferramentas auxiliares de desenvolvimento (ex.: TypeScript, ESLint) não devem ser exigidas para execução básica da CLI.

## 4. Portabilidade e Segurança

- Nunca inclua caminhos pessoais absolutos (`/home/<user>/`, `/Users/<user>/`), tokens, chaves ou históricos reais de execução em código, testes ou documentação.
- Todo subprocesso deve ser invocado com lista estruturada de argumentos (`spawnSync(cmd, args)`), evitando interpolação de shell.

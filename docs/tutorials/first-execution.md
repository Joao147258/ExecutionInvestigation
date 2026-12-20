# Tutorial: Primeira Execução

Este tutorial conduz à primeira execução bem-sucedida do `ExecutionInvestigation` em um ambiente Linux ou WSL2.

## Pré-requisitos
- Node.js `>=24.0.0` (`node -v`)
- Git (`git --version`)

## Passos

1. **Clone e entre no repositório:**
   ```bash
   git clone https://github.com/Joao147258/ExecutionInvestigation.git
   cd ExecutionInvestigation
   ```

2. **Construa o Starter Kit e execute o perfil rápido:**
   ```bash
   node scripts/build-starter-kit.mjs
   node scripts/verify-all.mjs --target . --profile fast
   ```
   **Resultado esperado:** `build-starter-kit.mjs` retorna `"ok": true` e `verify-all.mjs` retorna `"status": "PASS"` (`QG-CFG`, `QG-ARCH`, `QG-CODE`, `QG-PORT`, `QG-SEC`, `QG-VER`).

3. **Execute o diagnóstico de máquina e do repositório:**
   ```bash
   node bin/dev-base.mjs machine doctor --json
   node bin/dev-base.mjs projects doctor --target . --json
   ```
   Ambos operam em modo somente leitura e não criam arquivos no repositório.

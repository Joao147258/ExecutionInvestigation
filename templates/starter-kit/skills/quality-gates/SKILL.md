---
name: quality-gates
description: >-
  Use esta skill quando precisar executar, interpretar ou depurar os quality gates
  (verify-all.mjs) nos perfis fast, full, consumer ou release.
---

# Execução e Diagnóstico de Quality Gates

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Executar os quality gates determinísticos adequados ao momento do ciclo de desenvolvimento e interpretar corretamente `PASS`, `FAIL`, `BLOCKED`, `NOT_RUN` e `NOT_APPLICABLE`.
- **Entradas Requeridas**: Diretório alvo (`--target .`) e perfil (`--profile fast|full|consumer|release`).
- **Pré-condições**: Scripts `scripts/verify-*.mjs` e `tools/platform/` presentes no alvo.

## 2. Procedimento Passo a Passo
1. **Passo 1: Selecionar Perfil Adequado**:
   - Uso cotidiano: `node scripts/verify-all.mjs --target . --profile fast`
   - Projeto consumidor: `node scripts/verify-all.mjs --target . --profile consumer`
   - Validação integral: `node scripts/verify-all.mjs --target . --profile full`
   - Homologação de release: `node scripts/verify-all.mjs --target . --profile release`
2. **Passo 2: Inspecionar `gates` e `summary`**:
   - Verificar cada identificador (`QG-CFG`, `QG-ARCH`, `QG-CODE`, `QG-PORT`, `QG-SEC`, `QG-DOCS`, `QG-CONT`, `QG-HARN`, `QG-DIST`, `QG-BEH`, `QG-CONS`, `QG-PUB`).
3. **Passo 3: Tratar Bloqueios e Revalidar**:
   - No perfil `release`, qualquer gate com `FAIL`, `BLOCKED` ou `NOT_RUN` reprova o build. Corrigir o gate individualmente (ex.: `node scripts/verify-security.mjs --target .`) e reexecutar `verify-all.mjs`.

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| `SKIP_TESTS_FORBIDDEN_IN_RELEASE` | `--skip-tests` passado com `--profile release` | Remover `--skip-tests` para executar `QG-BEH` e `QG-CONS`. |
| `DOCKER_COMPOSE_NOT_AVAILABLE` | `compose.yaml` presente sem CLI `docker compose` | Instalar Docker Compose ou classificar ambiente como `BLOCKED` sem aprovar release. |

## 4. Segurança e Privilégio Mínimo
- Não desativar gates nem adicionar exceções sem prazo de revisão para forçar `PASS`.
- Ferramentas opcionais ausentes (`tsc`, `gitleaks`) devem permanecer explícitas como `NOT_RUN`.

## 5. Referências e Recursos Relacionados
- `scripts/verify-all.mjs` e `tools/platform/quality-checks.mjs`.

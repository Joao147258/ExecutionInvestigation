---
name: architecture-review
description: >-
  Use esta skill quando realizar revisão arquitetural no repositório ExecutionInvestigation,
  auditando perfil FMA CLI, tools/platform, entrypoints públicos e acoplamento entre ferramentas.
---

# Revisão Arquitetural do ExecutionInvestigation

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Auditar a aderência do próprio `ExecutionInvestigation` ao seu perfil FMA (`fma.config.json`), garantindo fronteiras limpas entre `bin/`, `scripts/`, `tools/platform/` e as features em `tools/*/`.
- **Entradas Requeridas**: Código-fonte do repositório e `fma.config.json`.
- **Pré-condições**: `node scripts/verify-boundaries.mjs --target .` disponível.

## 2. Procedimento Passo a Passo
1. **Passo 1: Executar Verificador Declarativo FMA**:
   ```bash
   node scripts/verify-boundaries.mjs --target .
   ```
   - Confirmar `configMode: "declarative"`, `checkedFiles > 0` e `violations: []`.
2. **Passo 2: Auditar Direção e Contratos Públicos**:
   - Verificar que `tools/platform/` não importa nada de `tools/execution-history/`, `tools/machine/`, `tools/projects/`, `tools/investigation/`, `scripts/` ou `bin/`.
   - Verificar que `bin/dev-base.mjs`, `bin/eh-inspect.mjs` e `tools/investigation/` consomem outras features via `index.mjs`.
3. **Passo 3: Verificar Retrocompatibilidade e Ciclos**:
   - Confirmar que nenhum ciclo aparece no grafo e que pontos de entrada antigos preservam seus contratos.

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| `FMA_PLATFORM_TO_FEATURE` | Utilitário em `tools/platform/` importou de `tools/*` | Mover contrato/interface para `tools/platform/` e injetar dependência. |
| `FMA_CROSS_FEATURE_INTERNAL` | Import direto de arquivo interno de outra feature | Exportar símbolo em `tools/<feature>/index.mjs` e importar via entrypoint. |

## 4. Segurança e Privilégio Mínimo
- Não adicionar exceções em `fma.config.json` sem `owner`, `justification` e `reviewDate`.

## 5. Referências e Recursos Relacionados
- `fma.config.json`, `docs/ARCHITECTURE.md` e `docs/adr/ADR-001-fma-profile-for-cli-tooling.md`.

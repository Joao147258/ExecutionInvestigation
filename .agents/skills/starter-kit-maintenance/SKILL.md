---
name: starter-kit-maintenance
description: >-
  Use esta skill quando atualizar, empacotar ou homologar o Starter Kit (build-starter-kit.mjs,
  dist/starter-kit/, distribution-manifest.json) e testar consumidores sintéticos.
---

# Manutenção e Distribuição do Starter Kit

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Reconstruir `dist/starter-kit/` deterministicamente, validar hashes SHA-256 e homologar instalação, atualização, rollback e remoção em projetos sintéticos.
- **Entradas Requeridas**: Alterações em `tools/execution-history/`, `tools/platform/`, `scripts/verify-*.mjs`, `templates/starter-kit/` ou `templates/skills/`.
- **Pré-condições**: `node scripts/build-starter-kit.mjs` e `tests/integration/starter-kit-composable.test.mjs` disponíveis.

## 2. Procedimento Passo a Passo
1. **Passo 1: Gerar Distribuição Determinística**:
   ```bash
   node scripts/build-starter-kit.mjs
   ```
2. **Passo 2: Validar Integridade e Fronteiras do Template**:
   ```bash
   node scripts/verify-distributions.mjs --target .
   node scripts/verify-template.mjs --target dist/starter-kit
   ```
3. **Passo 3: Executar Testes de Consumidores**:
   ```bash
   node --test tests/distribution/distribution-integrity.test.mjs tests/integration/starter-kit-composable.test.mjs
   ```

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| `SOURCE_DIST_DRIFT` | Fonte alterada sem rebuild de `dist/starter-kit/` | Executar `node scripts/build-starter-kit.mjs`. |
| `FORBIDDEN_PATH_PRESENT` | Artefato interno/privado copiado para `dist/starter-kit/` | Remover mapeamento indevido em `scripts/build-starter-kit.mjs`. |

## 4. Segurança e Privilégio Mínimo
- Manter separação estrita `scaffold` vs `managed` no `distribution-manifest.json`.
- Nunca incluir `bin/eh-inspect.mjs`, `records/` ou caminhos pessoais na distribuição.

## 5. Referências e Recursos Relacionados
- `scripts/build-starter-kit.mjs`, `scripts/starter-kit/init.mjs` e `docs/adr/ADR-003-starter-kit-ownership-and-migrations.md`.

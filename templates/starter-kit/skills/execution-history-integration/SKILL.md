---
name: execution-history-integration
description: >-
  Use esta skill quando integrar, validar ou depurar o módulo Execution History em um
  projeto consumidor, preservando hooks de terceiros e isolamento de storage.
---

# Integração do Execution History em Projetos

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Configurar, verificar e diagnosticar o módulo `execution-history` (`execution-history.config.json`, `.agents/hooks.json`, central privada e espelho opcional).
- **Entradas Requeridas**: Diretório do projeto com módulo `execution-history` instalado e `execution-history.config.json`.
- **Pré-condições**: Runtime Node.js `>=24.0.0` e `scripts/verify-integration.mjs` presente.

## 2. Procedimento Passo a Passo
1. **Passo 1: Validar Configuração e Fronteiras**:
   ```bash
   node scripts/verify-config.mjs --target .
   node scripts/verify-integration.mjs --target .
   ```
2. **Passo 2: Verificar Hook `Stop` e CLI Local**:
   - Confirmar que `.agents/hooks.json` aponta para `node scripts/history/on-stop.mjs` sem remover hooks pré-existentes de terceiros.
   - Testar listagem local via `node scripts/history/cli.mjs --list`.
3. **Passo 3: Auditar Central vs Espelho**:
   - Confirmar que `records/execution-history/` está no `.gitignore` quando `localMirror` estiver ativo.
   - Em projetos sem `execution-history`, utilizar `--modules base,fma,validation` sem criar `execution-history.config.json`.

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| `INVALID_HOOKS_JSON` | `.agents/hooks.json` malformado | Corrigir JSON antes de executar `scripts/history/init.mjs --apply`. |
| `PERSONAL_PATH_IN_CONFIG` | Caminho `/home/<user>/` gravado no manifesto | Remover caminho absoluto e usar `storage.mirrorRelativeDir` relativo. |

## 4. Segurança e Privilégio Mínimo
- Nunca versionar `records/execution-history/` nem copiar históricos reais de conversas para o repositório público.
- `scripts/history/cli.mjs` é confinado estritamente ao projeto atual (nunca expõe `--list-workspaces` global).

## 5. Referências e Recursos Relacionados
- `tools/execution-history/README.md`, `scripts/history/init.mjs` e `scripts/verify-integration.mjs`.

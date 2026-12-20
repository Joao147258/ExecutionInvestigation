---
name: fma-validation
description: >-
  Use esta skill quando precisar executar e diagnosticar o verificador de fronteiras FMA
  (verify-boundaries.mjs), analisar violações, ciclos, aliases ou exceções expiradas.
---

# Validação Arquitetural FMA

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Executar `verify-boundaries.mjs` e resolver violações arquiteturais sem mascarar falsos `PASS`.
- **Entradas Requeridas**: Diretório do projeto (`--target`), `fma.config.json` (opcional se usar convenção legada) e `tsconfig.json` (se usar aliases `paths`).
- **Pré-condições**: Runtime Node.js `>=24.0.0` e `scripts/verify-boundaries.mjs` presente.

## 2. Procedimento Passo a Passo
1. **Passo 1: Executar Validação Declarativa**:
   ```bash
   node scripts/verify-boundaries.mjs --target .
   ```
   - Verificar `configMode`, `checkedFiles` e `status`. Se `fma.config.json` existir e `checkedFiles === 0`, o gate deve falhar (`FMA_NO_FILES_ANALYZED`).
2. **Passo 2: Diagnosticar Violações por Regra**:
   - Inspecionar `violations[]`: cada item traz `rule`, `file`, `line`, `specifier`, `resolvedTarget`, `boundary` e `recommendation`.
   - Tratar `FMA_REEXPORT_BYPASS` removendo reexportações de arquivos internos de outras features.
   - Tratar `FMA_DYNAMIC_IMPORT_UNANALYZABLE` substituindo `import(expr)` por `import('literal')`.
3. **Passo 3: Revalidar após Correção**:
   ```bash
   node scripts/verify-boundaries.mjs --target . && node scripts/verify-config.mjs --target .
   ```

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| `FMA_NO_FILES_ANALYZED` | `roots` ou `extensions` incorretos em `fma.config.json` | Ajustar `roots` e `extensions` para cobrir os arquivos reais de código. |
| `FMA_UNRESOLVED_IMPORT` | Caminho relativo quebrado ou alias ausente no `tsconfig.json` | Corrigir caminho do import ou configurar `compilerOptions.paths`. |
| `FMA_EXPIRED_EXCEPTION` | `reviewDate` da exceção anterior à data atual | Remover a dívida técnica do código ou renovar `reviewDate` com aprovação. |

## 4. Segurança e Privilégio Mínimo
- Nunca definir `dynamicImportPolicy: "allow"` globalmente para esconder imports dinâmicos não auditados.
- Nunca excluir diretórios de código-fonte real em `excludeDirs` para silenciar violações.

## 5. Referências e Recursos Relacionados
- `scripts/verify-boundaries.mjs` e `tools/platform/fma-verifier.mjs`.

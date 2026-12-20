# `tools/platform/` — Camada Transversal da Plataforma

## 1. Finalidade e Problema Resolvido
Centraliza utilitários técnicos transversais sem regras de domínio (`fs-safe`, `cli-args`, `git-exclude`, `versioning-policy`, `fma-verifier`, `config-verifier`, `quality-checks`), eliminando duplicação entre features e garantindo que `platform/` nunca dependa de `features/`.

## 2. Responsabilidades e Limites
- **Faz:** escrita atômica (`writeFileAtomic`), confinamento de paths/symlinks (`assertConfinedPath`), validação de slugs/IDs, resolução XDG, motor declarativo FMA e funções determinísticas de quality gates.
- **Nunca faz:** importar qualquer módulo de `tools/execution-history/`, `tools/machine/`, `tools/projects/`, `tools/investigation/`, `scripts/` ou `bin/`.

## 3. Dependências e Contrato Público (`tools/platform/index.mjs`)
- **Dependências:** apenas módulos built-in do Node.js (`node:fs`, `node:path`, `node:crypto`, `node:child_process`, `node:module`, `node:os`, `node:url`).
- **Exports públicos:** `writeFileAtomic`, `safeRealpath`, `assertConfinedPath`, `validateSafeSlug`, `validateSafeId`, `resolveXdgDirs`, `getArgValue`, `getArgValues`, `verifyFmaBoundaries`, `tokenizeModuleSource`, `extractModuleDependencies`, `verifyConfig`, `checkPortability`, `checkCode`, `checkSecurity`, `checkDocs`, `checkContainers`, `checkHarness`, `checkPublication`.

## 4. Fluxos, Efeitos Colaterais, Garantias e Limitações
- `writeFileAtomic(filePath, data, { mode, dirMode, durable })` grava em arquivo temporário irmão e substitui atomicamente via `renameSync` (durabilidade em crash exige `durable: true` com `fsyncSync`).
- `verifyFmaBoundaries` sinaliza imports dinâmicos não literais (`import(expr)`) conforme `dynamicImportPolicy`, nunca silenciando dependências desconhecidas.

## 5. Exemplo Sintético e Validação
```bash
node scripts/verify-boundaries.mjs --target .
node --test tests/boundaries/boundaries.test.mjs tests/security/linux-portability.test.mjs
```

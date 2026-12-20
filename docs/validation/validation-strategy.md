# Estratégia de Validação e Matriz de Garantias

Este documento demonstra como os princípios do `ExecutionInvestigation` são traduzidos em contratos, verificadores, testes e evidências objetivas — e registra explicitamente as limitações de cada mecanismo.

| Princípio / Garantia | Contrato | Implementação | Teste / Verificador | Gate | Limitação Conhecida |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Plataforma independente de features e app** | `fma.config.json` | `tools/platform/fma-verifier.mjs` | `tests/boundaries/boundaries.test.mjs` | `QG-ARCH` | Não analisa `import(expr)` dinâmico não literal. |
| **Features não dependem de `app`; `app` usa `index.mjs`** | `fma.config.json` (`enforceAppUsesFeatureEntrypoint: true`) | `tools/platform/fma-verifier.mjs` | `tests/boundaries/boundaries.test.mjs` | `QG-ARCH` | Análise léxica não faz inferência de tipos TS. |
| **Saída de investigação estritamente externa** | `cli-contracts.md` (`investigate collect`) | `assertExternalOutputDir` em `tools/platform/fs-safe.mjs` + `tools/investigation/report.mjs` | `tests/investigation/investigation.test.mjs` | `QG-BEH` | Requer passagem de `workspace` (ou `evidence.workspace.path`). |
| **Confinamento de paths e escrita atômica** | `tools/platform/README.md` | `assertConfinedPath`, `writeFileAtomic` (`renameSync` + `fsyncSync` opcional) | `tests/security/linux-portability.test.mjs` | `QG-BEH` | Durabilidade completa exige `durable: true`. |
| **Preservação de arquivos privados (`.local/`, `.env`)** | `versioning-and-privacy.md` | `tools/platform/versioning-policy.mjs` (`-z`, `core.excludesFile=/dev/null`) | `tests/security/versioning-policy.test.mjs` | `QG-VER` | `--check-history` audita caminhos do histórico, não conteúdo de diffs. |
| **Integridade da distribuição e proteção de `scaffold`** | `ADR-003` (`distribution-manifest.json` v2.0) | `build-starter-kit.mjs`, `starter-kit/init.mjs` | `tests/distribution/`, `tests/integration/` | `QG-DIST`, `QG-CONS` | Consumidor deve manter `.dev-base-manifest.json` íntegro. |
| **Independência de estado local do mantenedor** | `AGENTS.md` | `tools/platform/quality-checks.mjs` | `tests/integration/clean-clone.test.mjs` | `QG-PORT` | Não detecta semântica de variáveis em runtime. |
| **Consistência documental e links** | `docs/README.md` | `checkDocs` em `tools/platform/quality-checks.mjs` | `tests/quality-gates/quality-gates.test.mjs` | `QG-DOCS` | Não avalia qualidade didática de textos conceituais. |
| **Sandbox isolada sem credenciais do host** | `sandbox/README.md` | `tools/sandbox/manager.mjs`, `sandbox/scripts/sbx-bootstrap.sh` | `tests/sandbox/sandbox.test.mjs` | `QG-CONT` | Execução real em `sbx` depende de `/dev/kvm` e CLI `sbx` no host. |

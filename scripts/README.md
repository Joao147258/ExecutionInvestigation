# `scripts/` — Orquestração, Build e Verificadores

Este diretório pertence à camada `app` da FMA e agrupa os orquestradores, builders e verificadores executáveis dos Quality Gates.

## Estrutura
- `scripts/verify-all.mjs`: orquestrador dos 18 quality gates e perfis `fast`, `full`, `consumer`, `release`, `sandbox`.
- `scripts/verify-*.mjs`: wrappers CLI individuais (`verify-config`, `verify-boundaries`, `verify-code`, `verify-portability`, `verify-security`, `verify-versioning`, `verify-docs`, `verify-containers`, `verify-harness`, `verify-publication`, `verify-distributions`, `verify-template`, `verify-integration`, `verify-inline-docs`, `verify-skills`, `verify-scripts`, `verify-meta`).
- `scripts/build-starter-kit.mjs`: gera `dist/starter-kit/` e `distribution-manifest.json` v2.0 (`packageVersion`, `coreVersion`, SHA-256).
- `scripts/starter-kit/init.mjs`: instalador, atualizador (`--update`), rollback e removedor composável.
- `scripts/setup-local-exclude.mjs`: configura `.git/info/exclude` (com suporte a Git worktrees).
- `scripts/history/*.mjs`: CLI administrativa, `init` e `on-stop` do *Execution History*.

## Garantias e Contratos
- Todos os imports de `tools/execution-history/` e `tools/platform/` passam pelos entrypoints públicos `index.mjs`.
- Saídas JSON seguem o contrato de estados `PASS`, `FAIL`, `BLOCKED`, `NOT_RUN`, `NOT_APPLICABLE` (ver [Política de Governança de Scripts](../docs/validation/script-governance-policy.md) e [Contrato de Governança](../docs/contracts/script-governance.contract.json)).
- Testes: `tests/quality-gates/`, `tests/boundaries/`, `tests/distribution/`, `tests/integration/`, `tests/security/`.

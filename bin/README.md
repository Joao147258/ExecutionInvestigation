# `bin/` — Composition Roots de CLI

Este diretório contém os binários executáveis públicos do `ExecutionInvestigation` (camada `app` da FMA):

| Arquivo | Binário | Finalidade | Contrato |
| :--- | :--- | :--- | :--- |
| `bin/dev-base.mjs` | `dev-base` | CLI integrada (`machine`, `projects`, `investigate`, `sandbox`, `starter-kit`). | [docs/reference/cli-contracts.md](../docs/reference/cli-contracts.md) |
| `bin/eh-inspect.mjs` | `eh-inspect` | Investigador multi-diretório somente leitura do *Execution History*. | [docs/reference/cli-contracts.md](../docs/reference/cli-contracts.md) |
| `bin/ambiente-launcher.mjs` | `ambiente-launcher` | Launcher de sessão `agy` e dispatcher para `dev-base`, `eh-inspect` e CLI privada. | [docs/reference/cli-contracts.md](../docs/reference/cli-contracts.md) |

## Regras FMA e Garantias
- Pertencem à camada `app`: importam `tools/platform/index.mjs`, `scripts/starter-kit/init.mjs` e features exclusivamente por `tools/<feature>/index.mjs`.
- Não contêm regras de domínio nem gravam em workspaces investigados (`eh-inspect` opera com `--no-mirror`; `investigate collect` confina saída fora do workspace).
- Testes: `tests/inspector/`, `tests/machine/`, `tests/projects/`, `tests/investigation/`, `tests/sandbox/`, `tests/launcher/`.

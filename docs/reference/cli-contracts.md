# Referência de Contratos de CLI

## 1. `bin/dev-base.mjs`

| Comando | Flags Principais | Códigos de Saída | Efeito em Disco |
| :--- | :--- | :--- | :--- |
| `machine inventory` | `[--json]` | `0` PASS, `2` BLOCKED | Somente leitura |
| `machine doctor` | `[--json]` | `0` PASS, `1` FAIL | Somente leitura |
| `projects scan` | `--root <dir> [--save] [--catalog <file>]` | `0` PASS, `2` BLOCKED | Grava catálogo apenas com `--save` |
| `projects list` | `[--catalog <file>]` | `0` PASS | Somente leitura |
| `projects doctor` | `--target <dir> [--catalog <file>]` | `0` PASS, `1` FAIL, `2` BLOCKED | Somente leitura |
| `investigate collect` | `--workspace <dir> --output-dir <dir> [--topic <slug>]` | `0` PASS, `1` FAIL, `2` BLOCKED | Grava apenas em `--output-dir/<slug>/` |
| `sandbox diagnose\|profiles\|plan\|verify` | `[--target <dir>] [--profile essential\|full] [--clone]` | `0` PASS, `1` FAIL, `2` BLOCKED | Somente leitura / planejamento (`sbx env plan`) |
| `starter-kit` | `--target <dir> [--modules ...] [--plan\|--apply\|--update\|--rollback <id>\|--remove]` | `0` PASS, `1` FAIL, `2` BLOCKED | Somente leitura em `--plan` |

## 2. `bin/eh-inspect.mjs`

| Modo | Flags | Códigos de Saída |
| :--- | :--- | :--- |
| `--list-workspaces` | `[--provider-source-root <dir>]` | `0` OK, `1` erro |
| `--list` | `--workspace <dir> \| --project-id <id>` | `0` OK, `1` erro |
| `--inspect <convId>` | `--workspace <dir> \| --project-id <id>` | `0` encontrado, `1` ausente |
| `--export <convId>` | `--workspace <dir> [--output-dir <dir>] [--dry-run]` | `0` OK, `1` erro |

## 3. `scripts/verify-all.mjs`

- `--target <dir>` (padrão: `process.cwd()`)
- `--profile <fast|full|consumer|release>`
- `--delivery <all|core|inspector|template|machine|projects|investigation|consumer>` (retrocompatível)
- `--skip-tests` (proibido em `--profile release`)
- Saída JSON com `status`, `ok`, `profile`, `summary`, `gates` (`QG-*`) e `checks`.

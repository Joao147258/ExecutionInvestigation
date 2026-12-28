# Referência de Contratos de CLI

## 1. Classificação Operacional dos Comandos

| Categoria | Comandos | Efeito no Alvo |
| :--- | :--- | :--- |
| **Estritamente observacionais** | `machine inventory`, `machine doctor`, `projects list`, `projects doctor`, `tree scan\|show\|snapshots\|diff\|query`, `sandbox diagnose\|profiles\|verify`, `lab inspect` (sem `--write-report`), `eh-inspect --list-workspaces\|--list\|--inspect` | Somente leitura |
| **Artefato externo** | `investigate collect`, `tree export --output <file>`, `eh-inspect --export` | Somente leitura no alvo; grava apenas fora (`--output-dir` / central privada) |
| **Catálogo XDG** | `projects scan --save` | Somente leitura nos repositórios escaneados; grava catálogo em `$XDG_CONFIG_HOME` |
| **Planejamento** | `starter-kit --plan`, `sandbox plan`, `sbx-bootstrap.sh plan\|plan-homologation` | Somente leitura |
| **Ciclo de vida / Mutação no alvo** | `starter-kit --apply\|--update\|--rollback\|--remove`, `setup-local-exclude.mjs --apply` | Modifica o destino autorizado com backup prévio |

## 2. `bin/dev-base.mjs`

Códigos de saída padrão: `0` (`PASS`), `1` (`FAIL`), `2` (`BLOCKED` / uso inválido).
Schema JSON padrão: `{ ok: boolean, status: "PASS"|"FAIL"|"BLOCKED", command: string, data?: object, warnings?: string[], errors?: string[] }`.

| Comando | Obrigatórios | Opcionais (Padrão) | Erros Comuns |
| :--- | :--- | :--- | :--- |
| `machine inventory` | — | `[--json]` | — |
| `machine doctor` | — | `[--json]` | — |
| `projects scan` | `--root <dir>` | `[--root ...] [--save] [--catalog <file>] [--json]` | `AT_LEAST_ONE_ROOT_REQUIRED` |
| `projects list` | — | `[--catalog <file>] [--json]` | — |
| `projects doctor` | — | `[--target <dir>]` (`cwd`), `[--catalog <file>] [--json]` | `TARGET_NOT_FOUND` |
| `tree scan\|show\|export\|snapshot\|snapshots\|diff\|query` | `--base <id\|file>` (em `diff`) | `[--target <dir>]` (`cwd`), `[--store <dir>]`, `[--mode working-tree\|versioned\|scoped\|summary]`, `[--path <subpath>]`, `[--depth <n>]`, `[--format json\|markdown\|text]`, `[--output <file>]`, `[--label <lbl>]`, `[--to <id\|file>]`, `[--snapshot <id\|file>]`, `[--classification <c>]`, `[--type <t>]`, `[--prefix <p>]`, `[--ext <.ext>]`, `[--git-status <s>]`, `[--name <pat>]`, `[--include-private]`, `[--hashes]` | `INVALID_DISCOVERY_MODE`, `SCOPED_MODE_REQUIRES_SUBPATH`, `VERSIONED_MODE_REQUIRES_GIT_REPO`, `INVALID_EXPORT_FORMAT`, `MISSING_BASE_SNAPSHOT_REF`, `SNAPSHOT_NOT_FOUND` |
| `investigate collect` | `--workspace <dir>`, `--output-dir <dir>` | `[--topic <slug>]` (`general`), `[--provider-source-root <dir>] [--json]` | `WORKSPACE_AND_OUTPUT_DIR_REQUIRED`, `OUTPUT_DIR_INSIDE_WORKSPACE`, `PATH_TRAVERSAL_BLOCKED` |
| `sandbox diagnose\|doctor\|status\|logs\|profiles\|plan\|verify` | — | `[--target <dir>]` (`cwd`), `[--profile essential\|full]` (`essential`), `[--clone] [--human] [--tail <n>] [--json]` | `SBX_CLI_NOT_INSTALLED`, `AUTH_REQUIRED`, `DAEMON_STOPPED`, `SANDBOX_PROFILE_OR_BASE_MISSING` |
| `lab list\|templates\|plan\|create\|inspect\|runtime-bootstrap\|open\|exec\|start\|stop\|logs\|processes\|containers\|verify\|rm\|doctor\|requirements\|compare\|executions\|experiments` | — | `[--target <dir>]`, `[--template <id>]`, `[--name <id>]`, `[--project <subdir>]`, `[--agent antigravity\|shell]`, `[--param K=V]`, `[--confirm]`, `[--action list\|validate\|compare]`, `[--no-context]`, `[--write-report]`, `[--report-dir <dir>]`, `[--repo-dir <dir>]`, `[--auto-detect]`, `[--plan\|--apply]` | `EXPLICIT_CONFIRMATION_REQUIRED`, `UNRESOLVED_PLACEHOLDER`, `MERGE_CONFLICT`, `EXPLICIT_PROJECT_ID_MISMATCH` |
| `starter-kit` | — | `[--target <dir>]` (`cwd`), `[--modules ...]` (`base,validation`), `[--plan\|--apply\|--update\|--rollback <id>\|--remove] [--git-init] [--force]` | `LOCAL_MODIFICATION_DETECTED`, `INVALID_IDENTIFIER` |

## 3. `bin/eh-inspect.mjs`

Opera sempre em modo somente leitura (`--no-mirror`).

| Modo | Flags | Códigos de Saída |
| :--- | :--- | :--- |
| `--list-workspaces` | `[--provider-source-root <dir>]` | `0` OK, `1` erro |
| `--list` | `--workspace <dir> \| --project-id <id>` | `0` OK, `1` erro |
| `--inspect <convId>` | `--workspace <dir> \| --project-id <id>` | `0` encontrado, `1` ausente |
| `--export <convId>` | `--workspace <dir> [--output-dir <dir>] [--dry-run]` | `0` OK, `1` erro |

## 4. `scripts/verify-all.mjs`

- `--target <dir>` (padrão: `process.cwd()`)
- `--profile <fast|full|consumer|release|sandbox>` (valores inválidos retornam `BLOCKED` e exit `2`)
- `--delivery <all|core|inspector|template|machine|projects|investigation|consumer>` (retrocompatível; padrão `all` ou `consumer`)
- `--require-sbx` (força `BLOCKED` em `QG-CONT` se `sbx` estiver ausente)
- `--skip-tests` (proibido em `--profile release`)
- Saída JSON: `{ status, ok, profile, delivery, target, summary, optionalToolsNotRun, gates, checks }`.

## 5. `bin/ambiente-launcher.mjs`

Launcher portátil e dispatcher do comando `ambiente`, alimentado por configuração externa (`--config <arquivo>`, `$AMBIENTE_LAUNCHER_CONFIG` ou `~/.ambiente/config/launcher.json`).

| Forma | Comportamento | Precedência |
| :--- | :--- | :--- |
| `ambiente [--config <arq>] [--profile <nome>] [--dry-run] [--no-instruction] [-- <args...>]` | Abre `agy` na raiz configurada (`investigationExecuteRoot`) com `--add-dir` do perfil selecionado (padrão `default`/`minimal`, sem fallback em perfil inexistente), bloqueio de `forbiddenPaths` e instrução inicial | 1 (flags iniciais) / 2 (`--`) / 3 (sem args) |
| `ambiente exec <args...>` | Encaminha literalmente para `bin/dev-base.mjs` | 4 (subcomando reservado) |
| `ambiente historico <args...>` | Encaminha literalmente para `bin/eh-inspect.mjs` | 4 (subcomando reservado) |
| `ambiente privado <args...>` | Encaminha literalmente para `privateCliPath` | 4 (subcomando reservado) |
| `ambiente <legado...>` | Preserva encaminhamento para `privateCliPath` durante transição | 5 (fallback legado) |

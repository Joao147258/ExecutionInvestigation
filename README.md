# InvestigationExecute (`dev-base`)

Base integrada de ferramentas determinísticas em **Node.js ESM puro (`>=24.0.0`, zero dependências externas)** para investigação técnica, diagnóstico do ambiente Linux, gestão de projetos pessoais, *Execution History* e Starter Kit composável.

## Estrutura

- `bin/dev-base.mjs` — CLI unificada (`machine`, `projects`, `investigate`, `starter-kit`).
- `bin/eh-inspect.mjs` — investigador multi-diretório de históricos de execução (`--list-workspaces`, `--workspace`, `--project-id`, `--list`, `--inspect`, `--export`, `--output-dir`, `--no-mirror` ativo por padrão).
- `tools/execution-history/` — núcleo determinístico de coleta, normalização, sanitização, persistência atômica, formato v2.1 e verificação.
- `tools/machine/` — inventário e diagnóstico somente leitura (`inventory`, `doctor`, `~/.local/bin`, higiene sanitizada de `~/.gemini/`).
- `tools/projects/` — scanner, catálogo (`~/.config/dev-base/projects.json`), detecção de Git worktrees e `projects doctor`.
- `tools/investigation/` — coleta direcionada sem mutação no alvo (`evidence.json` + `investigation.md` em `--output-dir`).
- `scripts/starter-kit/init.mjs` — instalador/atualizador composável (`--modules base,fma,containers,sandbox,validation,execution-history`, `--plan`, `--apply`, `--update`, `--rollback`, `--remove`) com separação `scaffold` vs `managed`.
- `scripts/history/` — CLI de projeto (`cli.mjs`), handler de hook (`on-stop.mjs`) e instalador legado (`init.mjs`).
- `scripts/build-starter-kit.mjs` — gera `dist/starter-kit/` e `distribution-manifest.json` v2.0 com SHA-256.
- `scripts/verify-*.mjs` — verificadores somente leitura (`verify-config.mjs`, `verify-boundaries.mjs`, `verify-portability.mjs`, `verify-distributions.mjs`, `verify-template.mjs`, `verify-integration.mjs`, `verify-all.mjs`).
- `templates/` — templates modulares (`starter-kit/modules/*`) e skills portáteis (`repository-investigation`, `project-bootstrap`).
- `lab/docker-sandbox/` — laboratório opcional com Docker Sandboxes (`sbxenv.yaml`).
- `tests/` — suítes `core`, `config`, `inspector`, `integration`, `distribution`, `boundaries`, `machine`, `projects` e `investigation`.

## Comandos Principais

```bash
# Diagnóstico da máquina e catálogo de projetos
node bin/dev-base.mjs machine doctor --json
node bin/dev-base.mjs projects scan --root ~/DeveloperLinuxTools --json
node bin/dev-base.mjs projects doctor --target . --json

# Coleta direcionada de investigação (sem alterar o alvo)
node bin/dev-base.mjs investigate collect --workspace . --topic meu-caso --output-dir ./saida-externa

# Starter Kit composável (--plan antes de --apply/--update)
node scripts/starter-kit/init.mjs --target /caminho/novo-projeto --modules base,fma,containers,sandbox,validation --git-init --plan

# Investigador multi-diretório de históricos
node bin/eh-inspect.mjs --list-workspaces
node bin/eh-inspect.mjs --workspace /caminho/proj-a --list

# Build e verificação integral
node scripts/build-starter-kit.mjs
node scripts/verify-all.mjs --target .
node --test tests/*/*.test.mjs
```

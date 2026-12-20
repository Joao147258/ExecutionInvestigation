# InvestigationExecute

Ferramenta de investigação multi-diretório e Starter Kit do **Execution History** sob o modelo **Núcleo Único, Duas Entregas**, escrita em Node.js ESM puro (`>=24.0.0`, zero dependências externas).

## Estrutura

- `tools/execution-history/` — núcleo determinístico (coleta, normalização, sanitização, persistência atômica, formato v2.1 com Content Store e verificação).
- `bin/eh-inspect.mjs` — investigador multi-diretório (`--list-workspaces`, `--workspace`, `--project-id`, `--list`, `--inspect`, `--export`, `--output-dir`, `--no-mirror` ativo por padrão).
- `scripts/history/` — CLI de projeto (`cli.mjs`), handler de hook (`on-stop.mjs`) e instalador controlado (`init.mjs` com `--plan`, `--apply`, `--remove`).
- `scripts/build-starter-kit.mjs` — gera `dist/starter-kit/` e `distribution-manifest.json`.
- `scripts/verify-*.mjs` — verificadores somente leitura (`verify-config.mjs`, `verify-distributions.mjs`, `verify-portability.mjs`, `verify-template.mjs`, `verify-integration.mjs`, `verify-all.mjs`).
- `templates/` — templates do Starter Kit (`SETUP.md`, exemplos) e skill portátil `repository-investigation`.
- `lab/docker-sandbox/` — laboratório opcional com Docker Sandboxes (`sbxenv.yaml`).
- `tests/` — suítes `core`, `config`, `inspector`, `integration` e `distribution`.

## Comandos Principais

```bash
# Investigar múltiplos workspaces sem alterá-los
node bin/eh-inspect.mjs --list-workspaces
node bin/eh-inspect.mjs --workspace /caminho/proj-a --workspace /caminho/proj-b --list
node bin/eh-inspect.mjs --workspace /caminho/proj-a --export <id>
# Opcional: redirecionar saída para outra pasta
node bin/eh-inspect.mjs --workspace /caminho/proj-a --export <id> --output-dir ./saida-externa

# Gerar e verificar o Starter Kit e toda a suíte
node scripts/build-starter-kit.mjs
node scripts/verify-all.mjs --target .
node --test tests/*/*.test.mjs
```

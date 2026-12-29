# Feature `tools/starter-kit/`

Feature FMA responsável pela composição, empacotamento, manifestos de distribuição, instalação, migração, ownership (`scaffold` vs `managed`) e rollback do Starter Kit do `ExecutionInvestigation`.

## Submódulos

- `contracts/` — constantes e metadados canônicos (`constants.mjs`).
- `composition/` — parsing e resolução de dependências de módulos (`modules.mjs`).
- `distribution/` — gerador determinístico de `dist/starter-kit/` e leitor de `distribution-manifest.json` (`builder.mjs`).
- `installation/` — ciclo de vida `--plan`, `--apply`, `--update`, `--rollback` e `--remove` (`installer.mjs`).
- `migration/` — normalização e migração de `.dev-base-manifest.json` (`manifest-migrator.mjs`).
- `ownership/` — hashes SHA-256, slugs e snapshots reversíveis (`backup.mjs`).
- `scaffolds/` — templates composáveis (`base/`, `containers/`, `fma/`, `sandbox/`, `legacy/`).
- `skills/` — skills portáteis distribuídas em `.agents/skills/` no projeto consumidor.

## Fronteira FMA

- Consumidores externos (como `bin/dev-base.mjs` e wrappers em `scripts/`) devem importar exclusivamente via `tools/starter-kit/index.mjs`.
- A feature depende apenas de Node.js built-ins (`node:*`) e de `tools/platform/index.mjs`.

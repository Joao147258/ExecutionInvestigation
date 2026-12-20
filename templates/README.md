# `templates/` — Fontes Canônicas de Distribuição

Este diretório contém os templates e skills portáteis empacotados por `scripts/build-starter-kit.mjs` para `dist/starter-kit/`.

## Estrutura
- `templates/skills/`: 8 skills portáteis (`project-bootstrap`, `fma-architecture`, `fma-validation`, `quality-gates`, `test-engineering`, `docker-environment-management`, `repository-investigation`, `execution-history-integration`).
- `templates/starter-kit/modules/`:
  - `base/`: `AGENTS.md`, `README.md`, `.gitignore`, `docs/ARCHITECTURE.md`, `.agents/rules/documentation.md`.
  - `fma/`: `fma.config.json` (com `enforceAppUsesFeatureEntrypoint: true`), `.agents/rules/fma-architecture.md`.
  - `containers/`: `compose.yaml`, `Dockerfile.example` (multi-stage não-root), `.dockerignore`.
  - `sandbox/`: `sbxenv.yaml`, perfis `essential`/`full` e `local.sbxenv.yaml.example`.
- `templates/starter-kit/SETUP.md`, `.agents/hooks.example.json`, `execution-history.config.example.json`.

## Regra de Manutenção
- Nunca edite arquivos diretamente em `dist/starter-kit/`. Altere os templates canônicos aqui e execute `node scripts/build-starter-kit.mjs`.
- Testes: `tests/distribution/`, `tests/integration/starter-kit-composable.test.mjs`.

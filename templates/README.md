# `templates/` — Fontes Canônicas de Distribuição e Laboratórios

Este diretório é organizado por **feature** (nível 1) e por **domínio interno** (nível 2), seguindo a arquitetura FMA:

## Estrutura
- `templates/labs/`: feature de laboratórios configuráveis (`tools/labs/`):
  - `definitions/`: definições públicas `*.lab.json`.
  - `schemas/`: contratos JSON Schema (`lab-template.schema.json`, `commandlocal-profile.schema.json`).
  - `profiles/`: perfis reutilizáveis (`commandlocals/host/`, `commandlocals/sandbox/`, `configurations/`, `validation/`).
- `templates/starter-kit/`: feature de distribuição composável para projetos consumidores (`dist/starter-kit/`):
  - `modules/`: módulos composáveis (`base/`, `fma/`, `containers/`, `sandbox/`).
  - `skills/`: 8 skills portáteis (`project-bootstrap`, `fma-architecture`, `fma-validation`, `quality-gates`, `test-engineering`, `docker-environment-management`, `repository-investigation`, `execution-history-integration`).
  - `SETUP.md`, `.agents/hooks.example.json`, `execution-history.config.example.json`.

## Regra de Manutenção
- Nunca edite arquivos diretamente em `dist/starter-kit/`. Altere os templates canônicos aqui e execute `node scripts/build-starter-kit.mjs`.
- Testes: `tests/distribution/`, `tests/integration/starter-kit-composable.test.mjs`, `tests/labs/`.

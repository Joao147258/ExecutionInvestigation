# ADR-001: Perfil FMA para Ferramenta CLI e Distribuição (`ExecutionInvestigation`)

- **Status:** Aceita
- **Data:** 2026-12-20

## Contexto

O `ExecutionInvestigation` não é uma aplicação web convencional com `apps/<app>/src/`. Ele é uma ferramenta CLI (`bin/dev-base.mjs`, `bin/eh-inspect.mjs`), um conjunto de scripts operacionais e quality gates (`scripts/`), e um distribuidor de capacidades (`tools/` + `templates/` -> `dist/starter-kit/`).

Na revisão inicial, `verify-boundaries.mjs` retornava `NOT_APPLICABLE` no próprio repositório porque procurava apenas `apps/*/src/` ou `tools/features/*`, enquanto `tools/projects/doctor.mjs` importava diretamente `scripts/verify-*.mjs` e `tools/investigation/` importava arquivos internos de `tools/execution-history/`, `tools/machine/` e `tools/projects/`.

## Decisão

Adotar um perfil FMA explícito em `fma.config.json` para o repositório:
- **`app` (composition roots):** `bin/` e `scripts/`.
- **`platform` (transversal):** `tools/platform/` (contendo `fs-safe.mjs`, `cli-args.mjs`, `fma-verifier.mjs`, `config-verifier.mjs`, `quality-checks.mjs`, `index.mjs`).
- **`features`:** `tools/execution-history/`, `tools/machine/`, `tools/projects/`, `tools/investigation/`, `tools/sandbox/`, cada uma expondo um entrypoint público `index.mjs`.

Preservar todos os caminhos profundos existentes em `tools/execution-history/` para manter 100% de retrocompatibilidade com testes e scripts legados, enquanto novos consumidores internos (`bin/`, `tools/investigation/`) passam a importar via `index.mjs`.

## Consequências

- `verify-boundaries.mjs --target .` valida efetivamente o próprio `ExecutionInvestigation` (`PASS` com 77+ arquivos analisados, nunca `NOT_APPLICABLE`).
- `tools/projects/doctor.mjs` não depende mais de `scripts/`.
- `tools/platform/` pode ser distribuído para projetos consumidores sem arrastar features não solicitadas.

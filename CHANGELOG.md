# Changelog

Todas as mudanças relevantes do `InvestigationExecute` são registradas neste arquivo.

## [0.4.0] — 2026-12-20

### Adicionado
- Camada transversal `tools/platform/` (`fs-safe.mjs`, `cli-args.mjs`, `fma-verifier.mjs`, `config-verifier.mjs`, `quality-checks.mjs`, `index.mjs`) e entrypoints públicos `index.mjs` para todas as features em `tools/*/`.
- Manifesto declarativo `fma.config.json` para o próprio `InvestigationExecute` e template `fma.config.json` no módulo `fma` do Starter Kit.
- Verificador FMA baseado em tokenizador léxico e grafo de dependências (`verify-boundaries.mjs`), cobrindo ciclos, `platform -> features`, acesso interno entre features, reexportações de bypass, imports dinâmicos, CommonJS, aliases `tsconfig.json`, `import type`, escape de raiz, imports não resolvidos, exceções documentadas com expiração e bloqueio de falso `PASS` com 0 arquivos.
- 12 Quality Gates (`QG-CFG` a `QG-PUB`) e perfis `--profile fast|full|consumer|release` em `scripts/verify-all.mjs`.
- 7 agentes especializados em `.agents/agents/` e 13 skills (8 portáteis em `templates/skills/` e 5 internas em `.agents/skills/`).
- Documentação Diátaxis completa (`docs/explanation/fma.md`, `docs/how-to/*`, `docs/reference/*`, `docs/adr/*`) e documentação individual (`tools/*/README.md`).
- Workflow de CI `.github/workflows/ci.yml` com actions fixadas em SHA completo e permissões mínimas.

### Corrigido
- Eliminado acoplamento indevido de `tools/projects/doctor.mjs` com `scripts/verify-*.mjs`.
- Corrigida distribuição `dist/starter-kit/` para incluir `tools/platform/` e evitar falha em projetos consumidores sem `execution-history` ou sem Docker.
- Corrigido tratamento de `--topic ..` em `tools/investigation/report.mjs` e validação de `rollbackId` em `scripts/starter-kit/init.mjs` contra path traversal.
- Atualizado `templates/starter-kit/modules/containers/` com `compose.yaml` válido (`docker compose config --quiet`), `Dockerfile.example` multi-stage não-root e `.dockerignore`.

## [0.3.0-native] — 2026-12-20

### Adicionado
- Baseline nativo do motor `Execution History` v2.1, `bin/eh-inspect.mjs`, `bin/dev-base.mjs` (`machine`, `projects`, `investigate`) e Starter Kit composável.

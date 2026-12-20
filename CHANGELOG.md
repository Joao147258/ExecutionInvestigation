# Changelog

Todas as mudanças relevantes do `ExecutionInvestigation` são registradas neste arquivo.

## [0.4.0] — 2026-12-20

### Adicionado
- Camada transversal `tools/platform/` (`fs-safe.mjs`, `cli-args.mjs`, `fma-verifier.mjs`, `config-verifier.mjs`, `quality-checks.mjs`, `index.mjs`) e entrypoints públicos `index.mjs` para todas as features em `tools/*/`.
- Manifesto declarativo `fma.config.json` para o próprio `ExecutionInvestigation` e template `fma.config.json` no módulo `fma` do Starter Kit.
- Verificador FMA baseado em tokenizador léxico e grafo de dependências (`verify-boundaries.mjs`), cobrindo ciclos, `platform -> features`, `platform -> app`, `features -> app`, `app -> feature (internal)` habilitado por padrão, acesso interno entre features, reexportações de bypass, imports dinâmicos, CommonJS, aliases `tsconfig.json`, `import type`, escape de raiz, imports não resolvidos, exceções documentadas com expiração e bloqueio de falso `PASS` com 0 arquivos.
- 14 Quality Gates (`QG-CFG`..`QG-INT`) e perfis `--profile fast|full|consumer|release|sandbox` em `scripts/verify-all.mjs`, incluindo validação explícita de perfis/deliveries inválidos e descoberta dinâmica de suítes de teste.
- Confinamento externo obrigatório (`assertExternalOutputDir`) em `investigate collect` impedindo gravação dentro do workspace investigado.
- Resolução automática de dependências entre módulos no Starter Kit (`fma`, `sandbox` e `execution-history` incluem `validation`) e registro de `packageVersion` + `coreVersion` no `distribution-manifest.json`.
- 8 agentes especializados em `.agents/agents/` (incluindo `homologation-reviewer`) e 13 skills (8 portáteis em `templates/skills/` e 5 internas em `.agents/skills/`).
- Documentação Diátaxis completa (`docs/README.md`, `docs/explanation/*`, `docs/architecture/*`, `docs/tutorials/*`, `docs/how-to/*`, `docs/reference/*`, `docs/validation/validation-strategy.md`, `docs/adr/*`) e documentação individual de todos os componentes.
- Workflow de CI `.github/workflows/ci.yml` com `fetch-depth: 0`, actions fixadas em SHA completo e permissões mínimas.

### Corrigido
- Padronizada a identidade pública para `ExecutionInvestigation` (`execution-investigation` no `package.json`), preservando identificadores históricos de compatibilidade no `execution-history.config.json`.
- Migrados consumidores internos de `scripts/` para o entrypoint público `tools/execution-history/index.mjs`.
- Eliminado acoplamento indevido de `tools/projects/doctor.mjs` com `scripts/verify-*.mjs`.
- Corrigida distribuição `dist/starter-kit/` para incluir `tools/platform/` e evitar falha em projetos consumidores sem `execution-history` ou sem Docker.
- Corrigido tratamento de `--topic ..` em `tools/investigation/report.mjs` e validação de `rollbackId` em `scripts/starter-kit/init.mjs` contra path traversal.
- Atualizado `templates/starter-kit/modules/containers/` com `compose.yaml` válido (`docker compose config --quiet`), `Dockerfile.example` multi-stage não-root e `.dockerignore`.

## [0.3.0-native] — 2026-12-20

### Adicionado
- Baseline nativo do motor `Execution History` v2.1, `bin/eh-inspect.mjs`, `bin/dev-base.mjs` (`machine`, `projects`, `investigate`) e Starter Kit composável.

# Changelog

Todas as mudanças relevantes do `ExecutionInvestigation` são registradas neste arquivo.

## [Não lançado]

### Adicionado
- Controle de cortes por sessão (`--mute` / `--unmute` / `--list-muted` e comandos inline `/corte` / `/retomar` via `PreInvocation` sem chamar LLM) com snapshots imutáveis em `cuts/YYYY/MM/DD/`, exclusão permanente de faixas cortadas (`mutedRanges`) e proteção anti-retomada (`Session Seal Guard` em `SessionStart`).
- Launcher `ambiente` ([bin/ambiente-launcher.mjs](bin/ambiente-launcher.mjs), `tools/launcher/`) com suporte a perfis explícitos (`--profile`, `profiles`), bloqueio de caminhos proibidos (`forbiddenPaths` para caminho exato, descendente, ancestral, symlink e raiz) e documentação de limites Nível 1 vs Nível 2.
- Separação física de registros em `records/ambiente/` via `scripts/ambiente-on-stop.mjs` com validação estrita de `AMBIENTE_ALLOWED_WORKSPACES`.
- Regra mecânica de atualização do `CHANGELOG.md` (`CHANGELOG_NOT_UPDATED`) em `QG-PUB` (`tools/platform/quality-checks.mjs`) e validação de scripts de hooks em `QG-HARN`.

### Alterado
- Removida a propagação global de `EH_MIRROR_DIR` do launcher e a leitura de `EH_ALLOWED_ADDITIONAL_WORKSPACES` no núcleo `tools/execution-history/config.mjs`, isolando consumidores externos de sessões `ambiente`.
- `scripts/verify-all.mjs` agora executa `QG-INT` (`verify-integration.mjs`) também nos perfis `full` e `release` quando `execution-history.config.json` está presente.
- Alinhada a documentação arquitetural (`docs/ARCHITECTURE.md`, `AGENTS.md`, `docs/reference/cli-contracts.md`, `tools/launcher/README.md`) às 6 features declaradas em `fma.config.json` e removidas menções a proposta autoral.

### Corrigido
- Corrigida a derivação de títulos em `tools/execution-history/presentation/naming.mjs` para ignorar prompts de bootstrap de sessão (`ambiente`) e comandos de controle (`/corte`, `/retomar`), remover crases inline e truncar títulos longos em limite de palavra (`80` caracteres com `…`).
- Corrigida a regra `KNOWN_TOKEN_PREFIX` em `tools/execution-history/processing/sanitizer.mjs` para exigir delimitadores de prefixo (`sk-`, `sk_`, `npm_`, `ghp_`, etc.), preservando flags e nomes como `--dangerously-skip-permissions`, `skill-creator`, `skills-directory` e `npm-shrinkwrap.json`, com testes de paridade contra `checkSecurity`.
- Corrigida a correlação de conclusões assíncronas em `SYSTEM_MESSAGE` (`source === 'SYSTEM'`) em `tools/execution-history/processing/normalizer.mjs` e `tools/execution-history/presentation/model.mjs`, tratando duplicatas, conflitos (`CONFLICTING_TASK_COMPLETION`) e códigos ausentes (`MISSING_TASK_EXIT_CODE`) sem deixar tarefas encerradas presas em `RUNNING`.
- Endurecido `scripts/verify-template.mjs` contra acoplamento local no Starter Kit (`LOCAL_COUPLING`, `FORBIDDEN_PATH_PRESENT`, `UNEXPECTED_SYMLINK`), preservando a regra legítima de `~/.ambiente` em `tools/sandbox/manager.mjs`.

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

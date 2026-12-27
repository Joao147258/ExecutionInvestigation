# Changelog

Todas as mudanças relevantes do `ExecutionInvestigation` são registradas neste arquivo.

## [Não lançado]

### Adicionado
- Feature FMA `tools/tree-project/` (Onda 0 — MVP `TP-00`..`TP-03`): contratos estruturais (`contracts/model.mjs`), scanner determinístico (`discovery/scanner.mjs`, `discovery/exclusions.mjs`) com modos `working-tree`, `versioned`, `scoped` e `summary`, classificador físico (`classification/classifier.mjs`), exportadores JSON/Texto/Markdown (`exporters/formatters.mjs`), subcomandos `dev-base tree scan|show|export` em `bin/dev-base.mjs`, registro em `fma.config.json` e suíte `tests/tree-project/tree-project.test.mjs`.
- Revisão arquitetural dos contratos de evolução (`docs/contracts/evolution.contract.json` v1.1 e `docs/contracts/status.current.json`), formalizando o desacoplamento da interface operacional, a fronteira agnóstica planejada `integrations/development-client/` (Onda 8 `W8-D1`..`W8-D7`), protocolo lógico/transporte (JSON/NDJSON), 14 invariantes adicionais, 15 critérios de aceite verificáveis e correções `CT-01`..`CT-10`, registrados na [ADR-006](docs/adr/ADR-006-external-integration-boundary-and-ui-decoupling.md) e em [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- Contrato formal versionado `docs/contracts/evolution.contract.json` materializando a topologia-alvo (12 features FMA), migrações estruturais, invariantes, Ondas 0–9, marcos (`TP-00`..`TP-10`, `DV-00`..`DV-11`, `M0`..`M7`), governança e critérios objetivos de aceite.
- Snapshot formal do estado inicial (baseline) `docs/contracts/status.baseline.json` espelhando `docs/contracts/evolution.contract.json` com inventário observado, estado inicial das ondas/marcos, resultados dos Quality Gates e lacunas de aceite.
- Snapshot do estado atual `docs/contracts/status.current.json` documentando entregas concluídas, capacidades ativas (8 features, 2 integrações, CLIs e Starter Kit) e estado de verificação.
- Registro automático e idempotente de `.lab-context-pointer.md` em `.git/info/exclude` durante o provisionamento de repositórios em `tools/labs/manager.mjs` (`createLab`), evitando arquivos untracked residuais no working tree do laboratório.
- Feature FMA `tools/validation/` (`index.mjs`, `contracts/policy.mjs`, `documentation/inline-validator.mjs`, `documentation/consistency-validator.mjs`, `skills/skill-validator.mjs`, `harness/harness-validator.mjs`, `scripts/script-validator.mjs`, `metaverification/meta-runner.mjs`), política declarativa `validation.policy.json`, wrappers `scripts/verify-inline-docs.mjs`, `scripts/verify-skills.mjs`, `scripts/verify-scripts.mjs`, `scripts/verify-meta.mjs`, novos Quality Gates (`QG-INLINE`, `QG-SKILL`, `QG-SCRIPT`, `QG-META`) em `scripts/verify-all.mjs` (`full`/`release`), cobertura de arquivos `.js` em `QG-CODE`, ação `dev:governance-report` na extensão Docker Desktop / Engineering UI e `docs/adr/ADR-005-artifact-governance-and-validation-feature.md`.
- Evolução v0.3.0 da extensão Docker Desktop e extração da biblioteca compartilhada `integrations/engineering-ui/` (desacoplada do SDK Docker Desktop, com catálogo formal de 29 operações em `CONTRACT_VERSION = '2.0'` (corrigido de 28), Central de Desenvolvimento com baseline e Ondas 0–9, prévia estrutural para TreeProject/Architecture/Execution Pipeline, ajuda contextual inline, modo de pré-visualização independente com `mock-adapter.mjs` e `serve.mjs`, adaptador `docker-desktop-adapter.mjs`, registro em `fma.config.json` e `docs/adr/ADR-004-engineering-ui-and-docker-extension.md`).
- Pré-requisitos de Fase 0 para laboratórios configuráveis v1.1: schema `1.0`/`1.1` em `templates/labs/lab-template.schema.json`, template público `templates/labs/single-repo-development.lab.json`, perfis públicos reutilizáveis (`templates/commandlocals/`, `templates/configurations/`, `templates/validation/`), validação em 3 estados e interpolação tipada (`tools/labs/template-validator.mjs`, `tools/labs/config-resolver.mjs`), resolvedor de perfis (`tools/labs/profile-resolver.mjs`), geração dinâmica de CommandLocals (`tools/labs/command-locals.mjs`), LCP mínimo antecipado (`tools/labs/lcp-minimal.mjs`), checagem de reuso seguro (`evaluateSafeReuse` em `tools/labs/manager.mjs`) e flags `--params-file`, `--lab-state-root`, `--validation-profile` e `--force` em `bin/dev-base.mjs`.
- Evolução v0.2.0 da extensão opcional do Docker Desktop (`integrations/docker-desktop-extension/ui/state.js`, `ui/renderers.js`, `host-bridge.mjs` com 24 ações em allowlist, limite de saída e confirmação obrigatória) e novos contratos em `tools/labs/` (`requirements.mjs`, `comparison.mjs`, `experiments.mjs`, `executions-summary.mjs`) + subcomandos `dev-base lab requirements|compare|executions|experiments`.
- Infraestrutura completa de laboratórios configuráveis: feature FMA `tools/labs/` (`template-validator.mjs`, `config-resolver.mjs`, `agent-adapters.mjs`, `transfer.mjs`, `git-provisioner.mjs`, `context-pack.mjs`, `observability.mjs`, `manager.mjs`), contratos `templates/labs/` (`lab-template.schema.json`, `multi-project-merge.lab.json`), evolução de `tools/sandbox/` (`resolver.mjs`, `daemon.mjs`, `backend.mjs`, `diagnoseSandboxHost`), comandos `dev-base sandbox doctor|status|logs` e `dev-base lab *`, scaffold no Starter Kit (`templates/starter-kit/modules/sandbox/labs/`), extensão opcional do Docker Desktop (`integrations/docker-desktop-extension/`) e guia [docs/how-to/configurable-labs.md](docs/how-to/configurable-labs.md).
- Controle de cortes por sessão (`--mute` / `--unmute` / `--list-muted` e comandos inline `/corte` / `/retomar` via `PreInvocation` sem chamar LLM) com snapshots imutáveis em `cuts/YYYY/MM/DD/`, recorte por seção (`delta` padrão desde o corte/retomada anterior, `--last-turns <N>`, `--since`/`--until` e `--full` via `filterEventsForCutSection`), exclusão permanente de faixas cortadas (`mutedRanges`) e proteção anti-retomada (`Session Seal Guard` em `SessionStart`).
- Launcher `ambiente` ([bin/ambiente-launcher.mjs](bin/ambiente-launcher.mjs), `tools/launcher/`) com suporte a perfis explícitos (`--profile`, `profiles`), bloqueio de caminhos proibidos (`forbiddenPaths` para caminho exato, descendente, ancestral, symlink e raiz) e documentação de limites Nível 1 vs Nível 2.
- Separação física de registros em `records/ambiente/` via `scripts/ambiente-on-stop.mjs` com validação estrita de `AMBIENTE_ALLOWED_WORKSPACES`.
- Regra mecânica de atualização do `CHANGELOG.md` (`CHANGELOG_NOT_UPDATED`) em `QG-PUB` (`tools/platform/quality-checks.mjs`) e validação de scripts de hooks em `QG-HARN`.

### Alterado
- Estendido o confinamento portátil de perfis de laboratório em `integrations/docker-desktop-extension/host-bridge.mjs` para suportar `~/.ambiente/laboratories/` além de `.local/laboratories/`.
- Ajustada a recomendação de política de rede em `tools/sandbox/probe.mjs` para orientar configuração em nível de laboratório (por sandbox/template) em vez de política global.
- Atualizado o perfil de validação `templates/labs/profiles/validation/execution-investigation.profile.json` com o comando `verify-versioning` para alinhamento com as verificações obrigatórias do laboratório.
- Reorganizada a árvore `templates/` por feature (`templates/labs/` e `templates/starter-kit/`) e domínio interno (`definitions/`, `schemas/`, `profiles/commandlocals/{host,sandbox}/`, `profiles/configurations/`, `profiles/validation/` em `labs/`; `modules/` e `skills/` em `starter-kit/`), com atualização de `tools/labs/`, `scripts/build-starter-kit.mjs`, `tools/platform/quality-checks.mjs`, testes e documentação.
- Removida a propagação global de `EH_MIRROR_DIR` do launcher e a leitura de `EH_ALLOWED_ADDITIONAL_WORKSPACES` no núcleo `tools/execution-history/config.mjs`, isolando consumidores externos de sessões `ambiente`.
- `scripts/verify-all.mjs` agora executa `QG-INT` (`verify-integration.mjs`) também nos perfis `full` e `release` quando `execution-history.config.json` está presente.
- Alinhada a documentação arquitetural (`docs/ARCHITECTURE.md`, `AGENTS.md`, `docs/reference/cli-contracts.md`, `tools/launcher/README.md`) às 6 features declaradas em `fma.config.json` e removidas menções a proposta autoral.

### Corrigido
- Corrigido falso positivo em `QG-CONT` (`tools/platform/quality-checks.mjs`) para ignorar arquivos `*.dockerignore` na detecção de `Dockerfile`.
- Adicionado suporte a `readOnlyWorkspaces` (`:ro`) em `tools/sandbox/backend.mjs` e bootstrap seguro de `/workspace` em `tools/labs/manager.mjs` (`createLab`) para provisionamento em microVMs SBX.
- Mapeados agentes de laboratório não nativos do `sbx` (como `antigravity`) para o agente base `shell` em `tools/sandbox/backend.mjs` (`create`) mantendo os metadados do adaptador na camada `tools/labs/`.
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

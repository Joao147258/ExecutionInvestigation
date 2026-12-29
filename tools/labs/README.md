# `tools/labs/` — Provisionamento Genérico de Laboratórios Configuráveis

## 1. Finalidade e Problema Resolvido
Orquestra o planejamento, validação, criação, inspeção, transferência seletiva, provisionamento Git e observabilidade de laboratórios isolados sobre o backend SBX (ou backend simulado em testes), mantendo separação estrita entre templates públicos e parâmetros privados.

## 2. Responsabilidades e Limites
- **Faz:** validar templates tipados (`tools/labs/templates/<unit>/<unit>.lab.json`) e contratos (`tools/labs/contracts/`), resolver precedência (`CLI -> env -> config privada -> XDG`), preparar manifesto efetivo exclusivamente em memória, transferir apenas arquivos da allowlist via stdin com sanitização e bloqueio de symlinks/segredos, orquestrar bootstrap declarativo de runtime (`runtime-bootstrap.mjs`), inspeção unilateral Host -> SBX (`sandbox-inspector.mjs`) e operações Git dentro da sandbox.
- **Nunca faz:** gravar manifesto efetivo com caminhos/parâmetros privados no host, copiar `~/.gemini`/`~/.ambiente`/`~/.agents` inteiros, montar `$HOME` ou `/var/run/docker.sock`, ou executar `git push`.

## 3. Dependências e Contrato Público (`tools/labs/index.mjs`)
- **Dependências FMA:** `tools/platform/index.mjs`, `tools/sandbox/index.mjs`, `tools/execution-history/index.mjs`.
- **Exports principais:** `listLabTemplates`, `loadLabTemplate`, `validateLabTemplate`, `resolveLabPaths`, `buildEffectiveManifest`, `planLab`, `createLab`, `listLabs`, `inspectLab`, `inspectSandboxContext`, `startLab`, `stopLab`, `execInLab`, `openLab`, `getLabLogs`, `getLabProcesses`, `getLabContainers`, `verifyLab`, `removeLab`, `doctorLab`, `detectProjectRuntimes`, `validateRuntimeContract`, `planRuntimeBootstrap`, `executeRuntimeBootstrap`, `getAgentAdapter`, `prepareSelectiveTransfer`, `planGitProvisioning`, `prepareLabContextPack`, `collectLabObservability`, `loadProjectRequirements`, `evaluateRequirementsCoverage`, `buildSanitizedValidationEvidence`, `compareProjectEnvironments`, `validateExperimentRecord`, `saveExperimentRecord`, `listExperiments`, `evaluateComparability`, `listExecutionSummaries`.

## 4. Exemplo Sintético e Validação
```bash
node bin/dev-base.mjs lab templates --target .
node bin/dev-base.mjs lab doctor --target .
node --test tests/labs/labs.test.mjs
```

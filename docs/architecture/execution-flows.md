# Fluxos de Execução Principais

## 1. Coleta de Evidências (`investigate collect`)
1. `bin/dev-base.mjs` valida `--workspace` e `--output-dir`.
2. `collectInvestigationEvidence` lê Git, `runProjectDoctor`, `collectMachineInventory` e ponteiros read-only de sessões em `tools/execution-history/`.
3. `sanitizeValue` redige segredos antes da saída.
4. `writeInvestigationReport` valida `assertExternalOutputDir(workspace, outputDir)` e `validateSafeSlug(topic)` + `assertConfinedPath`.
5. `writeFileAtomic` grava `evidence.json` e `investigation.md` apenas fora do workspace investigado.

## 2. Ciclo de Vida do Starter Kit (`starter-kit/init.mjs`)
1. `--plan`: resolve dependências de módulos (`MODULE_DEPENDENCIES`), valida hashes SHA-256 de `dist/starter-kit/`, classifica `scaffold` vs `managed` e detecta conflitos sem escrever no alvo.
2. `--apply` / `--update`: cria backup prévio em `$XDG_STATE_HOME/dev-base/backups/<slug>/<backupId>/`, aplica `.git/info/exclude` se houver `.git`, copia arquivos autorizados e grava `.dev-base-manifest.json` + `dev-base.config.json`. Em caso de falha parcial, aciona `restoreBackup` automaticamente.
3. `--rollback <id>` / `--remove`: restaura snapshot validado por `validateSafeId` ou remove apenas arquivos `managed`, preservando `scaffold` e históricos centrais.

## 3. Orquestração de Quality Gates (`verify-all.mjs`)
1. Valida `--profile` e `--delivery` (rejeitando valores inválidos com `BLOCKED` e exit `2`).
2. Executa os gates aplicáveis ao perfil (`fast`, `full`, `consumer`, `release`, `sandbox`).
3. Em `full` e `release` (`delivery=all`), descobre dinamicamente todas as suítes `tests/*/*.test.mjs`.
4. Consolida resumo, `optionalToolsNotRun` e status final (`release` reprova qualquer `FAIL`, `BLOCKED` ou `NOT_RUN`).

# ADR-003: Propriedade de Arquivos (`scaffold` vs `managed`) e Migrações no Starter Kit

- **Status:** Aceita
- **Data:** 2026-12-20

## Contexto

Projetos criados pelo Starter Kit precisam receber atualizações determinísticas dos scripts de verificação e do motor `execution-history` sem perder personalizações feitas pelo consumidor em `AGENTS.md`, `README.md`, `fma.config.json`, `compose.yaml` ou `sbxenv.yaml`.

## Decisão

1. **Classificação binária no `distribution-manifest.json` (v2.0):**
   - `scaffold`: criado apenas se não existir (`CREATE_SCAFFOLD`); em `--update` é sempre preservado (`SKIP_EXISTING_SCAFFOLD`); em `--remove` nunca é apagado.
   - `managed`: rastreado por SHA-256 em `.dev-base-manifest.json`; em `--update`, se o hash em disco divergir do registrado, o instalador aborta com `LOCAL_MODIFICATION_DETECTED` (a menos que `--force` seja explicitamente informado).
2. **Backups e Rollback Seguro:**
   - Toda operação destrutiva (`--apply`, `--update`, `--remove`) cria snapshot prévio em `$XDG_STATE_HOME/dev-base/backups/<slug>/<backupId>/`.
   - `rollbackId` é validado por `validateSafeId` contra path traversal, e todos os caminhos de destino passam por `assertConfinedPath`.
3. **Independência de Módulos:**
   - Consumidores que instalam `base,fma,validation` (sem `execution-history` ou `containers`) recebem `tools/platform/*.mjs` e executam `verify-all.mjs --profile consumer` sem dependências ocultas.

## Consequências

- Personalizações do consumidor ficam protegidas por contrato.
- Falhas parciais durante `--apply` ou `--update` acionam rollback automático para o snapshot prévio.

# Guia de Atualização, Rollback e Desinstalação

## Atualização Segura (`--update`)

```bash
node scripts/starter-kit/init.mjs --target /caminho/projeto --plan
node scripts/starter-kit/init.mjs --target /caminho/projeto --update
```

- Arquivos `scaffold` nunca são sobrescritos.
- Arquivos `managed` alterados localmente bloqueiam a atualização com `LOCAL_MODIFICATION_DETECTED`.

## Rollback (`--rollback <backupId>`)

Toda operação `--apply`, `--update` ou `--remove` gera um `backupId` em `$XDG_STATE_HOME/dev-base/backups/<slug>/`:

```bash
node scripts/starter-kit/init.mjs --target /caminho/projeto --rollback <backupId>
```

## Remoção (`--remove`)

Remove apenas arquivos `managed` e os manifestos locais (`.dev-base-manifest.json`, `dev-base.config.json`), preservando `scaffold` e históricos centrais:

```bash
node scripts/starter-kit/init.mjs --target /caminho/projeto --remove
```

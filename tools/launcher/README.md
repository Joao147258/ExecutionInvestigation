# `tools/launcher/` — Launcher e Dispatcher do Ecossistema

Módulo portátil (camada `feature` da FMA) que resolve configuração local, valida o binário `agy` e a raiz configurada (`investigationExecuteRoot`), deduplica diretórios adicionais (`--add-dir`) e encaminha subcomandos determinísticos.

## Interface Pública (`index.mjs`)

- `loadLauncherConfig({ configPath, env, homeDir })`
- `resolveConfigPath({ configPath, env, homeDir })`
- `resolveBinary(binarySpec, { env, homeDir })`
- `parseDispatcherArgs(argv)`
- `buildSessionPlan({ config, extraAgyArgs, includeInstruction, env, homeDir })`
- `buildForwardPlan({ action, forwardArgs, config, nodeExecPath, cwd })`
- `formatSessionSummary(plan)`

## Schema de Configuração (`~/.ambiente/config/launcher.json`)

```json
{
  "schemaVersion": "1.0",
  "investigationExecuteRoot": "/home/<user>/DeveloperLinuxTools/ExecutionInvestigation",
  "privateCliPath": "/home/<user>/.ambiente/bin/ambiente.mjs",
  "agyBinary": "agy",
  "instructionFile": "/home/<user>/.ambiente/config/session-instruction.md",
  "addDirs": [
    "/home/<user>/.ambiente"
  ],
  "referenceFiles": [
    "/home/<user>/.gemini/GEMINI.md"
  ]
}
```

## Precedência do Dispatcher

1. Flags iniciais do launcher (`--config <path>`, `--dry-run`, `--no-instruction`, `--help`/`-h`)
2. Separador `--` para passar argumentos extras diretamente ao `agy`
3. Sem argumentos: abre sessão `agy` na raiz configurada (`investigationExecuteRoot`)
4. `exec <args>` -> `bin/dev-base.mjs`
5. `historico <args>` -> `bin/eh-inspect.mjs`
6. `privado <args>` -> `privateCliPath`
7. Outros tokens -> encaminhamento legado para `privateCliPath`

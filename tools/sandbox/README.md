# `tools/sandbox/` — Gerenciamento de Docker Sandboxes (`sbx`)

## 1. Finalidade e Problema Resolvido
Fornece diagnóstico de pré-requisitos do host (`sbx`, KVM, Docker, Git, Node.js), listagem de perfis declarativos (`essential`, `full`), validação estática de manifestos `sbxenv.yaml` e planejamento via `sbx env plan` — mantendo a execução nativa do núcleo 100% independente do `sbx`.

## 2. Responsabilidades e Limites
- **Faz:** sondar o host em modo somente leitura, validar regras de segurança em `sbxenv.yaml` (`agent` obrigatório, `writableEnvFiles: false`, proibição de mounts sensíveis) e orquestrar `sbx env plan`.
- **Nunca faz:** exigir `sbx` para execução nativa, aprovar comandos no host com `--force` por padrão ou montar credenciais/socket Docker do host.

## 3. Dependências e Contrato Público (`tools/sandbox/index.mjs`)
- **Dependências:** `tools/platform/index.mjs` e built-ins do Node.js.
- **Exports públicos:** `probeSandboxHost`, `diagnoseSandboxHost`, `classifySbxError`, `formatSandboxDoctorHuman`, `resolveSbxExecutable`, `checkDaemonStatus`, `startDaemonDetached`, `stopDaemonIfOwned`, `supportsDaemonDetach`, `getDaemonLogs`, `createSbxBackend`, `createMockSbxBackend`, `listSandboxProfiles`, `planSandbox`, `verifySandboxConfigs`.

## 4. Erros, Limitações e Validação
- Quando `sbx` está ausente e o modo sandbox é solicitado explicitamente, retorna `status: "BLOCKED"` (`SBX_CLI_NOT_INSTALLED`).
```bash
node bin/dev-base.mjs sandbox doctor --human
node bin/dev-base.mjs sandbox status --json
node bin/dev-base.mjs sandbox logs --tail 50 --json
node bin/dev-base.mjs sandbox diagnose --json
node bin/dev-base.mjs sandbox verify --target . --json
node --test tests/sandbox/sandbox.test.mjs
```

# Tutorial: Primeiro Laboratório Isolado (Docker / SBX)

Este tutorial mostra como diagnosticar e planejar uma sandbox isolada opcional usando `sbx` (sem montar `$HOME`, `~/.ssh`, `~/.gemini` ou socket Docker do host).

## Pré-requisitos
- O modo **Native** não exige Docker nem `sbx`.
- Para o modo **SBX**: Linux ou WSL2 com `/dev/kvm` acessível e CLI `sbx` instalada.

## Passos

1. **Diagnostique os pré-requisitos do host:**
   ```bash
   node bin/dev-base.mjs sandbox diagnose --json
   ```
   Se `sbx` ou `/dev/kvm` estiverem ausentes, o comando reportará `status: "BLOCKED"` com o motivo explícito.

2. **Valide os manifestos declarativos estaticamente:**
   ```bash
   node bin/dev-base.mjs sandbox verify --json
   ```

3. **Liste os perfis e planeje o ambiente (`plan`):**
   ```bash
   node bin/dev-base.mjs sandbox profiles --json
   node bin/dev-base.mjs sandbox plan --target . --profile essential --json
   ```
   Ou via shell helper (funciona mesmo sem Node.js no host):
   ```bash
   ./sandbox/scripts/sbx-bootstrap.sh diagnose
   ./sandbox/scripts/sbx-bootstrap.sh plan essential
   ```

4. **Execução real dentro da sandbox:**
   Use `./sandbox/scripts/sbx-bootstrap.sh run essential` para abrir a sessão interativa isolada e rodar `node scripts/verify-all.mjs --target . --profile full` e `node --test tests/*/*.test.mjs` dentro dela.

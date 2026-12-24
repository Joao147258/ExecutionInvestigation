---
name: retomar
description: Retoma o registro da sessao atual no Execution History mantendo excluidos os trechos cortados e respeitando o Session Seal Guard.
disable-model-invocation: true
---

<!-- EH_CMD:RETOMAR -->

# Retomar Registro da Sessão (`/retomar`)

Se o hook `PreInvocation` estiver ativo, este comando é interceptado automaticamente com **0 tokens** antes de chamar o modelo.

Caso o comando chegue até o agente (fallback quando o hook não interceptou):
1. Identifique o `conversationId` atual e, se estiver em sessão `ambiente`, use `--scope ambiente`.
2. Execute imediatamente:
   ```bash
   node scripts/history/cli.mjs --unmute <conversationId> --workspace . [--scope ambiente]
   ```
3. Informe ao usuário se o registro foi retomado ou se foi bloqueado pelo `Session Seal Guard` (`SESSION_SEALED_CANNOT_RESUME` / `NO_ACTIVE_CUT_FOR_CURRENT_SESSION`).

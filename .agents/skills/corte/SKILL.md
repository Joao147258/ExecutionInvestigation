---
name: corte
description: Congela o registro da sessao atual no Execution History, salva snapshot diario em cuts/YYYY/MM/DD/ e inicia faixa de exclusao sem encerrar a conversa.
disable-model-invocation: true
---

<!-- EH_CMD:CORTE -->

# Corte de Registro da Sessão (`/corte`)

Se o hook `PreInvocation` estiver ativo, este comando é interceptado automaticamente com **0 tokens** antes de chamar o modelo.

Caso o comando chegue até o agente (fallback quando o hook não interceptou):
1. Identifique o `conversationId` atual e, se estiver em sessão `ambiente`, use `--scope ambiente`.
2. Execute imediatamente:
   ```bash
   node scripts/history/cli.mjs --mute <conversationId> --workspace . [--scope ambiente] [--seal] [--reason "<motivo>"]
   ```
3. Confirme ao usuário o caminho do snapshot salvo em `cuts/YYYY/MM/DD/`.

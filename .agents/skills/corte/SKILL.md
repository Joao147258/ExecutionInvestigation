---
name: corte
description: Congela o registro da sessao atual no Execution History, salva snapshot diario em cuts/YYYY/MM/DD/ e inicia faixa de exclusao sem encerrar a conversa.
disable-model-invocation: true
---

<!-- EH_CMD:CORTE -->

# Corte de Registro da Sessão (`/corte`)

Se o hook `PreInvocation` estiver ativo, este comando é interceptado automaticamente com **0 tokens** antes de chamar o modelo.

Por padrão, o snapshot do corte captura apenas a **seção atual** desde o corte/retomada anterior (`delta`). Para selecionar explicitamente o recorte:
- `/corte --last-turns <N>` (ou `--ultimos <N>`) — captura apenas os últimos `N` turnos humanos.
- `/corte --since <ISO> [--until <ISO>]` — captura apenas eventos dentro da janela temporal.
- `/corte --full` — força o snapshot integral da sessão (omitindo apenas faixas já cortadas antes).

Caso o comando chegue até o agente (fallback quando o hook não interceptou):
1. Identifique o `conversationId` atual e, se estiver em sessão `ambiente`, use `--scope ambiente`.
2. Execute imediatamente (usando `--last-turns <N>` ou `--since <ISO>` quando o corte for de uma seção específica):
   ```bash
   node scripts/history/cli.mjs --mute <conversationId> --workspace . [--scope ambiente] [--last-turns <N>] [--since <ISO>] [--until <ISO>] [--full] [--seal] [--reason "<motivo>"]
   ```
3. Confirme ao usuário o caminho do snapshot salvo em `cuts/YYYY/MM/DD/`.

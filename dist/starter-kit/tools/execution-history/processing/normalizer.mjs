/**
 * @fileoverview Normalização determinística de eventos do Antigravity CLI para o contrato canônico.
 *
 * Responsabilidade:
 * Transformar entradas JSONL brutas em eventos canônicos com tipo, categoria de evidência,
 * proveniência, correlação FIFO entre chamadas paralelas e resultados, remoção conservadora
 * de sequências ANSI e preservação integral de eventos desconhecidos ou falhos.
 *
 * Fundamento (não suficiência textual):
 * Uma chamada de ferramenta (`TOOL_CALL`/`COMMAND`) não comprova seu resultado; uma
 * solicitação de edição (`FILE_CHANGE_REQUESTED`) não comprova alteração efetiva; uma
 * afirmação do agente (`AGENT_RESPONSE`) não substitui verificação independente.
 *
 * Decisão crítica (fila FIFO de correlação):
 * Uma única mensagem `PLANNER_RESPONSE` no Antigravity CLI pode emitir múltiplas
 * chamadas em `tool_calls[]` (execução paralela), seguidas por múltiplos steps `GENERIC`
 * na mesma ordem. Usar apenas `lastToolCallId` sobrescreveria as chamadas anteriores;
 * uma fila FIFO preserva o pareamento exato 1:1.
 *
 * @see ../../specs/EVIDENCE.md
 * @see ../../adapters/antigravity/parser.mjs
 */

import crypto from 'node:crypto';

const ANSI_ESCAPE_RE = /\x1B\[[0-9;?]*[ -/]*[@-~]/g;

function makeEventId(sessionId, sourceFile, lineNumber, subIndex, nativeType) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify([sessionId, sourceFile, lineNumber, subIndex, nativeType]))
    .digest('hex')
    .slice(0, 24);
}

function stripAnsiConservative(value, stats) {
  if (typeof value !== 'string') return value;
  ANSI_ESCAPE_RE.lastIndex = 0;
  if (!ANSI_ESCAPE_RE.test(value)) return value;
  ANSI_ESCAPE_RE.lastIndex = 0;
  stats.ansiStrippedCount += 1;
  return value.replace(ANSI_ESCAPE_RE, '');
}

/**
 * Normaliza entradas parseadas de uma sessão em eventos canônicos determinísticos.
 *
 * @param {{
 *   parsedResult: { entries: any[], limitations?: string[] },
 *   readResult: { provider?: string, primaryPath: string, integral?: boolean },
 *   sessionId: string,
 *   rootSessionId: string,
 *   providerVersion?: string,
 *   maxEvents?: number
 * }} params
 */
export function normalizeSessionEvents({
  parsedResult,
  readResult,
  sessionId,
  rootSessionId,
  providerVersion = 'unknown',
  maxEvents = 15000,
}) {
  const events = [];
  const limitations = [...(readResult.limitations || []), ...(parsedResult.limitations || [])];
  const provider = readResult.provider || 'antigravity';
  const sourceFile = readResult.primaryPath;
  const transformations = {
    ansiStrippedCount: 0,
    deduplicatedCount: 0,
    unknownEventsPreserved: 0,
  };

  // Fila FIFO para parear chamadas paralelas emitidas em um mesmo PLANNER_RESPONSE.
  const pendingToolQueue = [];
  // Tarefas background iniciadas nesta sessao (`<sessionId>/task-<n>`).
  const startedBackgroundTasks = new Map();
  // Conclusoes ja observadas por `taskId` para detectar duplicatas e conflitos.
  const observedTaskCompletions = new Map();
  let currentTurn = 0;
  let hitEventLimit = false;

  for (const entry of parsedResult.entries) {
    if (events.length >= maxEvents) {
      hitEventLimit = true;
      limitations.push(`EVENT_LIMIT_EXCEEDED:${maxEvents}`);
      break;
    }

    const lineNumber = entry.lineNumber;
    if (!entry.ok || !entry.parsed) {
      transformations.unknownEventsPreserved += 1;
      events.push({
        eventId: makeEventId(sessionId, sourceFile, lineNumber, 0, 'MALFORMED_JSONL'),
        nativeType: 'MALFORMED_JSONL',
        canonicalType: 'UNKNOWN',
        category: 'UNKNOWN',
        provider,
        providerVersion,
        sessionId,
        rootSessionId,
        turn: currentTurn || null,
        timestamp: null,
        observedOrder: events.length,
        provenance: { sourceFile, lineNumber, stepIndex: null },
        payload: { rawLine: entry.rawLine },
        correlationId: null,
        state: 'UNKNOWN',
        limitations: [entry.incomplete ? 'INCOMPLETE_TRAILING_LINE' : 'MALFORMED_JSONL_LINE'],
      });
      continue;
    }

    const parsed = entry.parsed;
    const stepIndex = typeof parsed.step_index === 'number' ? parsed.step_index : null;
    const timestamp = typeof parsed.created_at === 'string' ? parsed.created_at : null;
    const nativeType = typeof parsed.type === 'string' ? parsed.type : 'UNKNOWN_TYPE';
    const lineLimitations = [];

    if (Array.isArray(parsed.truncated_fields) && parsed.truncated_fields.length > 0) {
      const tag = `TRUNCATED_FIELD:line_${lineNumber}:${parsed.truncated_fields.join(',')}`;
      limitations.push(tag);
      lineLimitations.push(tag);
    }

    if (nativeType === 'USER_INPUT') {
      currentTurn += 1;
      events.push({
        eventId: makeEventId(sessionId, sourceFile, lineNumber, 0, nativeType),
        nativeType,
        canonicalType: 'USER_INPUT',
        category: 'USER_REQUEST',
        provider,
        providerVersion,
        sessionId,
        rootSessionId,
        turn: currentTurn,
        timestamp,
        observedOrder: events.length,
        provenance: { sourceFile, lineNumber, stepIndex },
        payload: { content: stripAnsiConservative(parsed.content ?? '', transformations) },
        correlationId: null,
        state: parsed.status || 'DONE',
        limitations: lineLimitations,
      });
      continue;
    }

    if (nativeType === 'PLANNER_RESPONSE') {
      if (typeof parsed.thinking === 'string' && parsed.thinking.length > 0) {
        events.push({
          eventId: makeEventId(sessionId, sourceFile, lineNumber, 0, 'INTERNAL_MESSAGE'),
          nativeType,
          canonicalType: 'INTERNAL_MESSAGE',
          category: 'INTERNAL_MESSAGE',
          provider,
          providerVersion,
          sessionId,
          rootSessionId,
          turn: currentTurn || null,
          timestamp,
          observedOrder: events.length,
          provenance: { sourceFile, lineNumber, stepIndex },
          payload: { thinking: stripAnsiConservative(parsed.thinking, transformations), model: parsed.model ?? null },
          correlationId: null,
          state: parsed.status || 'DONE',
          limitations: lineLimitations,
        });
      }

      if (typeof parsed.content === 'string' && parsed.content.length > 0) {
        events.push({
          eventId: makeEventId(sessionId, sourceFile, lineNumber, 1, 'AGENT_RESPONSE'),
          nativeType,
          canonicalType: 'AGENT_RESPONSE',
          category: 'AGENT_MESSAGE',
          provider,
          providerVersion,
          sessionId,
          rootSessionId,
          turn: currentTurn || null,
          timestamp,
          observedOrder: events.length,
          provenance: { sourceFile, lineNumber, stepIndex },
          payload: { content: stripAnsiConservative(parsed.content, transformations), model: parsed.model ?? null },
          correlationId: null,
          state: parsed.status || 'DONE',
          limitations: lineLimitations,
        });
      }

      if (Array.isArray(parsed.tool_calls)) {
        for (let tcIdx = 0; tcIdx < parsed.tool_calls.length; tcIdx++) {
          if (events.length >= maxEvents) {
            hitEventLimit = true;
            limitations.push(`EVENT_LIMIT_EXCEEDED:${maxEvents}`);
            break;
          }
          const tc = parsed.tool_calls[tcIdx] || {};
          const toolName = typeof tc.name === 'string' ? tc.name : 'unknown_tool';
          const callId =
            typeof tc.id === 'string'
              ? tc.id
              : makeEventId(sessionId, sourceFile, lineNumber, tcIdx + 2, `CALL:${toolName}`);

          let canonicalType = 'TOOL_CALL';
          let category = 'TOOL_CALL';
          if (toolName === 'run_command') {
            canonicalType = 'COMMAND';
            category = 'TOOL_CALL';
          } else if (toolName === 'write_file' || toolName === 'edit_file') {
            canonicalType = 'FILE_CHANGE_REQUESTED';
            category = 'FILE_CHANGE';
          }

          pendingToolQueue.push({ callId, toolName });

          events.push({
            eventId: makeEventId(sessionId, sourceFile, lineNumber, tcIdx + 2, `TOOL:${toolName}`),
            nativeType,
            canonicalType,
            category,
            provider,
            providerVersion,
            sessionId,
            rootSessionId,
            turn: currentTurn || null,
            timestamp,
            observedOrder: events.length,
            provenance: { sourceFile, lineNumber, stepIndex, toolCallIndex: tcIdx },
            payload: { toolCallId: callId, toolName, args: tc.args ?? {} },
            correlationId: callId,
            state: 'REQUESTED',
            limitations: lineLimitations,
          });
        }
      }
      continue;
    }

    if (nativeType === 'GENERIC') {
      const hasExitCode = typeof parsed.exit_code === 'number';
      const explicitCorr = typeof parsed.correlation_id === 'string' ? parsed.correlation_id : null;
      const queued = explicitCorr
        ? { callId: explicitCorr, toolName: parsed.tool_name || null }
        : pendingToolQueue.shift() || null;

      if (hasExitCode || queued) {
        const toolName = queued?.toolName || null;
        let canonicalType = 'TOOL_RESULT';
        let category = 'OPERATIONAL_RESULT';
        if (toolName === 'run_command' || hasExitCode) {
          canonicalType = 'COMMAND_OUTPUT';
          category = 'OPERATIONAL_RESULT';
        } else if (toolName === 'write_file' || toolName === 'edit_file') {
          canonicalType = 'FILE_CHANGE_OBSERVED';
          category = 'FILE_CHANGE_RESULT';
        }

        const rawContent = stripAnsiConservative(parsed.content ?? '', transformations);
        const bgMatch = !hasExitCode && (parsed.status === 'RUNNING' || rawContent.includes('Tool is running as a background task'))
          ? rawContent.match(/Tool is running as a background task with task id:\s*([^\s\r\n]+)/)
          : null;
        const launchedTaskId =
          bgMatch && bgMatch[1].startsWith(`${sessionId}/`)
            ? bgMatch[1]
            : null;
        const cmdEventId = makeEventId(sessionId, sourceFile, lineNumber, 0, nativeType);

        if (launchedTaskId && !startedBackgroundTasks.has(launchedTaskId)) {
          startedBackgroundTasks.set(launchedTaskId, {
            callId: queued?.callId || null,
            commandEventId: cmdEventId,
          });
        }

        events.push({
          eventId: cmdEventId,
          nativeType,
          canonicalType,
          category,
          provider,
          providerVersion,
          sessionId,
          rootSessionId,
          turn: currentTurn || null,
          timestamp,
          observedOrder: events.length,
          provenance: { sourceFile, lineNumber, stepIndex },
          payload: {
            exitCode: hasExitCode ? parsed.exit_code : null,
            content: rawContent,
            toolName,
            ...(launchedTaskId ? { taskId: launchedTaskId } : {}),
          },
          correlationId: queued?.callId || null,
          state: hasExitCode ? (parsed.exit_code === 0 ? 'COMPLETED' : 'FAILED') : (parsed.status || 'DONE'),
          limitations: lineLimitations,
        });

        if (launchedTaskId) {
          events.push({
            eventId: makeEventId(sessionId, sourceFile, lineNumber, 1, 'TASK_STARTED'),
            nativeType,
            canonicalType: 'TASK_STARTED',
            category: 'ASYNC_NOTIFICATION',
            provider,
            providerVersion,
            sessionId,
            rootSessionId,
            turn: currentTurn || null,
            timestamp,
            observedOrder: events.length,
            provenance: { sourceFile, lineNumber, stepIndex },
            payload: {
              taskId: launchedTaskId,
              parentTaskId: sessionId,
              taskStatus: 'RUNNING',
              exitCode: null,
              provenanceKind: 'PROVIDER_BACKGROUND_LAUNCH',
            },
            correlationId: queued?.callId || launchedTaskId,
            state: 'RUNNING',
            limitations: lineLimitations,
          });
        }
      } else {
        transformations.unknownEventsPreserved += 1;
        events.push({
          eventId: makeEventId(sessionId, sourceFile, lineNumber, 0, nativeType),
          nativeType,
          canonicalType: 'UNKNOWN',
          category: 'UNKNOWN',
          provider,
          providerVersion,
          sessionId,
          rootSessionId,
          turn: currentTurn || null,
          timestamp,
          observedOrder: events.length,
          provenance: { sourceFile, lineNumber, stepIndex },
          payload: { raw: parsed },
          correlationId: null,
          state: parsed.status || 'UNKNOWN',
          limitations: ['UNANCHORED_GENERIC_EVENT', ...lineLimitations],
        });
      }
      continue;
    }

    if (nativeType === 'SYSTEM_MESSAGE' && parsed.source === 'SYSTEM' && typeof parsed.content === 'string') {
      const contentStr = stripAnsiConservative(parsed.content, transformations);
      const envMatch = contentStr.match(
        /\[Message\][^\r\n]*\bsender=([^\s\r\n]+)\b[^\r\n]*\bcontent=Task id "([^"]+)" finished with result:/,
      );
      if (envMatch && envMatch[1] === envMatch[2]) {
        const taskId = envMatch[1];
        const started = taskId.startsWith(`${sessionId}/`) ? startedBackgroundTasks.get(taskId) : null;
        if (started) {
          const afterEnvelope = contentStr.slice(envMatch.index + envMatch[0].length);
          const outputMarkerIdx = afterEnvelope.search(/(?:^|\r?\n)Command output:/);
          const headerPart = outputMarkerIdx >= 0 ? afterEnvelope.slice(0, outputMarkerIdx) : afterEnvelope;
          const exitMatch = headerPart.match(/Command exited with code (-?\d+)\./);
          const exitCode = exitMatch ? Number(exitMatch[1]) : null;

          const prev = observedTaskCompletions.get(taskId);
          if (prev && prev.exitCode === exitCode && !prev.conflict) {
            // Duplicata idêntica: preserva apenas evidência sem gerar transição conflitante
            events.push({
              eventId: makeEventId(sessionId, sourceFile, lineNumber, 0, nativeType),
              nativeType,
              canonicalType: 'TASK_STATUS',
              category: 'ASYNC_NOTIFICATION',
              provider,
              providerVersion,
              sessionId,
              rootSessionId,
              turn: currentTurn || null,
              timestamp,
              observedOrder: events.length,
              provenance: { sourceFile, lineNumber, stepIndex },
              payload: {
                taskId,
                parentTaskId: sessionId,
                taskStatus: prev.taskStatus,
                exitCode: prev.exitCode,
                duplicate: true,
                provenanceKind: 'PROVIDER_SYSTEM_MESSAGE',
              },
              correlationId: started.callId || taskId,
              state: prev.taskStatus,
              limitations: lineLimitations,
            });
            continue;
          }

          let canonicalType = 'TASK_STATUS';
          let taskStatus = 'UNKNOWN';
          let finalExitCode = exitCode;
          const eventLimits = [...lineLimitations];

          if (prev && (prev.conflict || prev.exitCode !== exitCode)) {
            observedTaskCompletions.set(taskId, { exitCode: null, taskStatus: 'UNKNOWN', conflict: true });
            const tag = `CONFLICTING_TASK_COMPLETION:${taskId}`;
            limitations.push(tag);
            eventLimits.push(tag);
            finalExitCode = null;
          } else if (exitCode === null) {
            observedTaskCompletions.set(taskId, { exitCode: null, taskStatus: 'UNKNOWN', conflict: false });
            const tag = `MISSING_TASK_EXIT_CODE:${taskId}`;
            limitations.push(tag);
            eventLimits.push(tag);
          } else if (exitCode === 0) {
            canonicalType = 'TASK_COMPLETED';
            taskStatus = 'COMPLETED';
            observedTaskCompletions.set(taskId, { exitCode: 0, taskStatus: 'COMPLETED', conflict: false });
          } else {
            canonicalType = 'TASK_FAILED';
            taskStatus = 'FAILED';
            observedTaskCompletions.set(taskId, { exitCode, taskStatus: 'FAILED', conflict: false });
          }

          events.push({
            eventId: makeEventId(sessionId, sourceFile, lineNumber, 0, nativeType),
            nativeType,
            canonicalType,
            category: 'ASYNC_NOTIFICATION',
            provider,
            providerVersion,
            sessionId,
            rootSessionId,
            turn: currentTurn || null,
            timestamp,
            observedOrder: events.length,
            provenance: { sourceFile, lineNumber, stepIndex },
            payload: {
              taskId,
              parentTaskId: sessionId,
              taskStatus,
              exitCode: finalExitCode,
              provenanceKind: 'PROVIDER_SYSTEM_MESSAGE',
            },
            correlationId: started.callId || taskId,
            state: taskStatus,
            limitations: eventLimits,
          });
          continue;
        }
      }
    }

    if (nativeType === 'GOVERNANCE_EVENT') {
      events.push({
        eventId: makeEventId(sessionId, sourceFile, lineNumber, 0, nativeType),
        nativeType,
        canonicalType: 'VERIFICATION',
        category: 'GOVERNANCE_EVENT',
        provider,
        providerVersion,
        sessionId,
        rootSessionId,
        turn: currentTurn || null,
        timestamp,
        observedOrder: events.length,
        provenance: { sourceFile, lineNumber, stepIndex },
        payload: {
          mechanism: parsed.mechanism ?? null,
          version: parsed.version ?? null,
          result: parsed.result ?? 'UNKNOWN',
        },
        correlationId: parsed.correlation_id ?? null,
        state: parsed.result ?? 'UNKNOWN',
        limitations: lineLimitations,
      });
      continue;
    }

    if (nativeType === 'ASYNC_NOTIFICATION') {
      const authenticated = parsed.envelopeAuth === 'VERIFIED' && typeof parsed.taskId === 'string';
      if (authenticated) {
        const rawStatus = String(parsed.taskStatus || 'UNKNOWN').toUpperCase();
        let canonicalType = 'TASK_STATUS';
        if (rawStatus === 'STARTED' || rawStatus === 'RUNNING') canonicalType = 'TASK_STARTED';
        else if (rawStatus === 'COMPLETED' || rawStatus === 'DONE') canonicalType = 'TASK_COMPLETED';
        else if (rawStatus === 'FAILED' || rawStatus === 'ERROR') canonicalType = 'TASK_FAILED';
        else if (rawStatus === 'CANCELLED' || rawStatus === 'CANCELED') canonicalType = 'TASK_CANCELLED';

        events.push({
          eventId: makeEventId(sessionId, sourceFile, lineNumber, 0, nativeType),
          nativeType,
          canonicalType,
          category: 'ASYNC_NOTIFICATION',
          provider,
          providerVersion,
          sessionId,
          rootSessionId,
          turn: currentTurn || null,
          timestamp,
          observedOrder: events.length,
          provenance: { sourceFile, lineNumber, stepIndex },
          payload: {
            taskId: parsed.taskId,
            parentTaskId: parsed.parentTaskId ?? sessionId,
            taskStatus: rawStatus,
            exitCode: typeof parsed.exitCode === 'number' ? parsed.exitCode : null,
            summary: parsed.summary ?? null,
          },
          correlationId: parsed.taskId,
          state: rawStatus,
          limitations: lineLimitations,
        });
      } else {
        const tag = 'UNAUTHENTICATED_ASYNC_NOTIFICATION';
        limitations.push(tag);
        transformations.unknownEventsPreserved += 1;
        events.push({
          eventId: makeEventId(sessionId, sourceFile, lineNumber, 0, nativeType),
          nativeType,
          canonicalType: 'UNKNOWN',
          category: 'UNKNOWN',
          provider,
          providerVersion,
          sessionId,
          rootSessionId,
          turn: currentTurn || null,
          timestamp,
          observedOrder: events.length,
          provenance: { sourceFile, lineNumber, stepIndex },
          payload: { raw: parsed },
          correlationId: null,
          state: 'UNKNOWN',
          limitations: [tag, ...lineLimitations],
        });
      }
      continue;
    }

    const unknownTag = `UNKNOWN_NATIVE_TYPE:${nativeType}`;
    limitations.push(unknownTag);
    transformations.unknownEventsPreserved += 1;
    events.push({
      eventId: makeEventId(sessionId, sourceFile, lineNumber, 0, nativeType),
      nativeType,
      canonicalType: 'UNKNOWN',
      category: 'UNKNOWN',
      provider,
      providerVersion,
      sessionId,
      rootSessionId,
      turn: currentTurn || null,
      timestamp,
      observedOrder: events.length,
      provenance: { sourceFile, lineNumber, stepIndex },
      payload: { raw: parsed },
      correlationId: null,
      state: parsed.status || 'UNKNOWN',
      limitations: [unknownTag, ...lineLimitations],
    });
  }

  const collectionStatus =
    !readResult.integral ||
    hitEventLimit ||
    limitations.some(
      (l) =>
        l.startsWith('MALFORMED_') ||
        l.startsWith('INCOMPLETE_') ||
        l.startsWith('TRUNCATED_') ||
        l.startsWith('MISSING_CHUNK:') ||
        l.startsWith('LINE_LIMIT_') ||
        l.startsWith('BYTE_LIMIT_'),
    )
      ? 'PARTIAL'
      : 'COMPLETE';

  return {
    events,
    collectionStatus,
    transformations,
    limitations: [...new Set(limitations)],
  };
}

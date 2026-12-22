/**
 * @fileoverview Construção determinística do Modelo de Apresentação (Read Model) v2.1.
 *
 * Responsabilidade:
 * Transformar o registro canônico consolidado e sanitizado em projeções estruturadas
 * para leitura humana e investigação por agentes, sem alterar significado,
 * identidade, proveniência ou ordem canônica dos eventos.
 *
 * Fundamento (§5, §8–§10, §18–§21, v2.1 Armazenamento Único):
 * - Separa dados canônicos de apresentação e eventos de conteúdos.
 * - Correlaciona chamadas e resultados preservando órfãos, não respondidos e ambíguos.
 * - Reduz repetição via tabelas de referência (`S01..`, `F01..`) e Content Store (`C001..`).
 * - Distingue alterações solicitadas, reportadas e verificadas independentemente.
 *
 * @see ./naming.mjs
 * @see ./content-store.mjs
 * @see ../export/markdown.mjs
 * @see ../processing/consolidator.mjs
 */

import path from 'node:path';
import { formatLocalTimestamp } from '../processing/temporal.mjs';
import { buildContentStore } from './content-store.mjs';
import { extractHumanMessageText, resolveConversationTitle } from './naming.mjs';

export const DOCUMENT_FORMAT_VERSION = '2.1';

const VERIFICATION_CMD_RE =
  /\b(?:pnpm\s+run\s+(?:verify|test|check)|npm\s+(?:test|run\s+(?:verify|test|check))|node\s+--test|verify-harness\.mjs|pytest|vitest|jest)\b/i;

function fmtLocal(ts, tz) {
  const res = formatLocalTimestamp(ts, tz);
  return res.valid ? res : { valid: false, localIso: 'unknown', displayTime: 'unknown', displayDateTime: 'unknown' };
}

/**
 * Converte caminho absoluto dentro do workspace em caminho relativo POSIX legível.
 *
 * @param {string|null|undefined} targetPath
 * @param {string|null|undefined} workspaceRoot
 * @returns {string}
 */
export function toDisplayPath(targetPath, workspaceRoot) {
  if (!targetPath || typeof targetPath !== 'string') return 'unknown';
  if (!workspaceRoot || typeof workspaceRoot !== 'string') return targetPath;
  const normRoot = path.resolve(workspaceRoot);
  const normTarget = path.resolve(targetPath);
  const rel = path.relative(normRoot, normTarget);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
    return rel.split(path.sep).join('/');
  }
  if (normTarget === normRoot) return '.';
  return targetPath;
}

function classifyOperation(callEv) {
  const toolName = callEv?.payload?.toolName || '';
  if (toolName === 'read_file') return 'file_read';
  if (toolName === 'write_file') return 'file_change';
  if (toolName === 'edit_file') return 'file_change';
  if (toolName === 'run_command' || callEv.canonicalType === 'COMMAND') {
    const cmd = String(callEv?.payload?.args?.CommandLine || '');
    return VERIFICATION_CMD_RE.test(cmd) ? 'verification' : 'command';
  }
  if (toolName === 'ask_question') return 'human_intervention';
  if (toolName === 'invoke_subagent') return 'delegation';
  return 'other_tool';
}

function describeFileChangeKind(callEv) {
  const toolName = callEv?.payload?.toolName || '';
  if (toolName === 'write_file') {
    if (callEv?.payload?.args?.Append === true) return 'acréscimo (append)';
    if (callEv?.payload?.args?.Overwrite === true) return 'escrita/sobrescrita';
    return 'criação/escrita';
  }
  if (toolName === 'edit_file') return 'edição';
  return 'operação não determinada';
}

function isCallEvent(ev) {
  return ev.canonicalType === 'TOOL_CALL' || ev.canonicalType === 'COMMAND' || ev.canonicalType === 'FILE_CHANGE_REQUESTED';
}

function isResultEvent(ev) {
  return (
    ev.canonicalType === 'TOOL_RESULT' ||
    ev.canonicalType === 'COMMAND_OUTPUT' ||
    ev.canonicalType === 'FILE_CHANGE_OBSERVED'
  );
}

function buildTurnSummaryTitle(turnNumber, humanMessages, operations) {
  if (turnNumber === 0) return 'Eventos sem turno associado';
  const firstMsg = humanMessages[0]?.message || '';
  if (firstMsg) {
    const firstLine = firstMsg.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
    const compact = firstLine.replace(/\s+/g, ' ').trim();
    if (compact.length > 0) {
      return compact.length > 72 ? `${compact.slice(0, 69)}...` : compact;
    }
  }
  if (operations.length > 0) {
    return `${operations.length} operação(ões) registrada(s)`;
  }
  return `Turno ${String(turnNumber).padStart(2, '0')}`;
}

function compactCommandLabel(cmdLine, toolSummary, maxLen = 80) {
  const summary = typeof toolSummary === 'string' ? toolSummary.replace(/\s+/g, ' ').trim() : '';
  if (summary) {
    return summary.length > maxLen ? `${summary.slice(0, maxLen - 3)}...` : summary;
  }
  const single = String(cmdLine ?? '').replace(/\s+/g, ' ').trim();
  if (!single) return 'comando';
  return single.length > maxLen ? `${single.slice(0, maxLen - 3)}...` : single;
}

/**
 * Constrói o Modelo de Apresentação v2.1 a partir dos dados canônicos consolidados.
 *
 * @param {object} doc Dados consolidados, sanitizados e metadados do pipeline.
 * @param {{ thresholdBytes?: number, hashFn?: (input: string) => string }} [options]
 * @returns {object} Modelo de apresentação estruturado e idempotente.
 */
export function buildPresentationModel(doc, options = {}) {
  if (doc && doc.modelVersion === DOCUMENT_FORMAT_VERSION) {
    return doc;
  }

  const tz = doc.timezone || 'America/Sao_Paulo';
  const workspaceRoot = doc.workspaceRoot || null;
  const events = Array.isArray(doc.events) ? doc.events : [];
  const sessions = Array.isArray(doc.sessions) ? doc.sessions : [];
  const sources = doc.sources || { used: [], omitted: [] };
  const states = doc.states || {};
  const redactions = doc.redactions || { totalCount: 0, ruleIds: [] };
  const limitations = Array.isArray(doc.limitations) ? doc.limitations : [];
  const complementaryOutputs = Array.isArray(doc.complementaryOutputs) ? doc.complementaryOutputs : [];
  const transformations = doc.transformations || {
    ansiStrippedCount: 0,
    deduplicatedCount: 0,
    unknownEventsPreserved: 0,
  };

  const contentStore = buildContentStore(events, {
    thresholdBytes: options.thresholdBytes,
    hashFn: options.hashFn,
    displayPathResolver: (p) => (p ? toDisplayPath(p, workspaceRoot) : null),
  });
  const mergedLimitations = [...new Set([...limitations, ...contentStore.limitations])];

  // 1. Resolução de título determinística (caso ainda não fornecida).
  const titleMeta =
    doc.titleMeta ||
    resolveConversationTitle({
      userDefinedTitle: doc.userDefinedTitle || null,
      providerTitle: doc.title || null,
      events,
      rootSessionId: doc.conversationId,
    });

  // 2. Tabelas de referência compartilhadas (Seção 21): S01.. e F01..
  const sessionRefMap = new Map();
  const sessionRefs = [];
  sessions.forEach((s, idx) => {
    const ref = `S${String(idx + 1).padStart(2, '0')}`;
    const entry = {
      ref,
      sessionId: s.sessionId,
      parentId: s.parentId || 'ROOT',
      depth: s.depth ?? 0,
      available: Boolean(s.available),
      eventsCount: Array.isArray(s.events) ? s.events.length : 0,
    };
    sessionRefMap.set(s.sessionId, entry);
    sessionRefs.push(entry);
  });

  const sourceRefMap = new Map();
  const sourceRefs = [];
  const registerSource = (filePath, meta = {}) => {
    const key = filePath || 'unknown';
    if (sourceRefMap.has(key)) return sourceRefMap.get(key);
    const ref = `F${String(sourceRefs.length + 1).padStart(2, '0')}`;
    const entry = {
      ref,
      path: key,
      displayName: path.basename(key),
      kind: meta.kind || 'source',
      sha256: meta.sha256 || null,
      bytes: meta.bytes ?? null,
    };
    sourceRefMap.set(key, entry);
    sourceRefs.push(entry);
    return entry;
  };

  for (const u of sources.used || []) {
    registerSource(u.path, { kind: u.kind, sha256: u.sha256, bytes: u.bytes });
  }
  for (const ev of events) {
    if (ev.provenance?.sourceFile) {
      registerSource(ev.provenance.sourceFile, { kind: 'transcript' });
    }
  }

  // 3. Correlação determinística entre chamadas e resultados (Seção 10).
  const callsByCorr = new Map();
  const resultsByCorr = new Map();
  const ambiguousCorrIds = new Set();

  for (const ev of events) {
    if (ev.correlationId) {
      if (isCallEvent(ev)) {
        const list = callsByCorr.get(ev.correlationId) || [];
        list.push(ev);
        callsByCorr.set(ev.correlationId, list);
        if (list.length > 1) ambiguousCorrIds.add(ev.correlationId);
      } else if (isResultEvent(ev)) {
        const list = resultsByCorr.get(ev.correlationId) || [];
        list.push(ev);
        resultsByCorr.set(ev.correlationId, list);
        if (list.length > 1) ambiguousCorrIds.add(ev.correlationId);
      }
    }
  }

  // 3b. Correlaciona conclusões assíncronas confiáveis com comandos iniciados em background.
  const asyncResolutionByTaskOrCorr = new Map();
  for (const ev of events) {
    if (
      ev.category === 'ASYNC_NOTIFICATION' &&
      (ev.canonicalType === 'TASK_COMPLETED' ||
        ev.canonicalType === 'TASK_FAILED' ||
        (ev.canonicalType === 'TASK_STATUS' && ev.payload?.taskStatus === 'UNKNOWN'))
    ) {
      const taskId = ev.payload?.taskId || null;
      const corrId = ev.correlationId || null;
      if (taskId) asyncResolutionByTaskOrCorr.set(taskId, ev);
      if (corrId) asyncResolutionByTaskOrCorr.set(corrId, ev);
    }
  }

  const consumedResultIds = new Set();
  const operationsByCallEventId = new Map();
  const orphanResults = [];

  for (const ev of events) {
    if (!isCallEvent(ev)) continue;
    const corrId = ev.correlationId || null;
    const isAmbiguous = Boolean(corrId && ambiguousCorrIds.has(corrId));
    const candidates = corrId ? resultsByCorr.get(corrId) || [] : [];
    const matchedResult = !isAmbiguous && candidates.length === 1 ? candidates[0] : null;
    if (matchedResult) {
      consumedResultIds.add(matchedResult.eventId);
    }

    const kind = classifyOperation(ev);
    const args = ev.payload?.args || {};
    const targetPathRaw = args.Path || args.TargetFile || args.File || null;
    const displayPath = targetPathRaw ? toDisplayPath(targetPathRaw, workspaceRoot) : null;

    const callRefs = contentStore.eventContentRefs.get(ev.eventId) || [];
    const resRefs = matchedResult ? contentStore.eventContentRefs.get(matchedResult.eventId) || [] : [];
    const contentRefs = [...callRefs, ...resRefs];

    const asyncEnd =
      matchedResult && matchedResult.state === 'RUNNING'
        ? asyncResolutionByTaskOrCorr.get(matchedResult.payload?.taskId || '') ||
          (corrId ? asyncResolutionByTaskOrCorr.get(corrId) : null)
        : null;

    const effectiveState = asyncEnd
      ? asyncEnd.state || asyncEnd.payload?.taskStatus || 'UNKNOWN'
      : matchedResult
        ? matchedResult.state || 'DONE'
        : isAmbiguous
          ? 'AMBIGUOUS'
          : 'PENDING_OR_UNMATCHED';

    const effectiveExitCode = asyncEnd
      ? asyncEnd.payload?.exitCode ?? null
      : matchedResult?.payload?.exitCode ?? null;

    const opEventIds = matchedResult ? [ev.eventId, matchedResult.eventId] : [ev.eventId];
    if (asyncEnd && !opEventIds.includes(asyncEnd.eventId)) {
      opEventIds.push(asyncEnd.eventId);
    }

    operationsByCallEventId.set(ev.eventId, {
      opId: `op-${ev.eventId}`,
      kind,
      callEvent: ev,
      resultEvent: matchedResult,
      asyncCompletionEvent: asyncEnd || null,
      ambiguous: isAmbiguous,
      unmatched: !matchedResult,
      correlationId: corrId,
      toolName: ev.payload?.toolName || 'unknown',
      displayPath,
      targetPathRaw,
      changeKind: kind === 'file_change' ? describeFileChangeKind(ev) : null,
      requestedOrder: ev.consolidatedOrder,
      completedOrder: asyncEnd?.consolidatedOrder ?? matchedResult?.consolidatedOrder ?? null,
      requestedAt: ev.timestamp,
      completedAt: asyncEnd?.timestamp ?? matchedResult?.timestamp ?? null,
      exitCode: effectiveExitCode,
      resultState: effectiveState,
      eventIds: opEventIds,
      contentRefs,
    });
  }

  for (const ev of events) {
    if (isResultEvent(ev) && !consumedResultIds.has(ev.eventId)) {
      orphanResults.push(ev);
    }
  }

  // 4. Agrupamento por turnos (Seção 9).
  const turnBuckets = new Map();
  for (const ev of events) {
    const tNum = typeof ev.turn === 'number' && ev.turn > 0 ? ev.turn : 0;
    if (!turnBuckets.has(tNum)) turnBuckets.set(tNum, []);
    turnBuckets.get(tNum).push(ev);
  }

  const sortedTurnNumbers = [...turnBuckets.keys()].sort((a, b) => a - b);
  const turns = [];

  for (const tNum of sortedTurnNumbers) {
    const turnEvents = turnBuckets.get(tNum);
    const humanMessages = [];
    const operations = [];
    const agentResponses = [];
    const internalMessages = [];
    const asyncNotifications = [];
    const governanceEvents = [];
    const unknownEvents = [];
    const unanchoredResults = [];
    const turnSessionRefs = new Set();

    let firstTs = null;
    let lastTs = null;

    for (const ev of turnEvents) {
      const sRef = sessionRefMap.get(ev.sessionId)?.ref || ev.sessionId;
      turnSessionRefs.add(sRef);

      const f = fmtLocal(ev.timestamp, tz);
      if (f.valid) {
        if (!firstTs) firstTs = ev.timestamp;
        lastTs = ev.timestamp;
      }

      if (ev.canonicalType === 'USER_INPUT' || ev.category === 'USER_REQUEST') {
        const extracted = extractHumanMessageText(ev.payload?.content ?? '');
        const inlineSafe = contentStore.inlineSafeByEventId.get(ev.eventId) || null;
        const refs = contentStore.eventContentRefs.get(ev.eventId) || [];
        humanMessages.push({
          eventId: ev.eventId,
          order: ev.consolidatedOrder,
          timestamp: ev.timestamp,
          sessionRef: sRef,
          inlineSafe,
          contentRefs: refs,
          ...extracted,
        });
      } else if (isCallEvent(ev)) {
        const op = operationsByCallEventId.get(ev.eventId);
        if (op) operations.push(op);
      } else if (isResultEvent(ev)) {
        if (!consumedResultIds.has(ev.eventId)) {
          unanchoredResults.push(ev);
        }
      } else if (ev.canonicalType === 'AGENT_RESPONSE' || ev.category === 'AGENT_MESSAGE') {
        agentResponses.push(ev);
      } else if (ev.canonicalType === 'INTERNAL_MESSAGE' || ev.category === 'INTERNAL_MESSAGE') {
        internalMessages.push(ev);
      } else if (ev.category === 'ASYNC_NOTIFICATION') {
        asyncNotifications.push(ev);
      } else if (ev.canonicalType === 'VERIFICATION' || ev.category === 'GOVERNANCE_EVENT') {
        governanceEvents.push(ev);
      } else {
        unknownEvents.push(ev);
      }
    }

    const anchorId = `turno-${String(tNum).padStart(2, '0')}`;
    turns.push({
      turnNumber: tNum,
      anchorId,
      summaryTitle: buildTurnSummaryTitle(tNum, humanMessages, operations),
      startedAt: firstTs,
      endedAt: lastTs,
      sessionRefs: [...turnSessionRefs],
      humanMessages,
      operations,
      unanchoredResults,
      agentResponses,
      internalMessages,
      asyncNotifications,
      governanceEvents,
      unknownEvents,
      eventsCount: turnEvents.length,
      eventIds: turnEvents.map((e) => e.eventId),
    });
  }

  // 5. Inventários consolidados (Seção 18) e métricas (Seção 8).
  const filesConsultedMap = new Map();
  const fileChangesList = [];
  const uniqueChangedFiles = new Set();
  const commandsList = [];
  const verificationsList = [];
  const failuresList = [];
  const humanInterventionsList = [];

  for (const t of turns) {
    for (const op of t.operations) {
      const ev = op.callEvent;
      const res = op.resultEvent;
      const isFailure =
        res?.state === 'FAILED' || (typeof op.exitCode === 'number' && op.exitCode !== 0);

      if (op.kind === 'file_read' && op.displayPath) {
        const key = op.displayPath;
        const entry = filesConsultedMap.get(key) || {
          path: key,
          count: 0,
          turnAnchors: new Set(),
          eventIds: [],
        };
        entry.count += 1;
        entry.turnAnchors.add(t.anchorId);
        entry.eventIds.push(...op.eventIds);
        filesConsultedMap.set(key, entry);
      } else if (op.kind === 'file_change') {
        if (op.displayPath) uniqueChangedFiles.add(op.displayPath);
        fileChangesList.push({
          path: op.displayPath || 'unknown',
          changeKind: op.changeKind,
          reported: Boolean(res),
          state: op.resultState,
          independentVerification: 'não disponível',
          turnAnchor: t.anchorId,
          turnNumber: t.turnNumber,
          eventIds: op.eventIds,
          timestamp: ev.timestamp,
        });
      } else if (op.kind === 'command') {
        const cmdText = String(ev.payload?.args?.CommandLine || '');
        commandsList.push({
          command: cmdText,
          label: compactCommandLabel(cmdText, ev.payload?.args?.toolSummary),
          timestamp: ev.timestamp,
          state: op.resultState,
          exitCode: op.exitCode,
          turnAnchor: t.anchorId,
          turnNumber: t.turnNumber,
          eventIds: op.eventIds,
          contentRefs: op.contentRefs || [],
        });
      } else if (op.kind === 'verification') {
        const mechText = String(ev.payload?.args?.CommandLine || ev.payload?.toolName || 'verification');
        verificationsList.push({
          mechanism: mechText,
          label: compactCommandLabel(mechText, ev.payload?.args?.toolSummary),
          timestamp: ev.timestamp,
          state: op.resultState,
          exitCode: op.exitCode,
          turnAnchor: t.anchorId,
          turnNumber: t.turnNumber,
          eventIds: op.eventIds,
          contentRefs: op.contentRefs || [],
        });
      } else if (op.kind === 'human_intervention') {
        const questions = Array.isArray(ev.payload?.args?.questions)
          ? ev.payload.args.questions.map((q) => q.question).filter(Boolean)
          : [];
        humanInterventionsList.push({
          kind: 'ASK_QUESTION',
          summary: questions.join(' | ') || 'Pergunta ao usuário',
          response: res?.payload?.content ? String(res.payload.content).slice(0, 200) : null,
          state: op.resultState,
          turnAnchor: t.anchorId,
          turnNumber: t.turnNumber,
          eventIds: op.eventIds,
        });
      }

      if (isFailure) {
        const rawFailOp =
          op.kind === 'command' || op.kind === 'verification'
            ? compactCommandLabel(ev.payload?.args?.CommandLine, ev.payload?.args?.toolSummary)
            : `${op.toolName}${op.displayPath ? ` (${op.displayPath})` : ''}`;
        failuresList.push({
          operation: rawFailOp,
          result: `exitCode=${op.exitCode ?? 'n/a'} (${op.resultState})`,
          turnAnchor: t.anchorId,
          turnNumber: t.turnNumber,
          timestamp: ev.timestamp,
          eventIds: op.eventIds,
          contentRefs: op.contentRefs || [],
        });
      }
    }

    for (const gov of t.governanceEvents) {
      verificationsList.push({
        mechanism: gov.payload?.mechanism || 'GOVERNANCE_EVENT',
        timestamp: gov.timestamp,
        state: gov.payload?.result || gov.state || 'UNKNOWN',
        exitCode: null,
        turnAnchor: t.anchorId,
        turnNumber: t.turnNumber,
        eventIds: [gov.eventId],
      });
    }
  }

  const filesConsulted = [...filesConsultedMap.values()].map((e) => ({
    ...e,
    turnAnchors: [...e.turnAnchors],
  }));

  const delegatedSessions = sessionRefs.filter((s) => s.depth > 0);
  const allOps = [...operationsByCallEventId.values()];
  const cmdOps = allOps.filter((o) => o.kind === 'command' || o.kind === 'verification');
  const fileReadOps = allOps.filter((o) => o.kind === 'file_read');
  const fileChangeOps = allOps.filter((o) => o.kind === 'file_change');
  const humanTurnCount = turns.filter((t) => t.turnNumber > 0).length;

  const overview = {
    totalEvents: events.length,
    totalCollected: doc.totalCollected ?? events.length,
    totalTurns: humanTurnCount,
    totalSessions: sessions.length,
    humanRequestsCount: events.filter((e) => e.canonicalType === 'USER_INPUT' || e.category === 'USER_REQUEST').length,
    agentResponsesCount: events.filter((e) => e.canonicalType === 'AGENT_RESPONSE' || e.category === 'AGENT_MESSAGE').length,
    fileReadOpsCount: fileReadOps.length,
    uniqueFilesConsultedCount: filesConsulted.length,
    fileChangesRequestedCount: fileChangeOps.length,
    uniqueFilesChangedCount: uniqueChangedFiles.size,
    fileChangesReportedCount: fileChangeOps.filter((o) => Boolean(o.resultEvent)).length,
    fileChangesIndependentlyVerifiedCount: null,
    commandsRequestedCount: cmdOps.length,
    commandsWithResultCount: cmdOps.filter((o) => Boolean(o.resultEvent)).length,
    verificationsCount: verificationsList.length,
    failuresCount: failuresList.length,
    humanInterventionsCount: humanInterventionsList.length,
    delegatedSessionsCount: delegatedSessions.length,
    pendingAsyncTasksCount: Array.isArray(doc.pendingTaskIds) ? doc.pendingTaskIds.length : 0,
    unknownEventsCount: events.filter((e) => e.canonicalType === 'UNKNOWN' || e.category === 'UNKNOWN').length,
    limitationsCount: limitations.length,
  };

  // 6. Evidências detalhadas (Seção 19 / v2.1 com Content Store).
  const detailedEvidences = events.map((ev) => {
    const sRef = sessionRefMap.get(ev.sessionId)?.ref || ev.sessionId;
    const fRef = sourceRefMap.get(ev.provenance?.sourceFile || 'unknown')?.ref || 'F00';
    const compactPayload = contentStore.compactPayloadByEventId.get(ev.eventId) ?? ev.payload;
    const contentRefs = contentStore.eventContentRefs.get(ev.eventId) || [];
    const inlineSafe = contentStore.inlineSafeByEventId.get(ev.eventId) || null;
    return {
      anchorId: `ev-${ev.eventId}`,
      eventId: ev.eventId,
      consolidatedOrder: ev.consolidatedOrder,
      observedOrder: ev.observedOrder ?? null,
      canonicalType: ev.canonicalType,
      nativeType: ev.nativeType || ev.canonicalType,
      category: ev.category,
      sessionRef: sRef,
      sessionId: ev.sessionId,
      turn: ev.turn ?? null,
      timestamp: ev.timestamp,
      state: ev.state || 'UNKNOWN',
      sourceRef: fRef,
      lineNumber: ev.provenance?.lineNumber ?? null,
      stepIndex: ev.provenance?.stepIndex ?? null,
      correlationId: ev.correlationId || null,
      limitations: Array.isArray(ev.limitations) ? ev.limitations : [],
      payload: ev.payload,
      compactPayload,
      contentRefs,
      inlineStrategy: inlineSafe ? 'INLINE_REVERSIBLE' : contentRefs.length > 0 ? 'CONTENT_STORE_REF' : 'INLINE_COMPACT',
    };
  });

  return {
    modelVersion: DOCUMENT_FORMAT_VERSION,
    contentIdentityVersion: contentStore.identityVersion,
    namingVersion: doc.namingVersion || '2.0',
    projectName: doc.projectName,
    projectIdentifier: doc.projectIdentifier,
    projectId: doc.projectId,
    provider: doc.provider,
    providerVersion: doc.providerVersion || 'unknown',
    conversationId: doc.conversationId,
    canonicalRelativePath: doc.canonicalRelativePath || null,
    titleMeta,
    modality: doc.modality || 'bootstrap-canonical',
    timezone: tz,
    workspaceRoot,
    startedAt: doc.startedAt,
    lastActivityAt: doc.lastActivityAt,
    lastDirectHumanActivityAt: doc.lastDirectHumanActivityAt,
    exportedAt: doc.exportedAt,
    clearObserved: Boolean(doc.clearObserved),
    triggerReason: doc.triggerReason || 'manual-or-hook',
    contentHash: doc.contentHash,
    states,
    pendingTaskIds: Array.isArray(doc.pendingTaskIds) ? doc.pendingTaskIds : [],
    redactions,
    transformations,
    limitations: mergedLimitations,
    sourcesUsed: sources.used || [],
    sourcesOmitted: sources.omitted || [],
    complementaryOutputs,
    sessionRefs,
    sourceRefs,
    contentStore,
    contentStats: contentStore.stats,
    contentLimitations: contentStore.limitations,
    overview: {
      ...overview,
      limitationsCount: mergedLimitations.length,
    },
    turns,
    inventories: {
      filesConsulted,
      fileChanges: fileChangesList,
      commands: commandsList,
      verifications: verificationsList,
      failures: failuresList,
      humanInterventions: humanInterventionsList,
      delegatedSessions,
    },
    orphanResultsCount: orphanResults.length,
    ambiguousCorrelationsCount: ambiguousCorrIds.size,
    detailedEvidences,
  };
}

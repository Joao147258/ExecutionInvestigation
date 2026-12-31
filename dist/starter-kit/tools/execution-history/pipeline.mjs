/**
 * @fileoverview Orquestração determinística do pipeline completo do Execution History Bootstrap.
 *
 * Responsabilidade:
 * Integrar validação de configuração, identidade federada, resolução hierárquica,
 * leitura resiliente de fontes (integral/chunks/fallback/complementares), normalização,
 * consolidação temporal, sanitização obrigatória, renderização Markdown canônica e
 * persistência atômica central -> espelho -> registry -> `latest.md`.
 *
 * Fundamento (§31):
 * Nenhuma etapa rotineira depende de modelos de linguagem. O modo `dryRun: true`
 * executa todo o processamento e verificação em memória sem produzir nenhum efeito
 * colateral em disco.
 *
 * @see ./config.mjs
 * @see ./contracts/types.mjs
 * @see ./storage/registry.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  parseJsonlBuffer,
  readComplementaryStepOutput,
  readSessionSources,
  waitForTurnFlush,
} from './adapters/antigravity/index.mjs';
import { ensurePrivateDir, resolveBootstrapConfig, validateBootstrapConfig } from './config.mjs';
import { computeStateDimensions, resolveIdentity, validateSessionId } from './contracts/types.mjs';
import { renderCanonicalMarkdown } from './export/markdown.mjs';
import { resolveRootConversation, resolveSessionHierarchy } from './hierarchy/resolver.mjs';
import { buildTaskGraph } from './hierarchy/task-graph.mjs';
import { buildPresentationModel, DOCUMENT_FORMAT_VERSION } from './presentation/model.mjs';
import { NAMING_VERSION, resolveConversationTitle } from './presentation/naming.mjs';
import { consolidateHierarchyEvents } from './processing/consolidator.mjs';
import { normalizeSessionEvents } from './processing/normalizer.mjs';
import { sanitizeDiagnostic, sanitizeValue } from './processing/sanitizer.mjs';
import { parseTimestamp } from './processing/temporal.mjs';
import { canonicalStringify, sha256Hex, atomicWriteFile } from './storage/atomic.mjs';
import { withLock } from './storage/locks.mjs';
import {
  filterEventsByMutedRanges,
  filterEventsForCutSection,
  getSessionCutState,
  isConversationMutedOrSealed,
  registerActiveSession,
} from './storage/muted-sessions.mjs';
import { persistCanonicalHistory, readRegistryReadOnly } from './storage/registry.mjs';
import {
  filterEventsForSessionSegment,
  getActiveSessionSegment,
  getSegmentByLogicalId,
} from './storage/session-splits.mjs';
import { resolveCanonicalCutRelPath, resolveConfinedPath } from './storage/structure.mjs';

/**
 * Registra diagnóstico sanitizado em `stateDir/diagnostics.jsonl` (apenas em execução real).
 */
export function appendDiagnostic(stateDir, entry, options = {}) {
  try {
    ensurePrivateDir(stateDir);
    const logPath = path.join(stateDir, 'diagnostics.jsonl');
    const nowFn = typeof options.now === 'function' ? options.now : () => new Date();
    const safeEntry = sanitizeValue(
      {
        timestamp: nowFn().toISOString(),
        ...entry,
      },
      { profile: 'internal' },
    ).sanitized;
    fs.appendFileSync(logPath, `${JSON.stringify(safeEntry)}\n`, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Melhor esforço para diagnósticos; não interrompe fluxo principal.
  }
}

function updatePendingQueue(config, { conversationId, pendingTaskIds, reason, now }) {
  const queuePath = path.join(config.stateDir, 'pending-queue.json');
  const nowFn = typeof now === 'function' ? now : () => new Date();
  withLock(config.stateDir, 'pending-queue', () => {
    let queue = { items: [] };
    if (fs.existsSync(queuePath)) {
      try {
        queue = JSON.parse(fs.readFileSync(queuePath, 'utf8'));
        if (!Array.isArray(queue.items)) queue.items = [];
      } catch {
        queue = { items: [] };
      }
    }
    queue.items = queue.items.filter((item) => item.conversationId !== conversationId);
    if (pendingTaskIds.length > 0) {
      queue.items.push({
        conversationId,
        pendingTaskIds,
        reason,
        updatedAt: nowFn().toISOString(),
      });
    }
    atomicWriteFile(queuePath, JSON.stringify(queue, null, 2), 0o600);
  }, { now: () => nowFn().getTime() });
}

/**
 * Executa o pipeline completo do Bootstrap.
 *
 * @param {{
 *   payload: any,
 *   config?: import('./config.mjs').BootstrapConfig,
 *   dryRun?: boolean,
 *   requireTranscriptPath?: boolean,
 *   waitFlushMs?: number,
 *   providerVersion?: string,
 *   triggerReason?: string,
 *   excludeFromLatest?: boolean,
 *   limits?: { maxBytes?: number, maxEvents?: number },
 *   externalVerification?: any,
 *   externalGovernance?: any,
 *   faultInjection?: any,
 *   adapter?: {
 *     readSessionSources?: typeof readSessionSources,
 *     parseJsonlBuffer?: typeof parseJsonlBuffer,
 *     readComplementaryStepOutput?: typeof readComplementaryStepOutput,
 *     waitForTurnFlush?: typeof waitForTurnFlush
 *   },
 *   allowUnreachableWorkspace?: boolean,
 *   now?: () => Date
 * }} params
 */
export function runBootstrapPipeline({
  payload,
  config: customConfig,
  dryRun = false,
  requireTranscriptPath = true,
  waitFlushMs = 0,
  providerVersion = '1.5.32',
  triggerReason = 'hook-stop',
  excludeFromLatest = false,
  ignoreMute = false,
  saveCutSnapshot = false,
  cutNumber = null,
  cutScope = null,
  exactLogicalSegment = false,
  limits = {},
  externalVerification,
  externalGovernance,
  faultInjection = {},
  adapter = {},
  allowUnreachableWorkspace = false,
  now,
}) {
  const nowFn = typeof now === 'function' ? now : () => new Date();
  const providerAdapter = {
    readSessionSources: adapter.readSessionSources || readSessionSources,
    parseJsonlBuffer: adapter.parseJsonlBuffer || parseJsonlBuffer,
    readComplementaryStepOutput: adapter.readComplementaryStepOutput || readComplementaryStepOutput,
    waitForTurnFlush: adapter.waitForTurnFlush || waitForTurnFlush,
  };
  const config = customConfig || resolveBootstrapConfig();
  const cfgValidation = validateBootstrapConfig(config);
  if (!cfgValidation.valid) {
    return {
      ok: false,
      blocked: true,
      dryRun,
      reason: `INVALID_CONFIG:${cfgValidation.errors.join(',')}`,
      limitations: cfgValidation.errors,
    };
  }

  const identity = resolveIdentity({ payload, config, requireTranscriptPath, allowUnreachableWorkspace });
  if (identity.status !== 'CONFIRMED') {
    const states = computeStateDimensions({
      conversationState: 'UNKNOWN',
      turnState: 'UNKNOWN',
      taskState: 'UNKNOWN',
      collectionStatus: 'BLOCKED',
      processingStatus: 'FAILED',
      exportAttempt: 'FAILED',
      persistedVersion: 'ABSENT',
      mirrorStatus: 'FAILED',
      registryStatus: 'STALE',
      latestStatus: 'STALE',
      externalVerification,
      externalGovernance,
    });
    if (!dryRun) {
      appendDiagnostic(config.stateDir, {
        event: 'EXPORT_BLOCKED_IDENTITY',
        status: identity.status,
        conversationId: identity.conversationId,
        limitations: identity.limitations,
      });
    }
    return {
      ok: false,
      blocked: true,
      dryRun,
      reason: `IDENTITY_${identity.status}`,
      identity,
      states,
      limitations: identity.limitations,
    };
  }

  // Espera limitada de flush do turno no hook Stop (nunca usada em dryRun ou sem transcriptPath).
  let turnFlushed = true;
  if (!dryRun && waitFlushMs > 0 && identity.transcriptPath) {
    const flushRes = providerAdapter.waitForTurnFlush({
      transcriptPath: identity.transcriptPath,
      lastUserInput: payload.lastUserInput || null,
      maxWaitMs: waitFlushMs,
    });
    turnFlushed = flushRes.flushed;
  }

  const existingRegistry = readRegistryReadOnly(config.stateDir);
  const effectiveParentIndex = { ...(existingRegistry?.parentIndex || {}) };
  let rootEvidence = 'REGISTRY_PARENT_INDEX';
  let invalidPayloadRoot = false;
  if (payload.rootConversationId !== undefined && payload.rootConversationId !== null) {
    const rootIdCheck = validateSessionId(payload.rootConversationId);
    if (!rootIdCheck.valid || !rootIdCheck.id) {
      invalidPayloadRoot = true;
    } else if (rootIdCheck.id !== identity.conversationId && !effectiveParentIndex[identity.conversationId]) {
      effectiveParentIndex[identity.conversationId] = rootIdCheck.id;
      rootEvidence = 'PAYLOAD_ROOT_CONVERSATION_ID';
    }
  }
  const rootInfo = resolveRootConversation(
    identity.conversationId,
    effectiveParentIndex,
  );
  const rootConversationId = rootInfo.rootId;
  const splitMatch = exactLogicalSegment
    ? (getSegmentByLogicalId(config.stateDir, rootConversationId) ||
       getActiveSessionSegment(config.stateDir, rootConversationId))
    : (getActiveSessionSegment(config.stateDir, rootConversationId) ||
       getSegmentByLogicalId(config.stateDir, rootConversationId));
  const activeSegment = splitMatch?.segment || null;
  const physicalRootId = splitMatch?.physicalConversationId || rootConversationId;
  const effectiveConversationId = activeSegment?.logicalConversationId || rootConversationId;

  if (!dryRun && !saveCutSnapshot) {
    registerActiveSession(config.stateDir, effectiveConversationId, { now: nowFn });
  }

  if (!ignoreMute && !saveCutSnapshot) {
    const muteStatus = isConversationMutedOrSealed(config.stateDir, effectiveConversationId);
    if (muteStatus.muted || muteStatus.sealed) {
      if (!dryRun) {
        appendDiagnostic(config.stateDir, {
          event: 'PIPELINE_SKIPPED_MUTED',
          conversationId: effectiveConversationId,
          status: muteStatus.status,
        });
      }
      return {
        ok: true,
        skipped: true,
        blocked: false,
        dryRun,
        reason: muteStatus.sealed ? 'CONVERSATION_SEALED' : 'CONVERSATION_MUTED',
        identity: { ...identity, conversationId: effectiveConversationId },
        cutState: muteStatus.state,
      };
    }
  }

  const sourceRoot = config.allowedSourceRoots?.[0];

  const allUsedSources = [];
  const allOmittedSources = [];
  const allLimitations = [...identity.limitations];
  if (invalidPayloadRoot) {
    allLimitations.push('INVALID_PAYLOAD_ROOT_CONVERSATION_ID');
  }
  if (rootEvidence === 'PAYLOAD_ROOT_CONVERSATION_ID') {
    identity.evidence.push('PAYLOAD_ROOT_CONVERSATION_ID');
  }
  if (!turnFlushed) {
    allLimitations.push('TURN_RESPONSE_FLUSH_TIMEOUT');
  }
  if (rootInfo.cycleDetected) {
    allLimitations.push('ROOT_RESOLUTION_CYCLE_DETECTED');
  }

  const complementaryOutputs = [];
  let combinedTransformations = {
    ansiStrippedCount: 0,
    deduplicatedCount: 0,
    unknownEventsPreserved: 0,
  };
  let anyPartialCollection = false;
  let allIntegralSources = true;

  const hierarchy = resolveSessionHierarchy({
    rootSessionId: physicalRootId,
    loadSessionEvents: (sessionId) => {
      try {
        const explicitPath =
          sessionId === identity.conversationId ||
          (sessionId === physicalRootId && identity.conversationId === effectiveConversationId)
            ? identity.transcriptPath
            : null;
        const readResult = providerAdapter.readSessionSources({
          providerSourceRoot: sourceRoot,
          sessionId,
          explicitTranscriptPath: explicitPath,
          limits,
        });
        const parsedResult = providerAdapter.parseJsonlBuffer(readResult.buffer);
        const normalized = normalizeSessionEvents({
          parsedResult,
          readResult,
          sessionId,
          rootSessionId: physicalRootId,
          providerVersion,
          maxEvents: limits.maxEvents,
        });

        allUsedSources.push(...readResult.usedSources);
        allOmittedSources.push(...readResult.omittedSources);
        allLimitations.push(...normalized.limitations);
        if (normalized.collectionStatus !== 'COMPLETE') anyPartialCollection = true;
        if (!readResult.integral) allIntegralSources = false;

        combinedTransformations.ansiStrippedCount += normalized.transformations.ansiStrippedCount;
        combinedTransformations.deduplicatedCount += normalized.transformations.deduplicatedCount;
        combinedTransformations.unknownEventsPreserved += normalized.transformations.unknownEventsPreserved;

        // Recupera saídas complementares em steps/<N>/output.txt quando houver campo truncado.
        if (sourceRoot) {
          for (const ev of normalized.events) {
            if (
              ev.limitations?.some((l) => l.startsWith('TRUNCATED_FIELD:')) &&
              typeof ev.provenance?.stepIndex === 'number'
            ) {
              const comp = providerAdapter.readComplementaryStepOutput({
                providerSourceRoot: sourceRoot,
                sessionId,
                stepNumber: ev.provenance.stepIndex,
              });
              if (comp.ok) {
                complementaryOutputs.push({
                  sessionId,
                  stepNumber: ev.provenance.stepIndex,
                  path: comp.path,
                  sha256: comp.sha256,
                  truncated: comp.truncated,
                  content: comp.content,
                });
              }
            }
          }
        }

        return {
          ok: true,
          events: normalized.events,
          limitations: normalized.limitations,
        };
      } catch (err) {
        anyPartialCollection = true;
        allIntegralSources = false;
        return {
          ok: false,
          events: [],
          limitations: [sanitizeDiagnostic(err)],
        };
      }
    },
  });

  allLimitations.push(...hierarchy.limitations);
  const rootLoaded = hierarchy.sessions.find((s) => s.sessionId === physicalRootId);
  if (!rootLoaded || !rootLoaded.available) {
    const errReason = `COLLECTION_ERROR:${rootLoaded?.limitations?.join(',') || 'ROOT_UNREADABLE'}`;
    if (!dryRun) {
      appendDiagnostic(config.stateDir, {
        event: 'COLLECTION_FAILED',
        conversationId: effectiveConversationId,
        error: errReason,
      });
    }
    return {
      ok: false,
      blocked: false,
      dryRun,
      reason: errReason,
      identity: { ...identity, conversationId: effectiveConversationId },
      states: computeStateDimensions({
        conversationState: 'UNKNOWN',
        turnState: 'UNKNOWN',
        taskState: 'UNKNOWN',
        collectionStatus: 'BLOCKED',
        processingStatus: 'FAILED',
        exportAttempt: 'FAILED',
        persistedVersion: 'ABSENT',
        mirrorStatus: 'FAILED',
        externalVerification,
        externalGovernance,
      }),
    };
  }

  const consolidated = consolidateHierarchyEvents({
    rootSessionId: physicalRootId,
    sessions: hierarchy.sessions,
  });

  if (activeSegment) {
    const segFiltered = filterEventsForSessionSegment(consolidated.events, activeSegment);
    consolidated.events = segFiltered.events;
    if (segFiltered.omittedCount > 0) {
      allLimitations.push(`SEGMENT_FILTERED:${activeSegment.segmentNumber}:${segFiltered.omittedCount}`);
    }
    if (consolidated.events.length === 0 && !saveCutSnapshot) {
      return {
        ok: true,
        skipped: true,
        blocked: false,
        dryRun,
        reason: 'NEW_SESSION_AWAITING_FIRST_TURN',
        identity: { ...identity, conversationId: effectiveConversationId },
        segment: activeSegment,
      };
    }

    let segStartedAt = null;
    let segLastActivityAt = null;
    let segLastDirectHumanAt = null;
    for (const ev of consolidated.events) {
      const dt = parseTimestamp(ev.timestamp);
      const ms = dt ? dt.getTime() : null;
      if (ms !== null) {
        if (segStartedAt === null || ms < segStartedAt.ms) segStartedAt = { ms, iso: ev.timestamp };
        if (segLastActivityAt === null || ms > segLastActivityAt.ms) segLastActivityAt = { ms, iso: ev.timestamp };
        if (
          (!ev.sessionId || ev.sessionId === physicalRootId) &&
          (ev.canonicalType === 'USER_INPUT' || ev.category === 'USER_REQUEST')
        ) {
          if (segLastDirectHumanAt === null || ms > segLastDirectHumanAt.ms) {
            segLastDirectHumanAt = { ms, iso: ev.timestamp };
          }
        }
      }
    }
    consolidated.startedAt = segStartedAt?.iso ?? activeSegment.startedAt ?? null;
    consolidated.lastActivityAt = segLastActivityAt?.iso ?? null;
    consolidated.lastDirectHumanActivityAt = segLastDirectHumanAt?.iso ?? null;
    consolidated.totalCollected = consolidated.events.length;
    consolidated.totalExported = consolidated.events.length;
  }

  const cutState = getSessionCutState(config.stateDir, effectiveConversationId);
  if (cutState?.ranges?.length > 0) {
    const filtered = filterEventsByMutedRanges(consolidated.events, cutState.ranges);
    consolidated.events = filtered.events;
    if (filtered.omittedCount > 0) {
      allLimitations.push(`MUTED_RANGES_OMITTED:${filtered.omittedCount}`);
    }
  }

  let cutSectionMeta = null;
  if (saveCutSnapshot) {
    const sectionRes = filterEventsForCutSection(consolidated.events, {
      cutMode: cutScope?.mode || 'delta',
      cutState,
      since: cutScope?.since || null,
      until: cutScope?.until || null,
      lastTurns: cutScope?.lastTurns ?? null,
    });
    consolidated.events = sectionRes.events;
    if (sectionRes.omittedBeforeCount > 0) {
      allLimitations.push(`CUT_SECTION_SCOPED:${sectionRes.effectiveMode}:${sectionRes.omittedBeforeCount}`);
    }
    cutSectionMeta = {
      mode: sectionRes.effectiveMode,
      omittedBeforeCount: sectionRes.omittedBeforeCount,
      anchorAt: sectionRes.anchorAt,
      appliedLastTurns: sectionRes.appliedLastTurns,
    };
  }

  const taskGraph = buildTaskGraph({
    conversationId: effectiveConversationId,
    events: consolidated.events,
    fullyIdle: payload.fullyIdle !== false,
  });

  const blockingLimitations = [
    ...hierarchy.blockingLimitations,
    ...taskGraph.blockingLimitations,
  ];
  if (blockingLimitations.length > 0) {
    if (!dryRun) {
      appendDiagnostic(config.stateDir, {
        event: 'HIERARCHY_OR_TASK_GRAPH_BLOCKED',
        conversationId: effectiveConversationId,
        limitations: blockingLimitations,
      });
    }
    return {
      ok: false,
      blocked: true,
      dryRun,
      reason: 'TASK_GRAPH_BLOCKED',
      identity,
      taskGraph,
      states: computeStateDimensions({
        conversationState: 'BLOCKED',
        turnState: 'FAILED',
        taskState: taskGraph.taskState,
        collectionStatus: anyPartialCollection ? 'PARTIAL' : 'COMPLETE',
        processingStatus: 'FAILED',
        exportAttempt: 'FAILED',
        persistedVersion: 'ABSENT',
        mirrorStatus: 'FAILED',
        externalVerification,
        externalGovernance,
      }),
      limitations: [...new Set([...allLimitations, ...blockingLimitations])],
    };
  }

  if (!consolidated.startedAt) {
    allLimitations.push('UNKNOWN_START_TIMESTAMP');
  }

  // Sanitização obrigatória antes de renderizar ou persistir qualquer artefato.
  let sanitizedEventsRes;
  let sanitizedCompRes;
  let sanitizedIdentityRes;
  let sanitizedLimitationsRes;
  try {
    sanitizedEventsRes = sanitizeValue(consolidated.events, { profile: 'internal' });
    sanitizedCompRes = sanitizeValue(complementaryOutputs, { profile: 'internal' });
    sanitizedIdentityRes = sanitizeValue(
      { ...identity, conversationId: effectiveConversationId },
      { profile: 'internal' },
    );
    sanitizedLimitationsRes = sanitizeValue([...new Set(allLimitations)], {
      profile: 'internal',
    });
  } catch (err) {
    const msg = sanitizeDiagnostic(err);
    if (!dryRun) {
      appendDiagnostic(config.stateDir, {
        event: 'SANITIZER_FAILED',
        conversationId: effectiveConversationId,
        error: msg,
      });
    }
    return {
      ok: false,
      blocked: true,
      dryRun,
      reason: `SANITIZER_ERROR:${msg}`,
      identity,
    };
  }

  const redactions = {
    totalCount:
      sanitizedEventsRes.redactionCount +
      sanitizedCompRes.redactionCount +
      sanitizedIdentityRes.redactionCount +
      sanitizedLimitationsRes.redactionCount,
    ruleIds: [
      ...new Set([
        ...sanitizedEventsRes.ruleIds,
        ...sanitizedCompRes.ruleIds,
        ...sanitizedIdentityRes.ruleIds,
        ...sanitizedLimitationsRes.ruleIds,
      ]),
    ],
  };

  const collectionStatus = anyPartialCollection ? 'PARTIAL' : 'COMPLETE';
  const states = computeStateDimensions({
    conversationState: taskGraph.pendingTaskIds.length > 0 ? 'RUNNING' : 'COMPLETED',
    turnState: turnFlushed ? 'COMPLETED' : 'PARTIAL',
    taskState: taskGraph.taskState,
    collectionStatus,
    processingStatus: 'COMPLETE',
    exportAttempt: dryRun ? 'UNCHANGED' : 'WRITTEN',
    persistedVersion: dryRun ? 'ABSENT' : 'VALID',
    mirrorStatus: !config.mirrorDir ? 'NOT_APPLICABLE' : (dryRun ? 'STALE' : 'SYNCED'),
    registryStatus: dryRun ? 'STALE' : 'VALID',
    latestStatus: dryRun ? 'STALE' : 'VALID',
    externalVerification,
    externalGovernance,
  });

  // Hash determinístico do conteúdo (exclui campos voláteis como exportedAt).
  const deterministicBasis = {
    projectIdentifier: config.projectIdentifier,
    conversationId: effectiveConversationId,
    startedAt: consolidated.startedAt,
    lastActivityAt: consolidated.lastActivityAt,
    lastDirectHumanActivityAt: consolidated.lastDirectHumanActivityAt,
    events: sanitizedEventsRes.sanitized,
    complementaryOutputs: sanitizedCompRes.sanitized,
    sessions: hierarchy.sessions.map((s) => ({
      sessionId: s.sessionId,
      parentId: s.parentId,
      depth: s.depth,
      available: s.available,
    })),
    limitations: sanitizedLimitationsRes.sanitized,
    redactions,
  };
  const contentHash = sha256Hex(canonicalStringify(deterministicBasis));

  const titleMeta = resolveConversationTitle({
    userDefinedTitle: payload.userDefinedTitle || activeSegment?.title || null,
    providerTitle: payload.title || null,
    events: sanitizedEventsRes.sanitized,
    rootSessionId: physicalRootId,
  });

  const presentationModel = buildPresentationModel({
    projectName: config.projectName,
    projectIdentifier: config.projectIdentifier,
    projectId: sanitizedIdentityRes.sanitized.projectId,
    provider: config.provider,
    providerVersion,
    conversationId: effectiveConversationId,
    workspaceRoot: sanitizedIdentityRes.sanitized.canonicalWorkspaceRoot,
    title: payload.title || null,
    titleMeta,
    namingVersion: NAMING_VERSION,
    modality: dryRun ? 'dry-run-preview' : 'bootstrap-canonical',
    timezone: config.timezone,
    startedAt: consolidated.startedAt,
    lastActivityAt: consolidated.lastActivityAt,
    lastDirectHumanActivityAt: consolidated.lastDirectHumanActivityAt,
    exportedAt: new Date().toISOString(),
    clearObserved: Boolean(payload.clearObserved),
    sessions: hierarchy.sessions,
    totalCollected: consolidated.totalCollected,
    events: sanitizedEventsRes.sanitized,
    complementaryOutputs: sanitizedCompRes.sanitized,
    sources: { used: allUsedSources, omitted: allOmittedSources },
    transformations: combinedTransformations,
    limitations: sanitizedLimitationsRes.sanitized,
    redactions,
    pendingTaskIds: taskGraph.pendingTaskIds,
    triggerReason,
    contentHash,
    states,
  });

  const markdownContent = renderCanonicalMarkdown(presentationModel);
  const turnsCount = presentationModel.overview.totalTurns;

  const record = {
    identity: sanitizedIdentityRes.sanitized,
    providerVersion,
    titleMeta,
    turnsCount,
    documentFormatVersion: DOCUMENT_FORMAT_VERSION,
    namingVersion: NAMING_VERSION,
    startedAt: consolidated.startedAt,
    lastActivityAt: consolidated.lastActivityAt,
    lastDirectHumanActivityAt: consolidated.lastDirectHumanActivityAt,
    events: sanitizedEventsRes.sanitized,
    complementaryOutputs: sanitizedCompRes.sanitized,
    sessions: hierarchy.sessions,
    hierarchyEdges: hierarchy.edges,
    pendingTaskIds: taskGraph.pendingTaskIds,
    integralSource: allIntegralSources,
    excludeFromLatest,
    limitations: sanitizedLimitationsRes.sanitized,
    redactions,
    states,
    contentHash,
  };

  if (dryRun) {
    return {
      ok: true,
      blocked: false,
      dryRun: true,
      identity: record.identity,
      states,
      taskGraph,
      redactions,
      limitations: record.limitations,
      contentHash,
      markdownPreview: markdownContent,
    };
  }

  if (saveCutSnapshot) {
    const existingCutPaths = (cutState?.cuts || []).map((c) => c.relativePath).filter(Boolean);
    const effectiveCutNumber = cutNumber || ((cutState?.cutCount || 0) + 1);
    const cutRel = resolveCanonicalCutRelPath({
      directoryKey: config.directoryKey,
      projectIdentifier: config.projectIdentifier,
      conversationId: effectiveConversationId,
      cutAt: nowFn().toISOString(),
      timezone: config.timezone,
      titleSlug: titleMeta.slug,
      cutNumber: effectiveCutNumber,
      existingCutPaths,
    });
    const centralPath = resolveConfinedPath(config.centralDir, cutRel.relativePath);
    atomicWriteFile(centralPath, markdownContent, 0o600);
    let mirrorPath = null;
    if (config.mirrorEnabled && config.mirrorDir) {
      mirrorPath = resolveConfinedPath(config.mirrorDir, cutRel.relativePath);
      atomicWriteFile(mirrorPath, markdownContent, 0o600);
    }
    return {
      ok: true,
      blocked: false,
      dryRun: false,
      cut: {
        cutNumber: cutRel.cutNumber,
        relativePath: cutRel.relativePath,
        centralPath,
        mirrorPath,
        scope: cutSectionMeta,
      },
      identity: record.identity,
      contentHash,
    };
  }

  try {
    const persistence = persistCanonicalHistory({
      config,
      record,
      markdownContent,
      faultInjection,
    });

    updatePendingQueue(config, {
      conversationId: effectiveConversationId,
      pendingTaskIds: taskGraph.pendingTaskIds,
      reason: payload.fullyIdle === false ? 'STOP_BEFORE_FULLY_IDLE' : 'PENDING_SUBTASKS',
      now: nowFn,
    });

    const ok = persistence.exportAttempt === 'WRITTEN' || persistence.exportAttempt === 'UNCHANGED';
    return {
      ok,
      blocked: false,
      dryRun: false,
      reason: persistence.reason || null,
      identity: record.identity,
      states: {
        ...states,
        exportAttempt: persistence.exportAttempt,
        persistedVersion: persistence.persistedVersion,
        mirror: persistence.mirrorStatus,
        registry: persistence.registryStatus,
        latest: persistence.latestStatus,
      },
      persistence,
      taskGraph,
      redactions,
      limitations: record.limitations,
    };
  } catch (err) {
    const msg = sanitizeDiagnostic(err);
    appendDiagnostic(config.stateDir, {
      event: 'PERSISTENCE_FAILED',
      conversationId: effectiveConversationId,
      error: msg,
    });
    return {
      ok: false,
      blocked: msg.includes('IDENTITY_COLLISION_DETECTED'),
      dryRun: false,
      reason: `PERSISTENCE_ERROR:${msg}`,
      identity: record.identity,
      states: computeStateDimensions({
        conversationState: taskGraph.pendingTaskIds.length > 0 ? 'RUNNING' : 'COMPLETED',
        turnState: turnFlushed ? 'COMPLETED' : 'PARTIAL',
        taskState: taskGraph.taskState,
        collectionStatus,
        processingStatus: 'COMPLETE',
        exportAttempt: 'FAILED',
        persistedVersion: msg.includes('BEFORE_') ? 'VALID' : 'ABSENT',
        mirrorStatus: msg.includes('AFTER_CENTRAL_WRITE') ? 'FAILED' : 'STALE',
        externalVerification,
        externalGovernance,
      }),
    };
  }
}

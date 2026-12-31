/**
 * @fileoverview Descoberta direcionada de sessões do projeto no Antigravity CLI.
 *
 * Responsabilidade:
 * Localizar sessões associadas exclusivamente à raiz canônica do projeto a partir
 * de `history.jsonl` e metadados leves de `brain/<id>/`, sem varrer transcripts
 * de projetos estrangeiros.
 *
 * Fundamento:
 * A ausência de uma conversa no registry do Bootstrap não significa que ela não
 * exista no provedor (ex.: conversas anteriores à instalação do hook). A descoberta
 * direcionada permite medir cobertura real e planejar recuperação retroativa.
 *
 * Invariantes:
 * - Nunca lê conteúdo integral de transcripts durante a descoberta.
 * - Filtra entradas de `history.jsonl` apenas quando `realpathSync(workspace)`
 *   corresponde à raiz canônica do projeto.
 * - Não altera nenhum arquivo do provedor nem do registry.
 *
 * @see ../../../specs/IDENTITY-AND-DISCOVERY.md
 */

import fs from 'node:fs';
import path from 'node:path';
import { canonicalProjectId } from '../../config.mjs';
import { isInsideDir, safeRealpath, validateSessionId } from '../../contracts/types.mjs';
import { readMutedSessions } from '../../storage/muted-sessions.mjs';
import { readSessionSplits } from '../../storage/session-splits.mjs';

/**
 * Resolve diretórios internos de uma sessão específica dentro de `providerSourceRoot`,
 * garantindo confinamento e rejeitando IDs inválidos.
 *
 * @param {string} providerSourceRoot Raiz do provedor (ex.: `~/.gemini/antigravity-cli`).
 * @param {string} sessionId Identificador validado da conversa/sessão.
 */
export function resolveSessionDirs(providerSourceRoot, sessionId) {
  const idCheck = validateSessionId(sessionId);
  if (!idCheck.valid || !idCheck.id) {
    throw new Error(`INVALID_SESSION_ID:${idCheck.error}`);
  }
  const realRoot = safeRealpath(providerSourceRoot).real;
  if (!realRoot) {
    throw new Error('PROVIDER_SOURCE_ROOT_UNREACHABLE');
  }
  const brainDir = path.resolve(realRoot, 'brain', idCheck.id);
  if (!isInsideDir(brainDir, realRoot)) {
    throw new Error('SESSION_DIR_OUTSIDE_PROVIDER_ROOT');
  }
  const sysGenDir = path.join(brainDir, '.system_generated');
  const logsDir = path.join(sysGenDir, 'logs');
  const stepsDir = path.join(sysGenDir, 'steps');
  const chunksDir = path.join(logsDir, 'chunks');

  return {
    sessionId: idCheck.id,
    providerSourceRoot: realRoot,
    brainDir,
    logsDir,
    stepsDir,
    chunksDir,
    transcriptFullPath: path.join(logsDir, 'transcript_full.jsonl'),
    transcriptPath: path.join(logsDir, 'transcript.jsonl'),
    chunksFullDir: path.join(chunksDir, 'transcript_full'),
    chunksTruncDir: path.join(chunksDir, 'transcript'),
  };
}

/**
 * Inspeciona metadados leves das fontes disponíveis para uma sessão sem ler seu conteúdo.
 *
 * @param {string} providerSourceRoot
 * @param {string} sessionId
 */
export function inspectSessionSourcesMetadata(providerSourceRoot, sessionId) {
  const dirs = resolveSessionDirs(providerSourceRoot, sessionId);
  const statIfFile = (p) => {
    try {
      const real = fs.realpathSync(p);
      if (!isInsideDir(real, dirs.providerSourceRoot)) return { exists: false, escaped: true };
      const st = fs.statSync(real);
      return st.isFile() ? { exists: true, path: real, size: st.size, mtimeMs: st.mtimeMs } : { exists: false };
    } catch {
      return { exists: false };
    }
  };

  const listChunks = (dir) => {
    try {
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort();
    } catch {
      return [];
    }
  };

  const full = statIfFile(dirs.transcriptFullPath);
  const trunc = statIfFile(dirs.transcriptPath);
  const fullChunks = listChunks(dirs.chunksFullDir);
  const truncChunks = listChunks(dirs.chunksTruncDir);

  return {
    sessionId: dirs.sessionId,
    dirs,
    hasFullTranscript: Boolean(full.exists),
    hasTruncatedTranscript: Boolean(trunc.exists),
    fullChunksCount: fullChunks.length,
    truncChunksCount: truncChunks.length,
    hasAnySource: Boolean(full.exists || trunc.exists || fullChunks.length > 0 || truncChunks.length > 0),
    bestSourceSize: full.size ?? trunc.size ?? 0,
    bestSourceMtimeMs: full.mtimeMs ?? trunc.mtimeMs ?? null,
  };
}

/**
 * Descobre conversas pertencentes ao projeto autorizado via `history.jsonl` e registry existente.
 *
 * @param {{
 *   config: import('../../config.mjs').BootstrapConfig,
 *   registry?: any,
 *   allowUnreachableWorkspace?: boolean
 * }} params
 */
export function discoverProjectConversations({ config, registry = null, allowUnreachableWorkspace = false }) {
  const limitations = [];
  const sourceRoot = config.allowedSourceRoots?.[0];
  if (!sourceRoot) {
    return {
      providerSourceRoot: '',
      historyIndexPresent: false,
      workspaceStatus: 'UNKNOWN',
      unreachableReason: null,
      matchConfidence: 'NONE',
      conversations: [],
      limitations: ['NO_PROVIDER_SOURCE_ROOT'],
    };
  }

  const rootRes = safeRealpath(sourceRoot);
  if (!rootRes.real) {
    return {
      providerSourceRoot: sourceRoot,
      historyIndexPresent: false,
      workspaceStatus: 'UNKNOWN',
      unreachableReason: rootRes.status,
      matchConfidence: 'NONE',
      conversations: [],
      limitations: [`PROVIDER_SOURCE_ROOT_UNREACHABLE:${rootRes.status}`],
    };
  }
  const realRoot = rootRes.real;

  const wsRes = safeRealpath(config.expectedWorkspaceRoot);
  const realWorkspace = wsRes.real;
  const normalizedWorkspace = path.resolve(config.expectedWorkspaceRoot);

  if (!realWorkspace && !allowUnreachableWorkspace) {
    return {
      providerSourceRoot: realRoot,
      historyIndexPresent: false,
      workspaceStatus: 'WORKSPACE_UNREACHABLE',
      unreachableReason: wsRes.status,
      matchConfidence: 'NONE',
      conversations: [],
      limitations: [`WORKSPACE_UNREACHABLE:${wsRes.status}`],
    };
  }

  const workspaceStatus = realWorkspace ? 'AVAILABLE' : 'WORKSPACE_UNREACHABLE';
  const unreachableReason = realWorkspace ? null : wsRes.status;
  const matchConfidence = realWorkspace ? 'CANONICAL_CONFIRMED' : 'HISTORICAL_PATH_TEXTUAL';
  if (!realWorkspace) {
    limitations.push(`WORKSPACE_UNREACHABLE:${wsRes.status}`);
  }

  const historyPath = path.join(realRoot, 'history.jsonl');
  const historyPresent = fs.existsSync(historyPath);
  const byId = new Map();

  if (historyPresent) {
    const raw = fs.readFileSync(historyPath, 'utf8');
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      if (typeof parsed.workspace !== 'string' || typeof parsed.conversationId !== 'string') continue;
      if (realWorkspace) {
        const wpReal = safeRealpath(parsed.workspace).real;
        if (wpReal !== realWorkspace) continue;
      } else {
        // Modo somente leitura para workspace indisponível: correspondência textual normalizada (nunca auto-associa a outro diretório).
        if (path.resolve(parsed.workspace) !== normalizedWorkspace) continue;
      }

      const idCheck = validateSessionId(parsed.conversationId);
      if (!idCheck.valid || !idCheck.id) continue;

      const ts = typeof parsed.timestamp === 'number' ? parsed.timestamp : null;
      const existing = byId.get(idCheck.id) || {
        conversationId: idCheck.id,
        promptCount: 0,
        firstPromptTs: ts,
        lastPromptTs: ts,
      };
      existing.promptCount += 1;
      if (ts !== null) {
        if (existing.firstPromptTs === null || ts < existing.firstPromptTs) existing.firstPromptTs = ts;
        if (existing.lastPromptTs === null || ts > existing.lastPromptTs) existing.lastPromptTs = ts;
      }
      byId.set(idCheck.id, existing);
    }
  } else {
    limitations.push('HISTORY_JSONL_NOT_FOUND');
  }

  // Inclui conversas já presentes no registry (ex.: sessões não-interativas sem entrada em history.jsonl)
  for (const convId of Object.keys(registry?.conversations || {})) {
    if (!byId.has(convId)) {
      byId.set(convId, {
        conversationId: convId,
        promptCount: 0,
        firstPromptTs: null,
        lastPromptTs: null,
      });
    }
  }

  const mutedStore = config?.stateDir ? readMutedSessions(config.stateDir) : { sessions: {} };
  const splitsStore = config?.stateDir ? readSessionSplits(config.stateDir) : { physicalConversations: {} };
  const logicalToSplit = new Map();
  for (const [physicalId, entry] of Object.entries(splitsStore.physicalConversations || {})) {
    if (!entry || !Array.isArray(entry.segments)) continue;
    for (const seg of entry.segments) {
      if (!seg?.logicalConversationId) continue;
      logicalToSplit.set(seg.logicalConversationId, {
        physicalConversationId: physicalId,
        segment: seg,
        isActive: entry.activeLogicalId === seg.logicalConversationId,
      });
    }
    if (byId.has(physicalId) && entry.activeLogicalId && !byId.has(entry.activeLogicalId)) {
      const activeSeg = entry.segments.find((s) => s.logicalConversationId === entry.activeLogicalId);
      if (activeSeg) {
        let activeMeta = null;
        try {
          activeMeta = inspectSessionSourcesMetadata(realRoot, physicalId);
        } catch {
          activeMeta = null;
        }
        const segStartedMs = activeSeg.startedAt ? Date.parse(activeSeg.startedAt) : NaN;
        const hasNewActivity =
          activeMeta?.hasAnySource &&
          (!Number.isFinite(segStartedMs) ||
            (activeMeta.bestSourceMtimeMs && activeMeta.bestSourceMtimeMs > segStartedMs + 1000));
        if (hasNewActivity) {
          byId.set(entry.activeLogicalId, {
            conversationId: entry.activeLogicalId,
            promptCount: 0,
            firstPromptTs: Number.isFinite(segStartedMs) ? segStartedMs : null,
            lastPromptTs: activeMeta.bestSourceMtimeMs || null,
          });
        }
      }
    }
  }

  const conversations = [];
  for (const item of byId.values()) {
    const splitInfo = logicalToSplit.get(item.conversationId) || null;
    const sourceId = splitInfo?.physicalConversationId || item.conversationId;
    let meta;
    try {
      meta = inspectSessionSourcesMetadata(realRoot, sourceId);
    } catch {
      meta = { hasAnySource: false, hasFullTranscript: false, bestSourceMtimeMs: null };
    }

    const regEntry = registry?.conversations?.[item.conversationId] || null;
    const cutEntry = mutedStore.sessions?.[item.conversationId] || null;
    const isSealed = Boolean(cutEntry?.sealed || cutEntry?.status === 'SEALED');
    const isMuted = Boolean(!isSealed && cutEntry?.status === 'MUTED');

    const endedMs = splitInfo?.segment?.endedAt ? Date.parse(splitInfo.segment.endedAt) : NaN;
    const effectiveSourceMtimeMs =
      meta.bestSourceMtimeMs && Number.isFinite(endedMs)
        ? Math.min(meta.bestSourceMtimeMs, endedMs)
        : meta.bestSourceMtimeMs;

    let status = 'UNEXPORTED';
    if (isSealed) {
      status = 'SEALED';
    } else if (isMuted) {
      status = 'MUTED';
    } else if (!meta.hasAnySource) {
      status = regEntry ? 'MISSING_SOURCE' : 'MISSING_SOURCE';
    } else if (!regEntry) {
      status = 'UNEXPORTED';
    } else if (regEntry.collectionStatus === 'PARTIAL') {
      status = 'PARTIAL';
    } else if (
      effectiveSourceMtimeMs &&
      regEntry.lastExportedAt &&
      effectiveSourceMtimeMs > Date.parse(regEntry.lastExportedAt) + 1000
    ) {
      status = 'OUTDATED';
    } else {
      status = 'EXPORTED';
    }

    conversations.push({
      ...item,
      ...(splitInfo
        ? {
            physicalConversationId: splitInfo.physicalConversationId,
            segmentNumber: splitInfo.segment.segmentNumber,
          }
        : {}),
      hasAnySource: meta.hasAnySource,
      hasFullTranscript: meta.hasFullTranscript,
      bestSourceSize: meta.bestSourceSize || 0,
      muted: isMuted || isSealed,
      sealed: isSealed,
      cutCount: cutEntry?.cutCount || 0,
      status,
    });
  }

  conversations.sort((a, b) => (b.lastPromptTs || 0) - (a.lastPromptTs || 0));

  return {
    providerSourceRoot: realRoot,
    historyIndexPresent: historyPresent,
    workspaceStatus,
    unreachableReason,
    matchConfidence,
    conversations,
    limitations,
  };
}

/**
 * Lista workspaces registrados em `history.jsonl` em modo estritamente somente leitura.
 * Uso exclusivo do investigador multi-diretório (`bin/eh-inspect.mjs`), nunca do Starter Kit.
 *
 * @param {{ providerSourceRoot: string }} params
 */
export function listRegisteredWorkspaces({ providerSourceRoot }) {
  const rootRes = safeRealpath(providerSourceRoot);
  if (!rootRes.real) {
    return {
      ok: false,
      providerSourceRoot,
      historyIndexPresent: false,
      workspaces: [],
      limitations: [`PROVIDER_SOURCE_ROOT_UNREACHABLE:${rootRes.status}`],
    };
  }

  const historyPath = path.join(rootRes.real, 'history.jsonl');
  if (!fs.existsSync(historyPath)) {
    return {
      ok: true,
      providerSourceRoot: rootRes.real,
      historyIndexPresent: false,
      workspaces: [],
      limitations: ['HISTORY_JSONL_NOT_FOUND'],
    };
  }

  const groups = new Map();
  const lines = fs.readFileSync(historyPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim()) continue;
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof parsed.workspace !== 'string' || typeof parsed.conversationId !== 'string') continue;
    const idCheck = validateSessionId(parsed.conversationId);
    if (!idCheck.valid || !idCheck.id) continue;

    const normalized = path.resolve(parsed.workspace);
    const wsCheck = safeRealpath(normalized);
    const key = wsCheck.real || `UNREACHABLE:${normalized}`;
    const existing = groups.get(key) || {
      workspacePath: wsCheck.real || normalized,
      canonicalWorkspaceRoot: wsCheck.real || null,
      projectId: canonicalProjectId(wsCheck.real || normalized).projectId,
      workspaceStatus: wsCheck.real ? 'AVAILABLE' : 'WORKSPACE_UNREACHABLE',
      unreachableReason: wsCheck.real ? null : wsCheck.status,
      matchConfidence: wsCheck.real ? 'CANONICAL_CONFIRMED' : 'HISTORICAL_PATH_TEXTUAL',
      conversationIds: new Set(),
      lastActivityTs: null,
    };

    existing.conversationIds.add(idCheck.id);
    const ts = typeof parsed.timestamp === 'number' ? parsed.timestamp : null;
    if (ts !== null && (existing.lastActivityTs === null || ts > existing.lastActivityTs)) {
      existing.lastActivityTs = ts;
    }
    groups.set(key, existing);
  }

  const workspaces = [...groups.values()]
    .map((w) => ({
      workspacePath: w.workspacePath,
      canonicalWorkspaceRoot: w.canonicalWorkspaceRoot,
      projectId: w.projectId,
      workspaceStatus: w.workspaceStatus,
      unreachableReason: w.unreachableReason,
      matchConfidence: w.matchConfidence,
      conversationCount: w.conversationIds.size,
      lastActivityTs: w.lastActivityTs,
    }))
    .sort((a, b) => (b.lastActivityTs || 0) - (a.lastActivityTs || 0));

  return {
    ok: true,
    providerSourceRoot: rootRes.real,
    historyIndexPresent: true,
    workspaces,
    limitations: [],
  };
}

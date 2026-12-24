/**
 * @fileoverview Controle atômico de cortes, faixas de exclusão e proteção anti-retomada (Session Seal Guard).
 *
 * Responsabilidade:
 * Persistir em `stateDir/muted-sessions.json` o estado de cortes por `conversationId`,
 * garantindo:
 * - Imutabilidade dos snapshots de corte em `cuts/YYYY/MM/DD/`;
 * - Exclusão permanente de trechos cortados ao retomar (`ranges`);
 * - Selagem automática de sessões anteriores cortadas/encerradas quando uma nova
 *   sessão inicia (`registerActiveSession`), impedindo retomada acidental.
 */

import fs from 'node:fs';
import path from 'node:path';
import { ensurePrivateDir } from '../config.mjs';
import { validateSessionId } from '../contracts/types.mjs';
import { sanitizeValue } from '../processing/sanitizer.mjs';
import { atomicWriteFile } from './atomic.mjs';
import { withLock } from './locks.mjs';

const MUTED_SESSIONS_FILE = 'muted-sessions.json';
const LOCK_NAME = 'muted-sessions';

function emptyStore() {
  return {
    schemaVersion: '1.0',
    lastActiveConversationId: null,
    sessions: {},
  };
}

function readStoreRaw(stateDir) {
  const filePath = path.join(stateDir, MUTED_SESSIONS_FILE);
  if (!fs.existsSync(filePath)) return emptyStore();
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || typeof parsed.sessions !== 'object') {
      return emptyStore();
    }
    return {
      schemaVersion: '1.0',
      lastActiveConversationId:
        typeof parsed.lastActiveConversationId === 'string' ? parsed.lastActiveConversationId : null,
      sessions: { ...parsed.sessions },
    };
  } catch {
    return emptyStore();
  }
}

function writeStoreRaw(stateDir, data) {
  ensurePrivateDir(stateDir);
  const filePath = path.join(stateDir, MUTED_SESSIONS_FILE);
  atomicWriteFile(filePath, `${JSON.stringify(data, null, 2)}\n`, 0o600);
}

function sanitizeReason(reason) {
  if (typeof reason !== 'string') return null;
  const trimmed = reason.trim();
  if (!trimmed) return null;
  return sanitizeValue(trimmed, { profile: 'internal' }).sanitized;
}

function ensureSessionEntry(store, conversationId) {
  const existing = store.sessions[conversationId];
  if (existing && typeof existing === 'object') {
    return {
      status: existing.status || 'ACTIVE',
      cutCount: Number(existing.cutCount) || 0,
      sealed: Boolean(existing.sealed),
      sealedAt: existing.sealedAt || null,
      sealedReason: existing.sealedReason || null,
      sealedByConversationId: existing.sealedByConversationId || null,
      cuts: Array.isArray(existing.cuts) ? existing.cuts : [],
      ranges: Array.isArray(existing.ranges) ? existing.ranges : [],
    };
  }
  return {
    status: 'ACTIVE',
    cutCount: 0,
    sealed: false,
    sealedAt: null,
    sealedReason: null,
    sealedByConversationId: null,
    cuts: [],
    ranges: [],
  };
}

/**
 * Lê o estado de sessões cortadas em modo estritamente somente leitura.
 *
 * @param {string} stateDir
 */
export function readMutedSessions(stateDir) {
  return readStoreRaw(stateDir);
}

/**
 * Retorna o estado de corte de uma conversa específica (somente leitura).
 *
 * @param {string} stateDir
 * @param {string} conversationId
 */
export function getSessionCutState(stateDir, conversationId) {
  if (!conversationId) return null;
  const store = readStoreRaw(stateDir);
  return store.sessions[conversationId] || null;
}

/**
 * Verifica se uma conversa está cortada (`MUTED`) ou selada (`SEALED`).
 *
 * @param {string} stateDir
 * @param {string} conversationId
 */
export function isConversationMutedOrSealed(stateDir, conversationId) {
  const state = getSessionCutState(stateDir, conversationId);
  if (!state) {
    return { muted: false, sealed: false, status: 'ACTIVE', state: null };
  }
  const sealed = Boolean(state.sealed || state.status === 'SEALED');
  const muted = Boolean(sealed || state.status === 'MUTED');
  return {
    muted,
    sealed,
    status: sealed ? 'SEALED' : (state.status || 'ACTIVE'),
    state,
  };
}

/**
 * Registra a sessão ativa atual e sela automaticamente a sessão anterior caso
 * ela estivesse cortada (`MUTED`), impedindo retomada acidental em sessão nova.
 *
 * @param {string} stateDir
 * @param {string} conversationId
 * @param {{ now?: () => Date }} [options]
 */
export function registerActiveSession(stateDir, conversationId, options = {}) {
  const idCheck = validateSessionId(conversationId);
  if (!idCheck.valid || !idCheck.id) {
    return { ok: false, reason: 'INVALID_CONVERSATION_ID', sealedPreviousId: null };
  }
  const cleanId = idCheck.id;
  const nowFn = typeof options.now === 'function' ? options.now : () => new Date();

  ensurePrivateDir(stateDir);
  return withLock(
    stateDir,
    LOCK_NAME,
    () => {
      const store = readStoreRaw(stateDir);
      const prevId = store.lastActiveConversationId;
      let sealedPreviousId = null;
      let changed = false;

      if (prevId && prevId !== cleanId) {
        const prevEntry = store.sessions[prevId];
        const hasOpenRange = Array.isArray(prevEntry?.ranges) && prevEntry.ranges.some((r) => !r.endAt);
        if (prevEntry && (prevEntry.status === 'MUTED' || hasOpenRange) && !prevEntry.sealed) {
          const nowIso = nowFn().toISOString();
          store.sessions[prevId] = {
            ...ensureSessionEntry(store, prevId),
            status: 'SEALED',
            sealed: true,
            sealedAt: nowIso,
            sealedReason: 'NEW_SESSION_STARTED',
            sealedByConversationId: cleanId,
          };
          sealedPreviousId = prevId;
          changed = true;
        }
      }

      if (store.lastActiveConversationId !== cleanId) {
        store.lastActiveConversationId = cleanId;
        changed = true;
      }

      if (changed) {
        writeStoreRaw(stateDir, store);
      }

      return { ok: true, conversationId: cleanId, sealedPreviousId };
    },
    { now: () => nowFn().getTime() },
  );
}

/**
 * Marca uma conversa como cortada (`MUTED` ou `SEALED`), registra o caminho
 * do snapshot de corte e abre uma faixa de exclusão permanente.
 *
 * @param {string} stateDir
 * @param {string} conversationId
 * @param {{ reason?: string|null, seal?: boolean, cutRelativePath?: string|null, now?: () => Date }} [options]
 */
export function muteConversation(stateDir, conversationId, options = {}) {
  const idCheck = validateSessionId(conversationId);
  if (!idCheck.valid || !idCheck.id) {
    return { ok: false, blocked: true, reason: 'INVALID_CONVERSATION_ID' };
  }
  const cleanId = idCheck.id;
  const nowFn = typeof options.now === 'function' ? options.now : () => new Date();
  const safeReason = sanitizeReason(options.reason);
  const seal = Boolean(options.seal);
  const cutRelativePath = typeof options.cutRelativePath === 'string' && options.cutRelativePath.trim()
    ? options.cutRelativePath.trim()
    : null;

  ensurePrivateDir(stateDir);
  return withLock(
    stateDir,
    LOCK_NAME,
    () => {
      const store = readStoreRaw(stateDir);
      const nowIso = nowFn().toISOString();
      const entry = ensureSessionEntry(store, cleanId);

      entry.cutCount += 1;
      if (cutRelativePath) {
        entry.cuts.push({
          cutNumber: entry.cutCount,
          createdAt: nowIso,
          relativePath: cutRelativePath,
          reason: safeReason,
        });
      }

      const hasOpenRange = entry.ranges.some((r) => !r.endAt);
      if (!hasOpenRange) {
        entry.ranges.push({
          startAt: nowIso,
          endAt: null,
          reason: safeReason,
        });
      }

      if (seal || entry.sealed) {
        entry.status = 'SEALED';
        entry.sealed = true;
        if (!entry.sealedAt) entry.sealedAt = nowIso;
        if (!entry.sealedReason) entry.sealedReason = 'EXPLICIT_SEAL';
      } else {
        entry.status = 'MUTED';
      }

      store.sessions[cleanId] = entry;
      store.lastActiveConversationId = cleanId;
      writeStoreRaw(stateDir, store);

      return { ok: true, blocked: false, conversationId: cleanId, session: entry };
    },
    { now: () => nowFn().getTime() },
  );
}

/**
 * Retoma o registro de uma conversa cortada, fechando a faixa de exclusão aberta.
 * Bloqueia retomada se a sessão não tiver corte ativo ou se estiver selada (`SEALED`)
 * sem `forceSealed: true`.
 *
 * @param {string} stateDir
 * @param {string} conversationId
 * @param {{ forceSealed?: boolean, now?: () => Date }} [options]
 */
export function unmuteConversation(stateDir, conversationId, options = {}) {
  const idCheck = validateSessionId(conversationId);
  if (!idCheck.valid || !idCheck.id) {
    return { ok: false, blocked: true, reason: 'INVALID_CONVERSATION_ID' };
  }
  const cleanId = idCheck.id;
  const nowFn = typeof options.now === 'function' ? options.now : () => new Date();
  const forceSealed = Boolean(options.forceSealed);

  ensurePrivateDir(stateDir);
  return withLock(
    stateDir,
    LOCK_NAME,
    () => {
      const store = readStoreRaw(stateDir);
      const existing = store.sessions[cleanId];
      if (!existing) {
        return {
          ok: false,
          blocked: true,
          reason: 'NO_ACTIVE_CUT_FOR_CURRENT_SESSION',
          conversationId: cleanId,
        };
      }

      const entry = ensureSessionEntry(store, cleanId);
      if (entry.sealed && !forceSealed) {
        return {
          ok: false,
          blocked: true,
          reason: 'SESSION_SEALED_CANNOT_RESUME',
          conversationId: cleanId,
          sealedAt: entry.sealedAt,
          sealedReason: entry.sealedReason,
          sealedByConversationId: entry.sealedByConversationId,
        };
      }

      const hasOpenRange = entry.ranges.some((r) => !r.endAt);
      if (entry.status !== 'MUTED' && !hasOpenRange && !(entry.sealed && forceSealed)) {
        return {
          ok: false,
          blocked: true,
          reason: 'NO_ACTIVE_CUT_FOR_CURRENT_SESSION',
          conversationId: cleanId,
        };
      }

      const nowIso = nowFn().toISOString();
      entry.ranges = entry.ranges.map((r) => (r.endAt ? r : { ...r, endAt: nowIso }));
      entry.status = 'ACTIVE';
      if (forceSealed) {
        entry.sealed = false;
        entry.sealedAt = null;
        entry.sealedReason = null;
        entry.sealedByConversationId = null;
      }

      store.sessions[cleanId] = entry;
      writeStoreRaw(stateDir, store);
      return { ok: true, blocked: false, conversationId: cleanId, session: entry };
    },
    { now: () => nowFn().getTime() },
  );
}

function parseEventTimestampMs(ev) {
  const rawTs = ev?.timestamp ?? ev?.createdAt ?? ev?.ts ?? null;
  return typeof rawTs === 'number' ? rawTs : (rawTs ? Date.parse(String(rawTs)) : NaN);
}

function isUserTurnEvent(ev) {
  return (
    ev?.canonicalType === 'USER_INPUT' ||
    ev?.category === 'USER_REQUEST' ||
    ev?.type === 'USER_MESSAGE' ||
    ev?.source === 'HUMAN' ||
    ev?.role === 'user' ||
    ev?.kind === 'user'
  );
}

/**
 * Filtra eventos que ocorreram dentro de faixas de corte fechadas (`[startAt, endAt]`).
 *
 * @param {any[]} events
 * @param {Array<{ startAt: string, endAt: string|null }>} ranges
 */
export function filterEventsByMutedRanges(events, ranges) {
  if (!Array.isArray(events) || !Array.isArray(ranges) || ranges.length === 0) {
    return { events: Array.isArray(events) ? events : [], omittedCount: 0 };
  }

  const parsedRanges = ranges
    .filter((r) => r && r.startAt && r.endAt)
    .map((r) => ({ start: Date.parse(r.startAt), end: Date.parse(r.endAt) }))
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end >= r.start);

  if (parsedRanges.length === 0) {
    return { events, omittedCount: 0 };
  }

  const kept = [];
  let omittedCount = 0;
  for (const ev of events) {
    const tsMs = parseEventTimestampMs(ev);
    if (Number.isFinite(tsMs) && parsedRanges.some((r) => tsMs >= r.start && tsMs <= r.end)) {
      omittedCount += 1;
    } else {
      kept.push(ev);
    }
  }
  return { events: kept, omittedCount };
}

/**
 * Filtra eventos para compor o snapshot de uma seção de corte (`delta`, `last-turns`, `range` ou `full`).
 *
 * @param {any[]} events
 * @param {{
 *   cutMode?: 'delta'|'full',
 *   cutState?: { cuts?: Array<{ createdAt?: string }>, ranges?: Array<{ endAt?: string|null }> }|null,
 *   since?: string|null,
 *   until?: string|null,
 *   lastTurns?: number|null
 * }} [options]
 */
export function filterEventsForCutSection(events, options = {}) {
  const list = Array.isArray(events) ? events : [];
  const lastTurns = Number.isInteger(options.lastTurns) && options.lastTurns >= 1 ? options.lastTurns : null;

  if (lastTurns !== null) {
    let seenTurns = 0;
    let startIdx = 0;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (isUserTurnEvent(list[i])) {
        seenTurns += 1;
        if (seenTurns === lastTurns) {
          startIdx = i;
          break;
        }
      }
    }
    const kept = seenTurns > 0 ? list.slice(startIdx) : list;
    return {
      events: kept,
      omittedBeforeCount: list.length - kept.length,
      effectiveMode: 'last-turns',
      anchorAt: null,
      appliedLastTurns: lastTurns,
    };
  }

  const sinceMs = options.since ? Date.parse(String(options.since)) : NaN;
  const untilMs = options.until ? Date.parse(String(options.until)) : NaN;
  if (Number.isFinite(sinceMs) || Number.isFinite(untilMs)) {
    const kept = list.filter((ev) => {
      const tsMs = parseEventTimestampMs(ev);
      if (!Number.isFinite(tsMs)) return false;
      if (Number.isFinite(sinceMs) && tsMs < sinceMs) return false;
      if (Number.isFinite(untilMs) && tsMs > untilMs) return false;
      return true;
    });
    return {
      events: kept,
      omittedBeforeCount: list.length - kept.length,
      effectiveMode: 'range',
      anchorAt: Number.isFinite(sinceMs) ? new Date(sinceMs).toISOString() : null,
      appliedLastTurns: null,
    };
  }

  if (options.cutMode === 'full') {
    return {
      events: list,
      omittedBeforeCount: 0,
      effectiveMode: 'full',
      anchorAt: null,
      appliedLastTurns: null,
    };
  }

  // Modo padrão `delta`: ancora no corte/retomada anterior mais recente, se existir.
  let anchorMs = NaN;
  let anchorAt = null;
  const candidates = [];
  for (const r of options.cutState?.ranges || []) {
    if (r?.endAt) candidates.push(r.endAt);
  }
  for (const c of options.cutState?.cuts || []) {
    if (c?.createdAt) candidates.push(c.createdAt);
  }
  for (const raw of candidates) {
    const ms = Date.parse(String(raw));
    if (Number.isFinite(ms) && (!Number.isFinite(anchorMs) || ms > anchorMs)) {
      anchorMs = ms;
      anchorAt = new Date(ms).toISOString();
    }
  }

  if (!Number.isFinite(anchorMs)) {
    return {
      events: list,
      omittedBeforeCount: 0,
      effectiveMode: 'delta',
      anchorAt: null,
      appliedLastTurns: null,
    };
  }

  const kept = list.filter((ev) => {
    const tsMs = parseEventTimestampMs(ev);
    return Number.isFinite(tsMs) && tsMs >= anchorMs;
  });

  return {
    events: kept,
    omittedBeforeCount: list.length - kept.length,
    effectiveMode: 'delta',
    anchorAt,
    appliedLastTurns: null,
  };
}

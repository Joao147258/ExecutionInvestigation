/**
 * @fileoverview Store atômico e filtragem de segmentos lógicos de sessão (`/novase`).
 *
 * Responsabilidade:
 * Persistir em `stateDir/session-splits.json` (permissão `0o600`, lock exclusivo
 * `session-splits`, escrita atômica) a divisão lógica de uma conversa física
 * em múltiplos segmentos sequenciais `[startedAt, endedAt)`, permitindo que
 * `/novase` encerre o segmento anterior e inicie um novo arquivo canônico sem
 * abrir nova aba no CLI.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensurePrivateDir } from '../config.mjs';
import { validateSessionId } from '../contracts/types.mjs';
import { extractHumanMessageText } from '../presentation/naming.mjs';
import { sanitizeValue } from '../processing/sanitizer.mjs';
import { parseTimestamp } from '../processing/temporal.mjs';
import { atomicWriteFile } from './atomic.mjs';
import { withLock } from './locks.mjs';

const SESSION_SPLITS_FILE = 'session-splits.json';
const LOCK_NAME = 'session-splits';

export const NOVASE_COMMAND_MARKER = '<!-- EH_CMD:novase -->';

function emptyStore() {
  return {
    schemaVersion: '1.0',
    physicalConversations: {},
  };
}

function readStoreRaw(stateDir) {
  if (!stateDir) return emptyStore();
  const filePath = path.join(stateDir, SESSION_SPLITS_FILE);
  if (!fs.existsSync(filePath)) return emptyStore();
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || typeof parsed.physicalConversations !== 'object') {
      return emptyStore();
    }
    return {
      schemaVersion: '1.0',
      physicalConversations: { ...parsed.physicalConversations },
    };
  } catch {
    return emptyStore();
  }
}

function writeStoreRaw(stateDir, data) {
  ensurePrivateDir(stateDir);
  const filePath = path.join(stateDir, SESSION_SPLITS_FILE);
  atomicWriteFile(filePath, `${JSON.stringify(data, null, 2)}\n`, 0o600);
}

function sanitizeOptionalTitle(title) {
  if (typeof title !== 'string') return null;
  const trimmed = title.trim();
  if (!trimmed) return null;
  return sanitizeValue(trimmed, { profile: 'internal' }).sanitized;
}

/**
 * Analisa se uma entrada humana corresponde ao comando inline `/novase [título]`.
 *
 * @param {string|null|undefined} rawText Texto bruto da entrada do usuário.
 * @returns {{ matched: boolean, title: string|null }} Resultado do parsing.
 */
export function parseNovaseCommand(rawText) {
  if (typeof rawText !== 'string') {
    return { matched: false, title: null };
  }
  const trimmed = rawText.trim();
  const match = trimmed.match(/^\/novase(?:\s+(.*))?$/i);
  if (!match) {
    return { matched: false, title: null };
  }
  const rawTitle = typeof match[1] === 'string' ? match[1].trim() : '';
  return {
    matched: true,
    title: rawTitle.length > 0 ? rawTitle : null,
  };
}

/**
 * Lê o store `session-splits.json` em modo estritamente somente leitura.
 *
 * @param {string} stateDir Diretório de estado do projeto.
 * @returns {{ schemaVersion: string, physicalConversations: Record<string, any> }} Estado atual de divisões.
 */
export function readSessionSplits(stateDir) {
  return readStoreRaw(stateDir);
}

/**
 * Retorna o segmento lógico ativo para uma conversa física, se houver divisão registrada.
 *
 * @param {string} stateDir Diretório de estado do projeto.
 * @param {string} physicalConversationId Identificador da conversa física no provedor.
 * @returns {{ physicalConversationId: string, activeLogicalId: string, segment: object }|null} Segmento ativo ou `null`.
 */
export function getActiveSessionSegment(stateDir, physicalConversationId) {
  if (!stateDir || !physicalConversationId) return null;
  const store = readStoreRaw(stateDir);
  const entry = store.physicalConversations[physicalConversationId];
  if (!entry || !Array.isArray(entry.segments) || entry.segments.length === 0) {
    return null;
  }
  const activeLogicalId = entry.activeLogicalId || entry.segments[entry.segments.length - 1].logicalConversationId;
  const segment =
    entry.segments.find((s) => s.logicalConversationId === activeLogicalId) ||
    entry.segments[entry.segments.length - 1];
  if (!segment) return null;
  return {
    physicalConversationId,
    activeLogicalId: segment.logicalConversationId,
    segment,
  };
}

/**
 * Busca reversamente um segmento lógico (ativo ou encerrado) pelo seu `logicalConversationId`.
 *
 * @param {string} stateDir Diretório de estado do projeto.
 * @param {string} logicalConversationId Identificador lógico do segmento.
 * @returns {{ physicalConversationId: string, activeLogicalId: string, isActive: boolean, segment: object }|null} Segmento encontrado ou `null`.
 */
export function getSegmentByLogicalId(stateDir, logicalConversationId) {
  if (!stateDir || !logicalConversationId) return null;
  const store = readStoreRaw(stateDir);
  for (const [physicalId, entry] of Object.entries(store.physicalConversations || {})) {
    if (!entry || !Array.isArray(entry.segments)) continue;
    const segment = entry.segments.find((s) => s.logicalConversationId === logicalConversationId);
    if (segment) {
      const activeLogicalId = entry.activeLogicalId || null;
      return {
        physicalConversationId: physicalId,
        activeLogicalId,
        isActive: activeLogicalId === logicalConversationId,
        segment,
      };
    }
  }
  return null;
}

/**
 * Encerra o segmento lógico atual de uma conversa física e inicia um novo segmento com UUID v4.
 *
 * @param {string} stateDir Diretório de estado do projeto.
 * @param {string} physicalConversationId Identificador da conversa física no provedor.
 * @param {{ title?: string|null, now?: () => Date, generateId?: () => string }} [options] Opções de criação.
 * @returns {object} Resultado da criação do novo segmento lógico.
 */
export function startNewLogicalSession(stateDir, physicalConversationId, options = {}) {
  const idCheck = validateSessionId(physicalConversationId);
  if (!idCheck.valid || !idCheck.id) {
    return { ok: false, blocked: true, reason: 'INVALID_CONVERSATION_ID' };
  }
  const cleanPhysicalId = idCheck.id;
  const nowFn = typeof options.now === 'function' ? options.now : () => new Date();
  const idGen = typeof options.generateId === 'function' ? options.generateId : () => crypto.randomUUID();
  const safeTitle = sanitizeOptionalTitle(options.title);

  ensurePrivateDir(stateDir);
  return withLock(
    stateDir,
    LOCK_NAME,
    () => {
      const store = readStoreRaw(stateDir);
      const nowIso = nowFn().toISOString();
      const existing = store.physicalConversations[cleanPhysicalId];

      let segments;
      let previousLogicalId = cleanPhysicalId;
      if (!existing || !Array.isArray(existing.segments) || existing.segments.length === 0) {
        segments = [
          {
            segmentNumber: 1,
            logicalConversationId: cleanPhysicalId,
            startedAt: null,
            endedAt: nowIso,
            title: null,
          },
        ];
      } else {
        previousLogicalId =
          existing.activeLogicalId || existing.segments[existing.segments.length - 1].logicalConversationId;
        segments = existing.segments.map((seg, idx) => {
          if (idx === existing.segments.length - 1 && !seg.endedAt) {
            return { ...seg, endedAt: nowIso };
          }
          return { ...seg };
        });
      }

      const nextLogicalId = String(idGen());
      const nextSegment = {
        segmentNumber: segments.length + 1,
        logicalConversationId: nextLogicalId,
        startedAt: nowIso,
        endedAt: null,
        title: safeTitle,
      };
      segments.push(nextSegment);

      store.physicalConversations[cleanPhysicalId] = {
        activeLogicalId: nextLogicalId,
        segments,
      };
      writeStoreRaw(stateDir, store);

      return {
        ok: true,
        blocked: false,
        physicalConversationId: cleanPhysicalId,
        previousLogicalId,
        logicalConversationId: nextLogicalId,
        shortId: nextLogicalId.slice(0, 8),
        segment: nextSegment,
        segments,
      };
    },
    { now: () => nowFn().getTime() },
  );
}

/**
 * Filtra eventos consolidados para a janela `[startedAt, endedAt)` de um segmento lógico,
 * removendo comandos `/novase` e marcadores `<!-- EH_CMD:novase -->`.
 *
 * @param {any[]} events Lista de eventos consolidados.
 * @param {{ startedAt?: string|null, endedAt?: string|null }|null} segment Metadados do segmento lógico.
 * @returns {{ events: any[], omittedCount: number }} Eventos filtrados e contagem de omitidos.
 */
export function filterEventsForSessionSegment(events, segment) {
  const list = Array.isArray(events) ? events : [];
  if (!segment) {
    return { events: list, omittedCount: 0 };
  }

  const startMs = segment.startedAt ? (parseTimestamp(segment.startedAt)?.getTime() ?? null) : null;
  const endMs = segment.endedAt ? (parseTimestamp(segment.endedAt)?.getTime() ?? null) : null;

  const kept = [];
  let omittedCount = 0;

  for (const ev of list) {
    const rawContent = String(ev?.payload?.content ?? ev?.content ?? ev?.text ?? '');
    if (rawContent.includes(NOVASE_COMMAND_MARKER)) {
      omittedCount += 1;
      continue;
    }

    const isUser =
      ev?.canonicalType === 'USER_INPUT' ||
      ev?.category === 'USER_REQUEST' ||
      ev?.type === 'USER_MESSAGE' ||
      ev?.source === 'HUMAN' ||
      ev?.role === 'user';
    if (isUser) {
      const extracted = extractHumanMessageText(rawContent).message;
      if (parseNovaseCommand(extracted).matched) {
        omittedCount += 1;
        continue;
      }
    }

    const evMs = parseTimestamp(ev?.timestamp ?? ev?.createdAt ?? ev?.ts)?.getTime() ?? null;
    if (startMs !== null && (evMs === null || evMs < startMs)) {
      omittedCount += 1;
      continue;
    }
    if (endMs !== null && (evMs === null || evMs >= endMs)) {
      omittedCount += 1;
      continue;
    }

    kept.push(ev);
  }

  const reindexed = kept.map((ev, index) => ({
    ...ev,
    consolidatedOrder: index + 1,
  }));

  return {
    events: reindexed,
    omittedCount,
  };
}

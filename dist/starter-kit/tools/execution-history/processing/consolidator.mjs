/**
 * @fileoverview Consolidação cronológica determinística da árvore de sessões.
 *
 * Responsabilidade:
 * Unificar eventos da conversa raiz e de todas as sessões delegadas confirmadas
 * em uma cronologia única ordenada de forma determinística, calculando marcos
 * temporais distintos (`startedAt`, `lastActivityAt`, `lastDirectHumanActivityAt`).
 *
 * Fundamento:
 * A seleção do `latest.md` depende da última interação humana direta na conversa
 * principal (`lastDirectHumanActivityAt`), e nunca da última execução de um
 * subagente tardio ou de uma recuperação retroativa.
 *
 * Invariantes:
 * - Eventos distintos com texto idêntico nunca são deduplicados.
 * - Empates temporais são resolvidos deterministicamente por profundidade,
 *   ordem de observação e `eventId`.
 *
 * @see ./temporal.mjs
 * @see ../hierarchy/resolver.mjs
 */

import { parseTimestamp } from './temporal.mjs';

/**
 * Consolida sessões hierárquicas em uma linha do tempo única determinística.
 *
 * @param {{
 *   rootSessionId: string,
 *   sessions: Array<{ sessionId: string, depth: number, events: any[] }>
 * }} params
 */
export function consolidateHierarchyEvents({ rootSessionId, sessions }) {
  const tagged = [];
  let startedAt = null;
  let lastActivityAt = null;
  let lastDirectHumanActivityAt = null;
  let totalCollected = 0;

  for (const sess of sessions) {
    for (const ev of sess.events || []) {
      totalCollected += 1;
      const dt = parseTimestamp(ev.timestamp);
      const ms = dt ? dt.getTime() : null;

      if (ms !== null) {
        if (startedAt === null || ms < startedAt.ms) {
          startedAt = { ms, iso: ev.timestamp };
        }
        if (lastActivityAt === null || ms > lastActivityAt.ms) {
          lastActivityAt = { ms, iso: ev.timestamp };
        }
        if (
          sess.sessionId === rootSessionId &&
          (ev.canonicalType === 'USER_INPUT' || ev.category === 'USER_REQUEST')
        ) {
          if (lastDirectHumanActivityAt === null || ms > lastDirectHumanActivityAt.ms) {
            lastDirectHumanActivityAt = { ms, iso: ev.timestamp };
          }
        }
      }

      tagged.push({
        ...ev,
        _sortMs: ms,
        _sortDepth: sess.depth,
      });
    }
  }

  tagged.sort((a, b) => {
    if (a._sortMs !== null && b._sortMs !== null && a._sortMs !== b._sortMs) {
      return a._sortMs - b._sortMs;
    }
    if (a._sortMs !== null && b._sortMs === null) return -1;
    if (a._sortMs === null && b._sortMs !== null) return 1;
    if (a._sortDepth !== b._sortDepth) return a._sortDepth - b._sortDepth;
    if (a.observedOrder !== b.observedOrder) return a.observedOrder - b.observedOrder;
    return String(a.eventId).localeCompare(String(b.eventId));
  });

  const events = tagged.map((ev, index) => {
    const { _sortMs, _sortDepth, ...clean } = ev;
    return {
      ...clean,
      consolidatedOrder: index + 1,
    };
  });

  return {
    events,
    totalCollected,
    totalExported: events.length,
    startedAt: startedAt?.iso ?? null,
    lastActivityAt: lastActivityAt?.iso ?? null,
    lastDirectHumanActivityAt: lastDirectHumanActivityAt?.iso ?? null,
  };
}

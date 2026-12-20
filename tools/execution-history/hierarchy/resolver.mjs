/**
 * @fileoverview Resolução hierárquica ascendente e descendente de sessões de execução.
 *
 * Responsabilidade:
 * Resolver a conversa raiz a partir de uma sessão acionadora e descobrir
 * recursivamente (BFS determinístico) todas as sessões delegadas cuja relação
 * pai-filho seja comprovada por chamadas operacionais estruturadas.
 *
 * Fundamento:
 * A conversa principal constitui a unidade lógica de exportação. Se um hook `Stop`
 * for acionado em uma sessão delegada ou se houver múltiplos níveis de subagentes,
 * toda a árvore confirmada deve ser consolidada no histórico da conversa raiz.
 *
 * Invariantes:
 * - Menções textuais a UUIDs ou transcripts citados nunca estabelecem parentesco.
 * - Ciclos e pais conflitantes são detectados e registrados como limitações bloqueantes.
 * - Limites de profundidade (`maxDepth`) e quantidade (`maxSessions`) evitam loops infinitos.
 *
 * @see ./task-graph.mjs
 * @see ../../specs/ASYNC-TASKS.md
 */

import { validateSessionId } from '../contracts/types.mjs';

/**
 * Extrai identificador de sessão filha apenas de envelopes estruturados produzidos
 * pela ferramenta `invoke_subagent` (ex.: `"Created the following subagent:\n{ \"conversationId\": ... }"`).
 *
 * @param {string|null|undefined} content Conteúdo do resultado operacional de `invoke_subagent`.
 * @returns {string|null}
 */
export function extractStructuredSubagentId(content) {
  if (typeof content !== 'string') return null;
  if (!content.includes('Created the following subagent:') && !content.includes('"conversationId"')) {
    return null;
  }
  const match = content.match(/\{[\s\S]*"conversationId"\s*:\s*"([^"]+)"[\s\S]*\}/);
  if (!match) return null;
  const check = validateSessionId(match[1]);
  return check.valid ? check.id : null;
}

/**
 * Resolve a conversa raiz ascendentemente usando o índice de parentesco conhecido.
 *
 * @param {string} sessionId Sessão acionadora.
 * @param {Record<string, string>} parentIndex Mapa `childSessionId -> parentSessionId`.
 * @param {{ maxDepth?: number }} [options]
 * @returns {{ rootId: string, chain: string[], cycleDetected: boolean }}
 */
export function resolveRootConversation(sessionId, parentIndex = {}, options = {}) {
  const maxDepth = options.maxDepth ?? 16;
  const visited = new Set([sessionId]);
  const chain = [sessionId];
  let current = sessionId;
  let cycleDetected = false;

  for (let i = 0; i < maxDepth; i++) {
    const parent = parentIndex[current];
    if (!parent) break;
    if (visited.has(parent)) {
      cycleDetected = true;
      break;
    }
    visited.add(parent);
    chain.unshift(parent);
    current = parent;
  }

  return { rootId: current, chain, cycleDetected };
}

/**
 * Percorre em largura (BFS determinístico) a árvore de sessões a partir da raiz,
 * carregando e normalizando sessões delegadas confirmadas dentro dos limites definidos.
 *
 * @param {{
 *   rootSessionId: string,
 *   loadSessionEvents: (sessionId: string) => { ok: boolean, events?: any[], sources?: any, limitations?: string[] },
 *   maxDepth?: number,
 *   maxSessions?: number
 * }} params
 */
export function resolveSessionHierarchy({
  rootSessionId,
  loadSessionEvents,
  maxDepth = 4,
  maxSessions = 25,
}) {
  const queue = [{ sessionId: rootSessionId, parentId: null, depth: 0 }];
  const visited = new Set();
  const sessions = [];
  const edges = [];
  const parentByChild = new Map();
  const blockingLimitations = [];
  const limitations = [];

  while (queue.length > 0) {
    if (sessions.length >= maxSessions) {
      limitations.push(`HIERARCHY_SESSION_LIMIT_EXCEEDED:${maxSessions}`);
      break;
    }

    const current = queue.shift();
    if (!current) continue;
    if (visited.has(current.sessionId)) continue;
    visited.add(current.sessionId);

    const loaded = loadSessionEvents(current.sessionId);
    if (!loaded.ok || !Array.isArray(loaded.events)) {
      sessions.push({
        sessionId: current.sessionId,
        parentId: current.parentId,
        depth: current.depth,
        available: false,
        events: [],
        sources: loaded.sources || null,
        limitations: loaded.limitations || [`DELEGATED_SESSION_UNAVAILABLE:${current.sessionId}`],
      });
      limitations.push(`DELEGATED_SESSION_UNAVAILABLE:${current.sessionId}`);
      continue;
    }

    sessions.push({
      sessionId: current.sessionId,
      parentId: current.parentId,
      depth: current.depth,
      available: true,
      events: loaded.events,
      sources: loaded.sources || null,
      limitations: loaded.limitations || [],
    });

    if (current.depth >= maxDepth) {
      continue;
    }

    // Descobre filhos apenas via correlação estruturada de `invoke_subagent`.
    const invokeCallIds = new Set();
    for (const ev of loaded.events) {
      if (
        (ev.canonicalType === 'TOOL_CALL' || ev.category === 'TOOL_CALL') &&
        ev.payload?.toolName === 'invoke_subagent' &&
        ev.payload?.toolCallId
      ) {
        invokeCallIds.add(ev.payload.toolCallId);
      }

      if (
        (ev.canonicalType === 'TOOL_RESULT' || ev.category === 'OPERATIONAL_RESULT') &&
        ev.correlationId &&
        invokeCallIds.has(ev.correlationId)
      ) {
        const childId = extractStructuredSubagentId(ev.payload?.content);
        if (!childId) continue;

        if (childId === current.sessionId || visited.has(childId)) {
          blockingLimitations.push(`CYCLE_DETECTED:${current.sessionId}->${childId}`);
          continue;
        }
        const existingParent = parentByChild.get(childId);
        if (existingParent && existingParent !== current.sessionId) {
          blockingLimitations.push(
            `CONFLICTING_PARENTS:${childId}:(${existingParent} vs ${current.sessionId})`,
          );
          continue;
        }

        parentByChild.set(childId, current.sessionId);
        edges.push({ parentId: current.sessionId, childId, sourceEventId: ev.eventId });
        queue.push({ sessionId: childId, parentId: current.sessionId, depth: current.depth + 1 });
      }
    }
  }

  return {
    rootSessionId,
    sessions,
    edges,
    blockingLimitations: [...new Set(blockingLimitations)],
    limitations: [...new Set(limitations)],
  };
}

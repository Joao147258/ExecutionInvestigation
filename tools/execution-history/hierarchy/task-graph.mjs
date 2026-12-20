/**
 * @fileoverview Modelagem e verificação do grafo de tarefas assíncronas e sessões delegadas.
 *
 * Responsabilidade:
 * Rastrear o ciclo de vida distinto das tarefas assíncronas (`TASK_STARTED`,
 * `TASK_STATUS`, `TASK_COMPLETED`, `TASK_FAILED`, `TASK_CANCELLED`) e sessões
 * delegadas, detectando ciclos, pais conflitantes e tarefas pendentes após `Stop`.
 *
 * Fundamento:
 * O disparo de `Stop` marca o fim de um turno do modelo, não necessariamente o
 * término de subagentes ou tarefas em background. Uma mensagem final do agente
 * não comprova conclusão operacional quando há tarefas pendentes.
 *
 * @see ./resolver.mjs
 * @see ../../specs/ASYNC-TASKS.md
 */

import { extractStructuredSubagentId } from './resolver.mjs';

const TERMINAL_TASK_STATES = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);

function normalizeTaskState(rawStatus) {
  const s = String(rawStatus || '').toUpperCase();
  if (s === 'COMPLETED' || s === 'DONE' || s === 'SUCCESS') return 'COMPLETED';
  if (s === 'FAILED' || s === 'ERROR') return 'FAILED';
  if (s === 'CANCELLED' || s === 'CANCELED') return 'CANCELLED';
  if (s === 'RUNNING') return 'RUNNING';
  if (s === 'AWAITING_EVIDENCE') return 'AWAITING_EVIDENCE';
  if (s === 'DISCOVERED') return 'DISCOVERED';
  return 'UNRESOLVED';
}

/**
 * Constrói o grafo de tarefas a partir de eventos normalizados estruturados.
 *
 * @param {{ conversationId: string, events: any[], fullyIdle?: boolean }} params
 */
export function buildTaskGraph({ conversationId, events, fullyIdle = true }) {
  const nodes = new Map();
  const edges = [];
  const blockingLimitations = [];
  const delegatedCallIds = new Set();

  nodes.set(conversationId, {
    taskId: conversationId,
    kind: 'ROOT_SESSION',
    parentId: null,
    state: fullyIdle ? 'COMPLETED' : 'RUNNING',
    exitCode: null,
    sourceEventId: null,
  });

  function ensureEdge(parentId, childId, kind, sourceEventId) {
    if (parentId === childId) {
      blockingLimitations.push(`CYCLE_DETECTED:${parentId}->${childId}`);
      return false;
    }
    const existing = nodes.get(childId);
    if (existing && existing.parentId && existing.parentId !== parentId) {
      blockingLimitations.push(
        `CONFLICTING_PARENTS:${childId}:(${existing.parentId} vs ${parentId})`,
      );
      return false;
    }
    if (!existing) {
      nodes.set(childId, {
        taskId: childId,
        kind,
        parentId,
        state: 'DISCOVERED',
        exitCode: null,
        sourceEventId,
      });
    } else if (!existing.parentId) {
      existing.parentId = parentId;
    }
    if (!edges.some((e) => e.parentId === parentId && e.childId === childId)) {
      edges.push({ parentId, childId, sourceEventId });
    }
    return true;
  }

  for (const ev of events) {
    const type = ev.canonicalType || ev.category;
    const sessionOwner = ev.sessionId || conversationId;

    if ((type === 'TOOL_CALL' || type === 'COMMAND') && ev.payload?.toolName === 'invoke_subagent') {
      if (ev.payload.toolCallId) delegatedCallIds.add(ev.payload.toolCallId);
      const explicitChildId = ev.payload.args?.targetConversationId;
      if (typeof explicitChildId === 'string' && explicitChildId.trim()) {
        ensureEdge(sessionOwner, explicitChildId.trim(), 'DELEGATED_SESSION', ev.eventId);
        const node = nodes.get(explicitChildId.trim());
        if (node && node.state === 'DISCOVERED') node.state = 'RUNNING';
      }
      continue;
    }

    if (
      (type === 'TOOL_RESULT' || type === 'OPERATIONAL_RESULT') &&
      ev.correlationId &&
      delegatedCallIds.has(ev.correlationId)
    ) {
      const childId = extractStructuredSubagentId(ev.payload?.content);
      if (childId) {
        ensureEdge(sessionOwner, childId, 'DELEGATED_SESSION', ev.eventId);
        const node = nodes.get(childId);
        if (node && node.state === 'DISCOVERED') {
          node.state = ev.payload?.exitCode === 0 || ev.payload?.exitCode === null ? 'AWAITING_EVIDENCE' : 'FAILED';
        }
      }
      continue;
    }

    if (
      type === 'ASYNC_NOTIFICATION' ||
      type === 'TASK_STARTED' ||
      type === 'TASK_STATUS' ||
      type === 'TASK_COMPLETED' ||
      type === 'TASK_FAILED' ||
      type === 'TASK_CANCELLED'
    ) {
      const taskId = ev.payload?.taskId;
      if (!taskId) continue;
      const parentId = ev.payload?.parentTaskId || sessionOwner;
      ensureEdge(parentId, taskId, 'ASYNC_TASK', ev.eventId);
      const node = nodes.get(taskId);
      if (node) {
        if (type === 'TASK_COMPLETED') node.state = 'COMPLETED';
        else if (type === 'TASK_FAILED') node.state = 'FAILED';
        else if (type === 'TASK_CANCELLED') node.state = 'CANCELLED';
        else if (type === 'TASK_STARTED') node.state = 'RUNNING';
        else node.state = normalizeTaskState(ev.payload?.taskStatus);

        if (typeof ev.payload?.exitCode === 'number') {
          node.exitCode = ev.payload.exitCode;
        }
      }
    }
  }

  // Detecção de ciclos por DFS em todo o grafo construído.
  const adj = new Map();
  for (const e of edges) {
    if (!adj.has(e.parentId)) adj.set(e.parentId, []);
    adj.get(e.parentId).push(e.childId);
  }
  const visiting = new Set();
  const visited = new Set();

  function dfs(nodeId) {
    if (visiting.has(nodeId)) {
      blockingLimitations.push(`CYCLE_DETECTED:${nodeId}`);
      return;
    }
    if (visited.has(nodeId)) return;
    visiting.add(nodeId);
    for (const next of adj.get(nodeId) || []) dfs(next);
    visiting.delete(nodeId);
    visited.add(nodeId);
  }
  for (const id of nodes.keys()) dfs(id);

  const pendingTaskIds = [];
  for (const node of nodes.values()) {
    if (!TERMINAL_TASK_STATES.has(node.state)) {
      pendingTaskIds.push(node.taskId);
    }
  }

  const rootNode = nodes.get(conversationId);
  const taskState = !fullyIdle || pendingTaskIds.length > 0 ? 'RUNNING' : rootNode.state;

  return {
    rootConversationId: conversationId,
    nodes: [...nodes.values()],
    edges,
    pendingTaskIds,
    blockingLimitations: [...new Set(blockingLimitations)],
    taskState,
  };
}

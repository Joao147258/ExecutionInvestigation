/**
 * @fileoverview Observabilidade separada por fonte para laboratórios isolados (`tools/labs/observability.mjs`).
 *
 * Diferencia explicitamente:
 * - Logs do daemon SBX
 * - Eventos do provisionador
 * - Estado das sandboxes
 * - Processos internos do SO da sandbox
 * - Containers internos do Docker Engine da sandbox
 * - Sessões de agentes / ponteiro para Execution History (sem misturar conteúdo privado)
 */

import { readMinimalLabStates } from './config-resolver.mjs';

/**
 * Coleta visão operacional consolidada preservando fronteira entre fontes.
 *
 * @param {{
 *   backend: object,
 *   stateDir?: string|null,
 *   labId?: string|null,
 *   tail?: number
 * }} options
 */
export function collectLabObservability({ backend, stateDir = null, labId = null, tail = 100 }) {
  const daemonStatus = backend.status ? backend.status() : { ok: false, running: false };
  const daemonLogs = backend.logs ? backend.logs({ tail }) : { ok: false, logs: '' };
  const listRes = backend.list ? backend.list() : { ok: false, sandboxes: [] };
  const dfRes = backend.df ? backend.df() : { ok: false, usage: null };
  const provisionerStates = stateDir ? readMinimalLabStates(stateDir) : [];

  let sandboxDetail = null;
  let internalProcesses = { available: false, reason: 'NO_LAB_SELECTED', raw: '' };
  let internalContainers = { available: false, reason: 'NO_LAB_SELECTED', containers: [] };

  if (labId) {
    const inspectRes = backend.inspect ? backend.inspect(labId) : { ok: false, detail: null };
    sandboxDetail = inspectRes.detail || null;

    const procRes = backend.processes ? backend.processes(labId) : { ok: false };
    internalProcesses = procRes.ok
      ? { available: true, raw: procRes.processesText || '' }
      : { available: false, reason: 'UNAVAILABLE_OR_STOPPED', raw: '' };

    const contRes = backend.containers ? backend.containers(labId) : { ok: false };
    internalContainers = contRes.ok
      ? { available: true, containers: contRes.containers || [] }
      : { available: false, reason: 'UNAVAILABLE_OR_STOPPED', containers: [] };
  }

  return {
    ok: true,
    sourcesSeparated: true,
    sbxDaemon: {
      source: 'sbx-daemon',
      status: daemonStatus,
      logsTail: tail,
      logsAvailable: Boolean(daemonLogs.ok),
      logs: daemonLogs.logs || '',
    },
    provisioner: {
      source: 'dev-base-labs',
      states: provisionerStates,
    },
    sandboxes: {
      source: 'sbx-sandboxd',
      listOk: Boolean(listRes.ok),
      items: listRes.sandboxes || [],
      selected: sandboxDetail,
      diskUsage: dfRes.ok ? dfRes.usage : 'UNAVAILABLE',
    },
    internalOsProcesses: {
      source: 'sandbox-guest-os',
      ...internalProcesses,
    },
    internalDockerContainers: {
      source: 'sandbox-inner-docker',
      ...internalContainers,
    },
    executionHistoryRef: {
      source: 'execution-history-pointer',
      telemetryMixedWithTranscripts: false,
      note: 'Telemetria operacional separada dos transcripts privados do Execution History.',
    },
  };
}

/**
 * @fileoverview Controlador agnóstico da Engineering UI.
 *
 * Gerencia:
 * - Carregamento seletivo por seção (evitando fan-out desnecessário).
 * - Cache com TTL explícito e consolidação de chamadas simultâneas (coalescing).
 * - Controle de concorrência via sequência monotônica e cancelamento lógico (STALE).
 * - Negociação de versão de contrato com bloqueio de mutações incompatíveis.
 * - Preservação de erros de mutação mesmo após atualização subsequente.
 */

import { getOperationSpec, isContractVersionCompatible } from '../contracts/operations.mjs';
import {
  clearConfirmation,
  createInitialUiState,
  invalidateCache,
  isCacheFresh,
  markCacheEntry,
  OPERATIONAL_STATES,
  recordOperationResult,
  setActiveSection,
  setContractStatus,
  setError,
  setLoading,
  setMutationFeedback,
  setOpLoading,
} from './store.mjs';

export const SECTION_LOAD_PLAN = Object.freeze({
  overview: [
    { action: 'dev:project-baseline', dataKey: 'devBaseline' },
    { action: 'sandbox:doctor', dataKey: 'sandboxDoctor' },
    { action: 'lab:list', dataKey: 'labs' },
    { action: 'projects:list', dataKey: 'projects' },
  ],
  development: [
    { action: 'dev:project-baseline', dataKey: 'devBaseline' },
    { action: 'dev:waves-status', dataKey: 'devWaves' },
  ],
  host: [
    { action: 'host:inventory', dataKey: 'hostInventory' },
    { action: 'host:doctor', dataKey: 'hostDoctor' },
    { action: 'sandbox:doctor', dataKey: 'sandboxDoctor' },
  ],
  projects: [
    { action: 'projects:list', dataKey: 'projects' },
    { action: 'lab:list', dataKey: 'labs' },
  ],
  labs: [
    { action: 'lab:list', dataKey: 'labs' },
    { action: 'lab:templates', dataKey: 'templates' },
    { action: 'lab:doctor', dataKey: 'labDoctor' },
    { action: 'sandbox:status', dataKey: 'sandboxStatus' },
    { action: 'dev:project-baseline', dataKey: 'devBaseline' },
  ],
  structure: [
    { action: 'dev:project-baseline', dataKey: 'devBaseline' },
  ],
  architecture: [
    { action: 'dev:project-baseline', dataKey: 'devBaseline' },
  ],
  implementations: [
    { action: 'dev:waves-status', dataKey: 'devWaves' },
    { action: 'lab:executions', dataKey: 'executions', params: { limit: 25 } },
  ],
  executions: [
    { action: 'lab:executions', dataKey: 'executions', params: { limit: 50 } },
  ],
  validations: [
    { action: 'lab:requirements', dataKey: 'requirements' },
    { action: 'lab:list', dataKey: 'labs' },
    { action: 'lab:templates', dataKey: 'templates' },
  ],
  experiments: [
    { action: 'lab:experiments', dataKey: 'experiments' },
  ],
  diagnostics: [
    { action: 'sandbox:doctor', dataKey: 'sandboxDoctor' },
    { action: 'sandbox:status', dataKey: 'sandboxStatus' },
    { action: 'sandbox:logs', dataKey: 'sandboxLogs', paramsFromState: (st) => ({ tail: st.autoRefresh.logsTail }) },
  ],
  settings: [],
});

function cacheKeyFor(action, params) {
  const keys = Object.keys(params || {}).sort();
  if (keys.length === 0) return action;
  const serialized = keys.map((k) => `${k}=${JSON.stringify(params[k])}`).join('&');
  return `${action}?${serialized}`;
}

/**
 * Cria controlador reutilizável desacoplado do DOM e do Docker Desktop.
 *
 * @param {{
 *   adapter: import('../contracts/operations.mjs').EngineeringAdapter,
 *   onStateChange?: (state: object) => void,
 *   now?: () => number,
 * }} options
 */
export function createEngineeringController({ adapter, onStateChange = () => {}, now = () => Date.now() }) {
  let state = createInitialUiState();
  let seqCounter = 0;
  const latestSeqByKey = new Map();
  const inFlightByKey = new Map();
  let activeGeneration = 0;

  function emit(nextState) {
    state = nextState;
    onStateChange(state);
    return state;
  }

  function update(fn) {
    return emit(fn(state));
  }

  function getState() {
    return state;
  }

  function cancelPendingSectionLoads() {
    activeGeneration += 1;
  }

  async function invokeOperation(action, params = {}, options = {}) {
    const spec = getOperationSpec(action);
    if (!spec) {
      const blocked = { ok: false, blocked: true, error: `ACTION_NOT_ALLOWED:${action}` };
      update((st) => setError(st, blocked.error));
      return blocked;
    }

    if (spec.requiresConfirmation && options.confirmed !== true) {
      const blocked = { ok: false, blocked: true, error: `CONFIRMATION_REQUIRED:${action}` };
      update((st) => setMutationFeedback(st, { ok: false, action, message: blocked.error }));
      return blocked;
    }

    if (
      (spec.effect === 'mutate' || spec.effect === 'destructive') &&
      state.contractStatus.negotiated &&
      !state.contractStatus.compatible
    ) {
      const blocked = { ok: false, blocked: true, error: state.contractStatus.reason || 'CONTRACT_INCOMPATIBLE' };
      update((st) => setMutationFeedback(st, { ok: false, action, message: blocked.error }));
      return blocked;
    }

    const key = cacheKeyFor(action, params);
    const ttlMs = options.force ? 0 : (spec.cacheTtlMs || 0);
    const currentMs = now();

    if (ttlMs > 0 && isCacheFresh(state, key, currentMs) && options.dataKey && state.data[options.dataKey] !== null) {
      return { ok: true, cached: true, action, data: state.data[options.dataKey] };
    }

    if (inFlightByKey.has(key) && !options.confirmed && !options.force) {
      return inFlightByKey.get(key);
    }

    const seq = ++seqCounter;
    latestSeqByKey.set(key, seq);
    const callGeneration = activeGeneration;
    const startedIso = new Date(currentMs).toISOString();

    update((st) => setOpLoading(st, action, true));

    const runPromise = (async () => {
      try {
        const res = await adapter.invoke(action, params, {
          confirmed: Boolean(options.confirmed),
          requestedBy: options.requestedBy || 'engineering-ui',
        });

        const finishedMs = now();
        const finishedIso = new Date(finishedMs).toISOString();

        // Verifica se a resposta chegou obsoleta (outra mais recente ou seção trocada)
        const isSuperseded = latestSeqByKey.get(key) !== seq;
        const isCancelled = Boolean(options.sectionScoped) && callGeneration !== activeGeneration;

        if (isSuperseded || isCancelled) {
          update((st) => {
            let next = setOpLoading(st, action, false);
            next = recordOperationResult(next, {
              id: `${action}#${seq}`,
              action,
              effect: spec.effect,
              requestedBy: options.requestedBy || 'engineering-ui',
              component: spec.capability,
              environment: adapter.environment || 'unknown',
              contractVersion: String(res?.contractVersion || res?.schemaVersion || 'unknown'),
              startedAt: startedIso,
              finishedAt: finishedIso,
              durationMs: Math.max(0, finishedMs - currentMs),
              exitCode: res?.exitCode ?? null,
              status: OPERATIONAL_STATES.STALE,
              error: 'STALE_RESPONSE_DISCARDED',
            });
            return next;
          });
          return { ...res, stale: true };
        }

        // Negociação de versão de contrato (quando retornada pela ponte)
        const remoteContract = res?.contractVersion || res?.schemaVersion;
        if (remoteContract) {
          const compat = isContractVersionCompatible(remoteContract);
          update((st) =>
            setContractStatus(st, {
              negotiated: true,
              compatible: compat.compatible,
              contractVersion: String(remoteContract),
              bridgeVersion: res?.bridgeVersion || null,
              reason: compat.reason,
            }),
          );
          if (!compat.compatible) {
            update((st) =>
              setError(
                st,
                `Contrato incompatível (${remoteContract}): ${compat.reason}`,
                'Atualize a imagem da extensão ou verifique o host-bridge.',
              ),
            );
          }
        }

        const statusLabel = res?.unavailable
          ? OPERATIONAL_STATES.UNAVAILABLE
          : res?.blocked
            ? OPERATIONAL_STATES.BLOCKED
            : res?.ok
              ? OPERATIONAL_STATES.COMPLETED
              : OPERATIONAL_STATES.FAILED;

        update((st) => {
          let next = setOpLoading(st, action, false);
          if (res?.ok && options.dataKey) {
            next = {
              ...next,
              data: {
                ...next.data,
                [options.dataKey]: res.data ?? res,
              },
              lastUpdatedAt: new Date(finishedMs).toLocaleTimeString(),
            };
            if (ttlMs > 0) {
              next = markCacheEntry(next, key, {
                updatedAt: finishedMs,
                expiresAt: finishedMs + ttlMs,
                stale: false,
                seq,
              });
            }
          }
          if (res?.unavailable) {
            next = setError(
              next,
              res.error || 'Adaptador indisponível.',
              'Abra a extensão no Docker Desktop ou use o modo de pré-visualização.',
            );
          }
          next = recordOperationResult(next, {
            id: `${action}#${seq}`,
            action,
            effect: spec.effect,
            requestedBy: options.requestedBy || 'engineering-ui',
            component: spec.capability,
            environment: adapter.environment || 'unknown',
            contractVersion: String(remoteContract || adapter.clientContractVersion || '2.0'),
            startedAt: startedIso,
            finishedAt: finishedIso,
            durationMs: Math.max(0, finishedMs - currentMs),
            exitCode: res?.exitCode ?? null,
            status: statusLabel,
            error: res?.error || null,
          });
          return next;
        });

        return res;
      } catch (err) {
        const finishedMs = now();
        const msg = err instanceof Error ? err.message : String(err);
        update((st) => {
          let next = setOpLoading(st, action, false);
          next = recordOperationResult(next, {
            id: `${action}#${seq}`,
            action,
            effect: spec.effect,
            requestedBy: options.requestedBy || 'engineering-ui',
            component: spec.capability,
            environment: adapter.environment || 'unknown',
            contractVersion: adapter.clientContractVersion || '2.0',
            startedAt: startedIso,
            finishedAt: new Date(finishedMs).toISOString(),
            durationMs: Math.max(0, finishedMs - currentMs),
            exitCode: null,
            status: OPERATIONAL_STATES.ERROR,
            error: msg,
          });
          return next;
        });
        return { ok: false, error: msg };
      } finally {
        inFlightByKey.delete(key);
      }
    })();

    if (!options.confirmed) {
      inFlightByKey.set(key, runPromise);
    }
    return runPromise;
  }

  async function loadSection(sectionId = state.activeSection, { force = false } = {}) {
    const plan = SECTION_LOAD_PLAN[sectionId] || [];
    update((st) => setLoading(setError(st, null), sectionId, true));
    if (force) {
      update((st) => invalidateCache(st));
    }

    const errors = [];
    try {
      const results = await Promise.all(
        plan.map((item) => {
          const params = item.paramsFromState ? item.paramsFromState(state) : (item.params || {});
          return invokeOperation(item.action, params, {
            force,
            dataKey: item.dataKey,
            sectionScoped: true,
            requestedBy: `section:${sectionId}`,
          });
        }),
      );

      for (let i = 0; i < results.length; i += 1) {
        const res = results[i];
        if (!res || res.stale || res.cached || res.unavailable) continue;
        if (!res.ok && res.error) {
          errors.push(`${plan[i].action}: ${res.error}`);
        }
      }

      if (errors.length > 0) {
        update((st) =>
          setError(
            st,
            errors.join(' | '),
            'Verifique Node.js >= 24, DEV_BASE_REPO_ROOT e o estado do ambiente.',
          ),
        );
      }
    } finally {
      update((st) => setLoading(st, sectionId, false));
    }
    return state;
  }

  async function navigateTo(sectionId, options = {}) {
    cancelPendingSectionLoads();
    update((st) => setActiveSection(st, sectionId));
    return loadSection(sectionId, options);
  }

  async function inspectLab(labId) {
    const tail = state.autoRefresh.logsTail;
    const [det, procs, conts, logs] = await Promise.all([
      invokeOperation('lab:inspect', { name: labId }, { dataKey: 'labDetail', requestedBy: 'lab-inspect' }),
      invokeOperation('lab:processes', { name: labId }, { dataKey: 'labProcesses', requestedBy: 'lab-inspect' }),
      invokeOperation('lab:containers', { name: labId }, { dataKey: 'labContainers', requestedBy: 'lab-inspect' }),
      invokeOperation('lab:logs', { name: labId, tail }, { dataKey: 'labLogs', requestedBy: 'lab-inspect' }),
    ]);
    return { det, procs, conts, logs };
  }

  async function executeConfirmedOperation() {
    const pending = state.pendingConfirmation;
    update((st) => clearConfirmation(st));
    if (!pending) return null;

    const res = await invokeOperation(pending.action, pending.params, {
      confirmed: true,
      force: true,
      requestedBy: 'confirmed-dialog',
    });

    const ok = Boolean(res?.ok);
    const msg = ok
      ? `Operação "${pending.action}" concluída com sucesso.`
      : `Falha em "${pending.action}": ${res?.error || 'erro desconhecido'}`;

    update((st) => {
      let next = setMutationFeedback(st, { ok, action: pending.action, message: msg });
      next = invalidateCache(next, 'lab:');
      next = invalidateCache(next, 'sandbox:');
      return next;
    });

    // Atualiza a seção atual sem apagar `mutationFeedback`!
    await loadSection(state.activeSection, { force: true });
    return res;
  }

  return {
    getState,
    update,
    navigateTo,
    loadSection,
    invokeOperation,
    inspectLab,
    executeConfirmedOperation,
    cancelPendingSectionLoads,
  };
}

/**
 * @fileoverview Estado imutável e seletores puros da Engineering UI (`v0.3.0`).
 *
 * Módulo ESM puro sem dependências de DOM ou SDK Docker Desktop, testável diretamente
 * em Node.js e reutilizável em navegadores ou painéis nativos futuros.
 */

export const UI_SECTIONS = Object.freeze([
  { id: 'overview', label: 'Visão Geral', group: 'principal' },
  { id: 'development', label: 'Desenvolvimento', group: 'principal' },
  { id: 'host', label: 'Host', group: 'ambientes' },
  { id: 'projects', label: 'Projetos', group: 'ambientes' },
  { id: 'labs', label: 'Laboratórios', group: 'ambientes' },
  { id: 'structure', label: 'Estrutura', group: 'engenharia' },
  { id: 'architecture', label: 'Arquitetura', group: 'engenharia' },
  { id: 'implementations', label: 'Implementações', group: 'engenharia' },
  { id: 'executions', label: 'Execuções', group: 'observabilidade' },
  { id: 'validations', label: 'Validações', group: 'observabilidade' },
  { id: 'experiments', label: 'Experimentos', group: 'observabilidade' },
  { id: 'diagnostics', label: 'Diagnósticos', group: 'sistema' },
  { id: 'settings', label: 'Configurações', group: 'sistema' },
]);

export const LAB_DETAIL_TABS = Object.freeze([
  'resumo',
  'projetos',
  'config',
  'contexto',
  'processos',
  'containers',
  'rede',
  'recursos',
  'sessoes',
  'logs',
  'validacoes',
  'historico',
]);

export const OPERATIONAL_STATES = Object.freeze({
  UNAVAILABLE: 'UNAVAILABLE',
  NOT_RUN: 'NOT_RUN',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  BLOCKED: 'BLOCKED',
  ERROR: 'ERROR',
  STALE: 'STALE',
});

export function createInitialUiState() {
  return {
    activeSection: 'overview',
    activeLabTab: 'resumo',
    environmentFilter: 'all', // 'all' | 'host' | 'lab'
    selectedLabId: null,
    selectedProjectId: null,
    selectedWaveId: 'wave-0',
    selectedTreeNode: null,
    executionFilter: { project: '', environment: 'all', status: 'all' },
    structureFilter: { query: '', layer: 'all' },
    labPlanForm: {
      template: 'single-repo-development',
      name: 'operacao-limite-dev',
      paramsFile: '',
      validationProfile: 'execution-investigation',
    },
    loading: false,
    loadingSections: {},
    loadingOps: {},
    cacheMeta: {},
    error: null,
    mutationFeedback: null,
    contractStatus: {
      negotiated: false,
      compatible: true,
      contractVersion: null,
      bridgeVersion: null,
      reason: null,
    },
    operationLog: [],
    helpOpen: false,
    lastUpdatedAt: null,
    autoRefresh: { enabled: false, intervalSec: 30, logsTail: 100 },
    pendingConfirmation: null,
    data: {
      devBaseline: null,
      devWaves: null,
      devVerifyFast: null,
      devGovernance: null,
      hostInventory: null,
      hostDoctor: null,
      sandboxDoctor: null,
      sandboxStatus: null,
      sandboxLogs: null,
      labs: null,
      labDoctor: null,
      labDetail: null,
      labProcesses: null,
      labContainers: null,
      labLogs: null,
      labOpen: null,
      templates: null,
      labPlan: null,
      projects: null,
      projectDoctor: null,
      validations: null,
      requirements: null,
      comparison: null,
      executions: null,
      experiments: null,
    },
  };
}

export function setActiveSection(state, sectionId) {
  const valid = UI_SECTIONS.some((s) => s.id === sectionId);
  return valid ? { ...state, activeSection: sectionId, error: null } : state;
}

export function setEnvironmentFilter(state, env) {
  if (!['all', 'host', 'lab'].includes(env)) return state;
  return { ...state, environmentFilter: env };
}

export function selectLab(state, labId, tab = 'resumo') {
  return {
    ...state,
    selectedLabId: labId || null,
    activeLabTab: LAB_DETAIL_TABS.includes(tab) ? tab : state.activeLabTab,
  };
}

export function selectProject(state, projectId) {
  return { ...state, selectedProjectId: projectId || null };
}

export function selectWave(state, waveId) {
  return { ...state, selectedWaveId: waveId || 'wave-0' };
}

export function selectTreeNode(state, nodePath) {
  return { ...state, selectedTreeNode: nodePath || null };
}

export function setExecutionFilter(state, patch) {
  return {
    ...state,
    executionFilter: { ...state.executionFilter, ...(patch || {}) },
  };
}

export function setStructureFilter(state, patch) {
  return {
    ...state,
    structureFilter: { ...state.structureFilter, ...(patch || {}) },
  };
}

export function setLabPlanForm(state, patch) {
  return {
    ...state,
    labPlanForm: { ...state.labPlanForm, ...(patch || {}) },
  };
}

export function setLoading(state, sectionKey, isLoading) {
  const nextSections = { ...state.loadingSections, [sectionKey]: Boolean(isLoading) };
  const anyLoading = Object.values(nextSections).some(Boolean) || Object.values(state.loadingOps || {}).some(Boolean);
  return {
    ...state,
    loading: anyLoading,
    loadingSections: nextSections,
  };
}

export function setOpLoading(state, opKey, isLoading) {
  const nextOps = { ...(state.loadingOps || {}), [opKey]: Boolean(isLoading) };
  const anyLoading = Boolean(isLoading) || Object.values(nextOps).some(Boolean) || Object.values(state.loadingSections || {}).some(Boolean);
  return {
    ...state,
    loading: anyLoading,
    loadingOps: nextOps,
  };
}

export function setError(state, message, recoveryHint = null) {
  return {
    ...state,
    loading: false,
    error: message ? { message: String(message), recoveryHint } : null,
  };
}

export function setMutationFeedback(state, feedback) {
  return {
    ...state,
    mutationFeedback: feedback
      ? {
          ok: Boolean(feedback.ok),
          action: String(feedback.action || ''),
          message: String(feedback.message || ''),
          timestamp: feedback.timestamp || new Date().toISOString(),
        }
      : null,
  };
}

export function setContractStatus(state, status) {
  return {
    ...state,
    contractStatus: {
      ...state.contractStatus,
      ...(status || {}),
    },
  };
}

export function toggleHelpDrawer(state, open) {
  return {
    ...state,
    helpOpen: typeof open === 'boolean' ? open : !state.helpOpen,
  };
}

export function requestConfirmation(state, { action, label, params }) {
  return {
    ...state,
    pendingConfirmation: { action, label, params: params || {} },
  };
}

export function clearConfirmation(state) {
  return { ...state, pendingConfirmation: null };
}

export function markCacheEntry(state, cacheKey, { updatedAt, expiresAt, stale = false, seq = 0 }) {
  return {
    ...state,
    cacheMeta: {
      ...state.cacheMeta,
      [cacheKey]: { updatedAt, expiresAt, stale, seq },
    },
  };
}

export function invalidateCache(state, prefix = null) {
  const next = {};
  for (const [k, v] of Object.entries(state.cacheMeta || {})) {
    if (!prefix || k.startsWith(prefix)) {
      next[k] = { ...v, stale: true, expiresAt: 0 };
    } else {
      next[k] = v;
    }
  }
  return { ...state, cacheMeta: next };
}

export function isCacheFresh(state, cacheKey, nowMs = Date.now()) {
  const meta = state.cacheMeta?.[cacheKey];
  if (!meta || meta.stale) return false;
  return Number(meta.expiresAt || 0) > nowMs;
}

export function recordOperationResult(state, entry) {
  const current = Array.isArray(state.operationLog) ? state.operationLog : [];
  return {
    ...state,
    operationLog: [entry, ...current].slice(0, 30),
  };
}

export function partitionSandboxes(labsData) {
  const sandboxes = Array.isArray(labsData?.sandboxes) ? labsData.sandboxes : [];
  const states = Array.isArray(labsData?.provisionerStates) ? labsData.provisionerStates : [];
  const managedIds = new Set(states.map((s) => s.labId));

  const managed = [];
  const external = [];
  for (const sb of sandboxes) {
    const id = sb.name || sb.id;
    const stateMeta = states.find((s) => s.labId === id) || null;
    if (managedIds.has(id)) {
      managed.push({ ...sb, managed: true, provisionerState: stateMeta });
    } else {
      external.push({ ...sb, managed: false, provisionerState: null });
    }
  }
  for (const st of states) {
    if (!sandboxes.some((sb) => (sb.name || sb.id) === st.labId)) {
      managed.push({ name: st.labId, status: st.status || 'PLANNED', managed: true, provisionerState: st });
    }
  }
  return { managed, external };
}

/**
 * @fileoverview Entrypoint público FMA da feature `integrations/engineering-ui/`.
 *
 * Invariante: Zero dependências de SDK Docker Desktop, Node.js host APIs ou `tools/*`.
 * Reutilizável em Docker Desktop Extension, navegador (preview) e futuro painel nativo.
 */

export {
  badge,
  escapeHtml,
  renderContextualHelpDrawer,
  renderEnvironmentSelector,
  renderEvidenceViewer,
  renderJsonToggle,
  renderOperationPlan,
  renderOperationTimeline,
  renderProjectSelector,
  renderQualityGateStatus,
  renderTreeViewer,
  renderValidationResult,
  renderWaveTable,
  statusKind,
  valOrUnavailable,
} from './components/primitives.mjs';
export { COMPONENT_CATALOG, SECTION_DOCS } from './contracts/docs-registry.mjs';
export {
  CONTRACT_VERSION,
  DEFAULT_MAX_OUTPUT_BYTES,
  EFFECT_TYPES,
  getOperationSpec,
  isContractVersionCompatible,
  MIN_COMPATIBLE_CONTRACT_VERSION,
  OPERATION_CATALOG,
  SUPPORTED_CONTRACT_VERSIONS,
} from './contracts/operations.mjs';
export { DEVELOPMENT_WAVES, mergeWaveObservations, WAVE_STATUS } from './contracts/waves.mjs';
export { createMockAdapter } from './preview/mock-adapter.mjs';
export { createEngineeringController, SECTION_LOAD_PLAN } from './state/controller.mjs';
export {
  clearConfirmation,
  createInitialUiState,
  invalidateCache,
  isCacheFresh,
  LAB_DETAIL_TABS,
  markCacheEntry,
  OPERATIONAL_STATES,
  partitionSandboxes,
  recordOperationResult,
  requestConfirmation,
  selectLab,
  selectProject,
  selectTreeNode,
  selectWave,
  setActiveSection,
  setContractStatus,
  setEnvironmentFilter,
  setError,
  setExecutionFilter,
  setLabPlanForm,
  setLoading,
  setMutationFeedback,
  setOpLoading,
  setStructureFilter,
  toggleHelpDrawer,
  UI_SECTIONS,
} from './state/store.mjs';
export {
  renderActiveSection,
  renderArchitecture,
  renderDevelopment,
  renderDiagnostics,
  renderExecutions,
  renderExperiments,
  renderHost,
  renderImplementations,
  renderLabs,
  renderOverview,
  renderProjects,
  renderSettings,
  renderStructure,
  renderValidations,
} from './views/sections.mjs';

/**
 * @fileoverview Shim de retrocompatibilidade que reexporta estado e seletores puros
 * da biblioteca compartilhada `integrations/engineering-ui/`.
 */

export {
  clearConfirmation,
  createInitialUiState,
  LAB_DETAIL_TABS,
  partitionSandboxes,
  requestConfirmation,
  selectLab,
  setActiveSection,
  setEnvironmentFilter,
  setError,
  setLoading,
  UI_SECTIONS,
} from '../../engineering-ui/index.mjs';

/**
 * @fileoverview Shim de retrocompatibilidade que reexporta renderizadores seguros
 * da biblioteca compartilhada `integrations/engineering-ui/`.
 */

export {
  escapeHtml,
  renderActiveSection,
  renderDiagnostics,
  renderExecutions,
  renderExperiments,
  renderHost,
  renderLabs,
  renderOverview,
  renderProjects,
  renderSettings,
  renderValidations,
} from '../../engineering-ui/index.mjs';

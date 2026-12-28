/**
 * @fileoverview Interface pública FMA da feature `tools/labs/`.
 */

export { FORBIDDEN_HOST_INHERITANCE, getAgentAdapter } from './agent-adapters.mjs';
export { executeCommandLocals, planCommandLocals } from './command-locals.mjs';
export { compareProjectEnvironments } from './comparison.mjs';
export { buildEffectiveManifest, loadPrivateParamsFile, persistMinimalLabState, readMinimalLabStates, resolveLabPaths } from './config-resolver.mjs';
export { prepareLabContextPack } from './context-pack.mjs';
export { listExecutionSummaries } from './executions-summary.mjs';
export { evaluateComparability, listExperiments, saveExperimentRecord, validateExperimentRecord } from './experiments.mjs';
export { executeGitProvisioning, planGitProvisioning } from './git-provisioner.mjs';
export { captureMinimalLcp, classifyLocalResource, verifyLcpRestoration } from './lcp-minimal.mjs';
export {
  createLab,
  doctorLab,
  evaluateSafeReuse,
  execInLab,
  getLabContainers,
  getLabLogs,
  getLabProcesses,
  inspectLab,
  listLabTemplates,
  listLabs,
  openLab,
  planLab,
  removeLab,
  startLab,
  stopLab,
  verifyLab,
} from './manager.mjs';
export { collectLabObservability } from './observability.mjs';
export { resolveLabProfiles } from './profile-resolver.mjs';
export { buildSanitizedValidationEvidence, evaluateRequirementsCoverage, loadProjectRequirements } from './requirements.mjs';
export {
  detectProjectRuntimes,
  executeRuntimeBootstrap,
  planRuntimeBootstrap,
  validateRuntimeContract,
} from './runtime-bootstrap.mjs';
export { inspectSandboxContext } from './sandbox-inspector.mjs';
export { loadLabTemplate, validateEffectiveManifest, validateLabTemplate, validatePrivateParams } from './template-validator.mjs';
export { executeDirectTransfer, prepareSelectiveTransfer } from './transfer.mjs';

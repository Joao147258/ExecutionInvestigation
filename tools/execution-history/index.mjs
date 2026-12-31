/**
 * @fileoverview Interface pública da feature `tools/execution-history/`.
 *
 * Consumidores externos (CLI `bin/`, feature `tools/investigation/`, scripts)
 * devem importar exclusivamente a partir deste entrypoint público.
 */

export { discoverProjectConversations, listRegisteredWorkspaces } from './adapters/antigravity/discovery.mjs';
export {
  canonicalProjectId,
  CORE_VERSION,
  deriveWorkspaceIdentity,
  ensurePrivateDir,
  MANIFEST_FILENAME,
  resolveBootstrapConfig,
  validateBootstrapConfig,
} from './config.mjs';
export { safeRealpath, validateStopHookPayload } from './contracts/types.mjs';
export { planFormatAndNamingMigration } from './migration.mjs';
export { appendDiagnostic, runBootstrapPipeline } from './pipeline.mjs';
export { containsUnredactedSecret, sanitizeDiagnostic, sanitizeValue } from './processing/sanitizer.mjs';
export { recoverConversations } from './recovery.mjs';
export { reorganizeLegacyLayout } from './reorganize.mjs';
export { readJsonIfExists } from './storage/atomic.mjs';
export {
  filterEventsByMutedRanges,
  filterEventsForCutSection,
  getSessionCutState,
  isConversationMutedOrSealed,
  muteConversation,
  readMutedSessions,
  registerActiveSession,
  unmuteConversation,
} from './storage/muted-sessions.mjs';
export { reconcileStorage } from './storage/reconciler.mjs';
export { readRegistryReadOnly, renameConversationHistory } from './storage/registry.mjs';
export { resolveCanonicalCutRelPath } from './storage/structure.mjs';
export {
  filterEventsForSessionSegment,
  getActiveSessionSegment,
  getSegmentByLogicalId,
  NOVASE_COMMAND_MARKER,
  parseNovaseCommand,
  readSessionSplits,
  startNewLogicalSession,
} from './storage/session-splits.mjs';
export { verifyBootstrapStorage } from './storage/verifier.mjs';

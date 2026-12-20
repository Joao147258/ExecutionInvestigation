/**
 * @fileoverview Interface pública da feature `tools/execution-history/`.
 *
 * Consumidores externos (CLI `bin/`, feature `tools/investigation/`, scripts)
 * devem importar exclusivamente a partir deste entrypoint público.
 */

export { discoverProjectConversations, listRegisteredWorkspaces } from './adapters/antigravity/discovery.mjs';
export {
  CORE_VERSION,
  MANIFEST_FILENAME,
  resolveBootstrapConfig,
  validateBootstrapConfig,
} from './config.mjs';
export { runBootstrapPipeline } from './pipeline.mjs';
export { containsUnredactedSecret, sanitizeValue } from './processing/sanitizer.mjs';
export { readRegistryReadOnly } from './storage/registry.mjs';

/**
 * @fileoverview Interface pública da feature `tools/projects/`.
 */

export { readProjectCatalog, resolveCatalogPath, saveProjectCatalog } from './catalog.mjs';
export { runProjectDoctor } from './doctor.mjs';
export { scanProjectRoots } from './scanner.mjs';
export { inspectGitState } from './worktree.mjs';

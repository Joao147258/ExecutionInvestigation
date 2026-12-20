/**
 * @fileoverview Interface pública da camada transversal `tools/platform/`.
 *
 * Invariante FMA: `tools/platform/` nunca importa de `tools/<feature>`, `scripts/` ou `bin/`.
 */

export { getArgValue, getArgValues } from './cli-args.mjs';
export { verifyConfig } from './config-verifier.mjs';
export { extractModuleDependencies, tokenizeModuleSource, verifyFmaBoundaries } from './fma-verifier.mjs';
export {
  assertConfinedPath,
  assertExternalOutputDir,
  resolveXdgDirs,
  safeRealpath,
  validateSafeId,
  validateSafeSlug,
  writeFileAtomic,
} from './fs-safe.mjs';
export {
  applyLocalExclude,
  DEFAULT_LOCAL_EXCLUDE_RULES,
  planLocalExclude,
  resolveGitExcludePath,
} from './git-exclude.mjs';
export {
  checkCode,
  checkContainers,
  checkDocs,
  checkHarness,
  checkPortability,
  checkPublication,
  checkSecurity,
} from './quality-checks.mjs';
export { checkVersioningPolicy, matchPrivatePathRule } from './versioning-policy.mjs';

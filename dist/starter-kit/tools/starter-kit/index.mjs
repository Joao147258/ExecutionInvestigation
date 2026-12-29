/**
 * @fileoverview Entrypoint público FMA da feature `tools/starter-kit/`.
 */

export {
  DEFAULT_CORE_VERSION,
  DEV_BASE_CONFIG_NAME,
  DISTRIBUTION_MANIFEST_SCHEMA_VERSION,
  LEGACY_EXAMPLE_SKIP,
  LOCAL_MANIFEST_NAME,
  MODULE_DEPENDENCIES,
  VALID_MODULES,
} from './contracts/constants.mjs';

export {
  parseModules,
  resolveModuleDependencies,
  selectModuleEntries,
} from './composition/modules.mjs';

export {
  migrateLocalManifest,
} from './migration/manifest-migrator.mjs';

export {
  deriveProjectSlug,
  resolveBackupRoot,
  restoreBackup,
  saveBackupSnapshot,
  sha256File,
} from './ownership/backup.mjs';

export {
  buildStarterKit,
  loadDistributionManifest,
  resolveDistSourceRoot,
} from './distribution/builder.mjs';

export {
  runStarterKitInit,
} from './installation/installer.mjs';

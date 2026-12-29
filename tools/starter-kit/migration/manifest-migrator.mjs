/**
 * @fileoverview Migração de manifestos locais `.dev-base-manifest.json` entre versões.
 */

/**
 * Normaliza ou migra um manifesto local `.dev-base-manifest.json` para a estrutura v1.0.
 *
 * @param {object|null|undefined} manifest Objeto lido do disco.
 * @returns {object|null} Manifesto normalizado ou `null` quando inválido.
 */
export function migrateLocalManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') return null;
  if (!manifest.schemaVersion || manifest.schemaVersion === '1.0') {
    return {
      schemaVersion: '1.0',
      coreVersion: manifest.coreVersion || '0.0.0',
      modules: Array.isArray(manifest.modules) ? manifest.modules : ['base', 'validation'],
      managedFiles: manifest.managedFiles && typeof manifest.managedFiles === 'object' ? manifest.managedFiles : {},
      updatedAt: manifest.updatedAt || null,
    };
  }
  return manifest;
}

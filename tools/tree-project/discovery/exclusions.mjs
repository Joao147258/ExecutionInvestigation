/**
 * @fileoverview Regras determinísticas de exclusão para descoberta do TreeProject (`discovery/exclusions.mjs`).
 */

/** Diretórios técnicos/gerados excluídos por padrão em mapas públicos. */
export const DEFAULT_EXCLUDED_DIRS = Object.freeze([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  'target',
  '.next',
  '.nuxt',
  '.cache',
  'tmp',
  '.tmp',
]);

/** Diretórios locais privados excluídos quando `includePrivate` é falso. */
export const PRIVATE_EXCLUDED_DIRS = Object.freeze([
  '.local',
  '.vscode',
  '.idea',
]);

/** Arquivos locais privados excluídos quando `includePrivate` é falso. */
export const PRIVATE_EXCLUDED_FILES = Object.freeze([
  '.env',
  '.env.local',
  '.lab-context-pointer.md',
]);

/**
 * Cria um matcher determinístico de exclusão de caminhos relativos POSIX.
 *
 * @param {{ includePrivate?: boolean, excludePatterns?: string[] }} [options] Opções de exclusão.
 * @returns {{ shouldExclude: (relPath: string, name: string, isDir: boolean) => boolean, activeRules: object }} Matcher configurado.
 */
export function createExclusionMatcher({ includePrivate = false, excludePatterns = [] } = {}) {
  const excludedDirs = new Set(DEFAULT_EXCLUDED_DIRS);
  const excludedFiles = new Set();

  if (!includePrivate) {
    for (const d of PRIVATE_EXCLUDED_DIRS) excludedDirs.add(d);
    for (const f of PRIVATE_EXCLUDED_FILES) excludedFiles.add(f);
  }

  const normalizedPatterns = (excludePatterns || [])
    .map((p) => String(p).replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''))
    .filter(Boolean);

  const shouldExclude = (relPath, name, isDir) => {
    const cleanRel = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (isDir && excludedDirs.has(name)) {
      return true;
    }
    if (!isDir && excludedFiles.has(name)) {
      return true;
    }
    const segments = cleanRel.split('/').filter(Boolean);
    for (let i = 0; i < segments.length - (isDir ? 0 : 1); i += 1) {
      if (excludedDirs.has(segments[i])) return true;
    }
    if (!includePrivate && !isDir && (name.startsWith('.env.') && name !== '.env.example')) {
      return true;
    }
    for (const pat of normalizedPatterns) {
      if (cleanRel === pat || cleanRel.startsWith(`${pat}/`) || name === pat) {
        return true;
      }
    }
    return false;
  };

  return {
    shouldExclude,
    activeRules: {
      includePrivate,
      excludedDirs: [...excludedDirs].sort(),
      excludedFiles: [...excludedFiles].sort(),
      excludePatterns: [...normalizedPatterns].sort(),
    },
  };
}

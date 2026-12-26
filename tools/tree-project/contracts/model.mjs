/**
 * @fileoverview Contratos estruturais do TreeProject (`tools/tree-project/contracts/model.mjs`).
 *
 * Define versões de contrato, tipos de nós, modos de descoberta, classificações físicas
 * e validação de opções de entrada.
 */

/** Versão atual do schema estrutural do TreeProject. */
export const TREE_SCHEMA_VERSION = '1.0';

/** Versão do coletor determinístico do TreeProject. */
export const TREE_COLLECTOR_VERSION = '0.1.0';

/** Tipos suportados de nós estruturais. */
export const NODE_TYPES = Object.freeze([
  'project',
  'directory',
  'file',
  'symlink',
  'submodule',
]);

/** Modos de descoberta suportados pelo scanner. */
export const DISCOVERY_MODES = Object.freeze([
  'working-tree',
  'versioned',
  'scoped',
  'summary',
]);

/** Classificações físicas de recursos. */
export const RESOURCE_CLASSIFICATIONS = Object.freeze([
  'source',
  'test',
  'documentation',
  'configuration',
  'contract',
  'template',
  'script',
  'generated',
  'dependency',
  'integration',
  'private',
  'unknown',
]);

/** Origens possíveis de classificação física. */
export const CLASSIFICATION_ORIGINS = Object.freeze([
  'convention',
  'declared-rule',
  'explicit',
]);

/**
 * Valida e normaliza as opções de descoberta de árvore.
 *
 * @param {object} [options] Opções brutas de execução.
 * @returns {{ ok: boolean, status: 'PASS'|'BLOCKED', errors: string[], normalized: object }} Resultado validado.
 */
export function validateTreeOptions(options = {}) {
  const errors = [];
  const target = typeof options.target === 'string' && options.target.trim() ? options.target.trim() : null;
  if (!target) {
    errors.push('MISSING_TARGET');
  }

  const mode = options.mode ? String(options.mode).trim() : 'working-tree';
  if (!DISCOVERY_MODES.includes(mode)) {
    errors.push(`INVALID_DISCOVERY_MODE:${mode}`);
  }

  const subpath = typeof options.subpath === 'string' && options.subpath.trim() ? options.subpath.trim() : null;
  if (mode === 'scoped' && !subpath) {
    errors.push('SCOPED_MODE_REQUIRES_SUBPATH');
  }

  let maxDepth = null;
  if (options.maxDepth !== undefined && options.maxDepth !== null && options.maxDepth !== '') {
    const parsed = Number(options.maxDepth);
    if (!Number.isInteger(parsed) || parsed < 0) {
      errors.push(`INVALID_MAX_DEPTH:${options.maxDepth}`);
    } else {
      maxDepth = parsed;
    }
  } else if (mode === 'summary') {
    maxDepth = 2;
  }

  const includePrivate = Boolean(options.includePrivate);
  const includeHashes = Boolean(options.includeHashes);
  const excludePatterns = Array.isArray(options.excludePatterns)
    ? options.excludePatterns.map((p) => String(p).trim()).filter(Boolean)
    : [];

  return {
    ok: errors.length === 0,
    status: errors.length === 0 ? 'PASS' : 'BLOCKED',
    errors,
    normalized: {
      target,
      mode,
      subpath,
      maxDepth,
      includePrivate,
      includeHashes,
      excludePatterns,
    },
  };
}

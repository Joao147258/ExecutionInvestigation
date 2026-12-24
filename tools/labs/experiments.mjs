/**
 * @fileoverview Contrato declarativo de experimentos e comparabilidade de modelos (`tools/labs/experiments.mjs`).
 *
 * Não inventa métricas ausentes e exige identificação explícita de custos estimados.
 */

import fs from 'node:fs';
import path from 'node:path';
import { validateSafeId, writeFileAtomic } from '../platform/index.mjs';
import { sanitizeValue } from '../execution-history/index.mjs';

/**
 * Valida um registro de experimento v1.0.
 *
 * @param {any} exp
 */
export function validateExperimentRecord(exp) {
  const errors = [];
  if (!exp || typeof exp !== 'object' || Array.isArray(exp)) {
    return { ok: false, errors: ['EXPERIMENT_NOT_OBJECT'] };
  }
  if (exp.schemaVersion !== '1.0') errors.push('INVALID_SCHEMA_VERSION');
  try {
    validateSafeId(exp.id);
  } catch {
    errors.push('INVALID_EXPERIMENT_ID');
  }

  for (const field of ['objective', 'task', 'project', 'environment', 'baseRef', 'model', 'provider', 'agent']) {
    if (typeof exp[field] !== 'string' || !exp[field].trim()) {
      errors.push(`MISSING_FIELD:${field}`);
    }
  }
  if (!Array.isArray(exp.acceptanceCriteria) || exp.acceptanceCriteria.length === 0) {
    errors.push('ACCEPTANCE_CRITERIA_REQUIRED');
  }
  if (exp.cost && exp.cost.estimated === true) {
    if (typeof exp.cost.source !== 'string' || !exp.cost.source.trim() || typeof exp.cost.referenceDate !== 'string') {
      errors.push('ESTIMATED_COST_SOURCE_AND_DATE_REQUIRED');
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Salva registro de experimento sanitizado em `stateDir/experiments/<id>.json` (`0o600`).
 */
export function saveExperimentRecord(stateDir, exp) {
  const validation = validateExperimentRecord(exp);
  if (!validation.ok) {
    return { ok: false, errors: validation.errors };
  }
  const dir = path.join(stateDir, 'experiments');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const filePath = path.join(dir, `${exp.id}.json`);
  const sanitized = sanitizeValue(exp, { profile: 'external' }).sanitized;
  writeFileAtomic(filePath, `${JSON.stringify(sanitized, null, 2)}\n`, { mode: 0o600 });
  return { ok: true, path: filePath, experiment: sanitized };
}

/**
 * Lista experimentos gravados em `stateDir/experiments/`.
 */
export function listExperiments(stateDir) {
  if (!stateDir) return [];
  const dir = path.join(stateDir, 'experiments');
  if (!fs.existsSync(dir)) return [];
  const items = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.json')) continue;
    try {
      items.push(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
    } catch {
      // Ignora arquivo corrompido
    }
  }
  return items;
}

/**
 * Avalia se dois experimentos são comparáveis sob condições equivalentes.
 */
export function evaluateComparability(expA, expB) {
  const differences = [];
  const warnings = [];

  if (expA?.task !== expB?.task) differences.push('DIFFERENT_TASK');
  if (expA?.baseRef !== expB?.baseRef) differences.push('DIFFERENT_BASE_REF');
  if (JSON.stringify(expA?.acceptanceCriteria || []) !== JSON.stringify(expB?.acceptanceCriteria || [])) {
    differences.push('DIFFERENT_ACCEPTANCE_CRITERIA');
  }
  if (expA?.environment !== expB?.environment) warnings.push('DIFFERENT_ENVIRONMENT');
  if (JSON.stringify(expA?.config || {}) !== JSON.stringify(expB?.config || {})) {
    warnings.push('DIFFERENT_MODEL_OR_EFFORT_CONFIG');
  }
  if (Boolean(expA?.humanInterventions) !== Boolean(expB?.humanInterventions)) {
    warnings.push('DIFFERENT_HUMAN_INTERVENTIONS');
  }
  if (Boolean(expA?.cacheWarm) !== Boolean(expB?.cacheWarm)) {
    warnings.push('DIFFERENT_CACHE_CONDITIONS');
  }

  return {
    comparable: differences.length === 0,
    differences,
    warnings,
  };
}

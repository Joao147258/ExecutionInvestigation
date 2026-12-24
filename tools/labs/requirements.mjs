/**
 * @fileoverview Contrato opcional de requisitos funcionais e não funcionais (RF/RNF)
 * e consolidação de evidências sanitizadas de homologação (`tools/labs/requirements.mjs`).
 *
 * Nunca atribui PASS a um requisito apenas porque testes passaram sem vínculo explícito.
 */

import fs from 'node:fs';
import path from 'node:path';
import { safeRealpath } from '../platform/index.mjs';
import { sanitizeValue } from '../execution-history/index.mjs';

/**
 * Carrega requisitos opcionais declarados no projeto (`requirements.json` ou `docs/requirements.json`).
 *
 * @param {string} projectRoot
 */
export function loadProjectRequirements(projectRoot) {
  const real = safeRealpath(projectRoot);
  if (!real.real) {
    return { ok: false, present: false, status: 'BLOCKED', requirements: [], errors: [`TARGET_NOT_FOUND:${real.status}`] };
  }
  const candidates = [
    path.join(real.real, 'requirements.json'),
    path.join(real.real, 'docs', 'requirements.json'),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    return { ok: true, present: false, status: 'NOT_APPLICABLE', path: null, requirements: [], errors: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(found, 'utf8'));
    const list = Array.isArray(parsed?.requirements) ? parsed.requirements : (Array.isArray(parsed) ? parsed : []);
    return { ok: true, present: true, status: 'PASS', path: found, requirements: list, errors: [] };
  } catch (err) {
    return { ok: false, present: true, status: 'FAIL', path: found, requirements: [], errors: [`INVALID_REQUIREMENTS_JSON:${err.message}`] };
  }
}

/**
 * Avalia cobertura explícita de requisitos contra resultados de validação.
 *
 * @param {{
 *   requirements: Array<{ id: string, type?: string, title?: string, acceptanceCriteria?: string, linkedVerifiers?: string[] }>,
 *   validationResults?: Array<{ id: string, ok?: boolean, status?: string, exitCode?: number }>,
 *   commit?: string|null,
 *   environment?: string
 * }} options
 */
export function evaluateRequirementsCoverage({
  requirements = [],
  validationResults = [],
  commit = null,
  environment = 'host',
}) {
  const byId = new Map(validationResults.map((v) => [v.id, v]));
  const items = [];

  for (const req of requirements) {
    const links = Array.isArray(req.linkedVerifiers) ? req.linkedVerifiers.filter(Boolean) : [];
    if (links.length === 0) {
      items.push({
        id: req.id,
        type: req.type || 'RF',
        title: req.title || req.id,
        acceptanceCriteria: req.acceptanceCriteria || null,
        linkedVerifiers: [],
        status: 'UNLINKED',
        explicitEvidence: false,
        commit,
        environment,
      });
      continue;
    }

    const matched = links.map((vId) => byId.get(vId)).filter(Boolean);
    let status = 'NOT_RUN';
    if (matched.length === links.length) {
      const anyFail = matched.some((m) => m.status === 'FAIL' || m.status === 'ERROR' || m.ok === false);
      const anyBlocked = matched.some((m) => m.status === 'BLOCKED');
      if (anyFail) status = 'FAIL';
      else if (anyBlocked) status = 'BLOCKED';
      else status = 'PASS';
    } else if (matched.length > 0) {
      const anyFail = matched.some((m) => m.status === 'FAIL' || m.status === 'ERROR' || m.ok === false);
      status = anyFail ? 'FAIL' : 'PARTIAL';
    }

    items.push({
      id: req.id,
      type: req.type || 'RF',
      title: req.title || req.id,
      acceptanceCriteria: req.acceptanceCriteria || null,
      linkedVerifiers: links,
      matchedCount: matched.length,
      status,
      explicitEvidence: matched.length === links.length && status === 'PASS',
      commit,
      environment,
    });
  }

  return {
    ok: true,
    total: items.length,
    passed: items.filter((i) => i.status === 'PASS').length,
    failed: items.filter((i) => i.status === 'FAIL').length,
    unlinked: items.filter((i) => i.status === 'UNLINKED').length,
    notRun: items.filter((i) => i.status === 'NOT_RUN').length,
    items,
  };
}

/**
 * Consolida evidência mínima e sanitizada de validação (sem transcripts, prompts ou configs privadas).
 */
export function buildSanitizedValidationEvidence({
  project,
  environment = 'host',
  commit = null,
  validationResults = [],
  requirementsEvaluation = null,
  timestamp = new Date().toISOString(),
}) {
  const raw = {
    schemaVersion: '1.0',
    kind: 'validation-evidence',
    project: String(project || 'unknown'),
    environment,
    commit,
    timestamp,
    validations: validationResults.map((v) => ({
      id: v.id,
      status: v.status || (v.ok ? 'PASS' : 'FAIL'),
      exitCode: v.exitCode ?? null,
      durationMs: v.durationMs ?? null,
    })),
    requirements: requirementsEvaluation
      ? {
          total: requirementsEvaluation.total,
          passed: requirementsEvaluation.passed,
          failed: requirementsEvaluation.failed,
          unlinked: requirementsEvaluation.unlinked,
          notRun: requirementsEvaluation.notRun,
        }
      : null,
  };

  return sanitizeValue(raw, { profile: 'external' }).sanitized;
}

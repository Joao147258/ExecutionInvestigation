/**
 * @fileoverview Entrypoint público FMA da feature `tools/validation/`.
 *
 * Centraliza a política declarativa e os validadores determinísticos de
 * documentação inline (`QG-INLINE`), consistência documental, skills (`QG-SKILL`),
 * harness (`QG-HARN`), scripts (`QG-SCRIPT`) e metaverificação (`QG-META`).
 */

import {
  buildValidationReport,
  DEFAULT_VALIDATION_POLICY,
  isStrictPath,
  loadValidationPolicy,
  RULE_CATALOG,
  VALIDATION_POLICY_SCHEMA_VERSION,
} from './contracts/policy.mjs';
import { validateDocumentationConsistency } from './documentation/consistency-validator.mjs';
import { validateInlineDocumentation } from './documentation/inline-validator.mjs';
import { validateHarnessGovernance } from './harness/harness-validator.mjs';
import { runMetaverification } from './metaverification/meta-runner.mjs';
import { validateScripts } from './scripts/script-validator.mjs';
import { validateSkills } from './skills/skill-validator.mjs';
import { validateWorkflows } from './workflows/workflow-validator.mjs';

export {
  buildValidationReport,
  DEFAULT_VALIDATION_POLICY,
  isStrictPath,
  loadValidationPolicy,
  RULE_CATALOG,
  runMetaverification,
  validateDocumentationConsistency,
  validateHarnessGovernance,
  validateInlineDocumentation,
  validateScripts,
  validateSkills,
  validateWorkflows,
  VALIDATION_POLICY_SCHEMA_VERSION,
};

/**
 * Consolida um resumo estruturado de governança documental, skills, scripts e metaverificação
 * para consumo por CLI e pela Engineering UI / extensão Docker Desktop.
 *
 * @param {{ target: string, includeMeta?: boolean }} options Parâmetros com diretório raiz e inclusão opcional de `QG-META`.
 * @returns {object} Resumo consolidado de governança e métricas de cobertura por dimensão.
 */
export function runGovernanceSummary({ target, includeMeta = true }) {
  const inline = validateInlineDocumentation({ target });
  const consistency = validateDocumentationConsistency({ target });
  const skills = validateSkills({ target });
  const scripts = validateScripts({ target });
  const workflows = validateWorkflows({ target });
  const meta = includeMeta ? runMetaverification() : null;

  const ok = inline.ok && consistency.ok && skills.ok && scripts.ok && workflows.ok && (meta ? meta.ok : true);
  return {
    ok,
    status: ok ? 'PASS' : 'FAIL',
    target,
    timestamp: new Date().toISOString(),
    gates: {
      'QG-INLINE': { status: inline.status, ok: inline.ok, coverage: inline.coverage, errorCount: inline.errors.length, debtCount: inline.baselineDebt.length },
      'QG-DOCS-CONSISTENCY': { status: consistency.status, ok: consistency.ok, coverage: consistency.coverage, errorCount: consistency.errors.length },
      'QG-SKILL': { status: skills.status, ok: skills.ok, coverage: skills.coverage, errorCount: skills.errors.length },
      'QG-SCRIPT': { status: scripts.status, ok: scripts.ok, coverage: scripts.coverage, errorCount: scripts.errors.length, debtCount: scripts.baselineDebt.length },
      'QG-CI': { status: workflows.status, ok: workflows.ok, coverage: workflows.coverage, errorCount: workflows.errors.length },
      ...(meta ? { 'QG-META': { status: meta.status, ok: meta.ok, coverage: meta.coverage } } : {}),
    },
    violations: [
      ...inline.errors.map((e) => ({ ...e, gate: 'QG-INLINE' })),
      ...consistency.errors.map((e) => ({ ...e, gate: 'QG-DOCS-CONSISTENCY' })),
      ...skills.errors.map((e) => ({ ...e, gate: 'QG-SKILL' })),
      ...scripts.errors.map((e) => ({ ...e, gate: 'QG-SCRIPT' })),
      ...workflows.errors.map((e) => ({ ...e, gate: 'QG-CI' })),
      ...(meta ? meta.errors.map((e) => ({ ...e, gate: 'QG-META' })) : []),
    ],
  };
}

/**
 * @fileoverview Validador de governança do Harness (`QG-HARN`): `AGENTS.md`,
 * definições de agentes, `.agents/hooks.json` e integridade das skills associadas.
 */

import fs from 'node:fs';
import path from 'node:path';
import { checkHarness } from '../../platform/index.mjs';
import { buildValidationReport } from '../contracts/policy.mjs';
import { validateSkills } from '../skills/skill-validator.mjs';

/**
 * Executa a validação completa do Harness de agentes, hooks, `AGENTS.md` e skills.
 *
 * @param {{ target: string }} options Opções com o diretório raiz do projeto.
 * @returns {object} Relatório consolidado do harness preservando compatibilidade com `QG-HARN`.
 */
export function validateHarnessGovernance({ target }) {
  const root = path.resolve(target);
  const base = checkHarness({ target: root });
  if (base.status === 'BLOCKED') {
    return { gateId: 'QG-HARN', ...base };
  }

  const errors = Array.isArray(base.errors) ? [...base.errors] : [];
  const warnings = [];

  const agentsMdPath = path.join(root, 'AGENTS.md');
  if (!fs.existsSync(agentsMdPath)) {
    warnings.push({ file: 'AGENTS.md', rule: 'HARN-AGENTS-MD-MISSING', message: 'AGENTS.md não encontrado no alvo.' });
  } else {
    const content = fs.readFileSync(agentsMdPath, 'utf8');
    const withoutFences = content.replace(/```[\s\S]*?```/g, '');
    const linkRe = /\[[^\]]*\]\(([^)]+)\)/g;
    let m;
    while ((m = linkRe.exec(withoutFences)) !== null) {
      const href = m[1].trim();
      if (!href || href.startsWith('http://') || href.startsWith('https://') || href.startsWith('#')) continue;
      const clean = href.split('#')[0].split('?')[0];
      if (clean && !fs.existsSync(path.resolve(root, clean))) {
        errors.push({ file: 'AGENTS.md', rule: 'HARN-BROKEN-LINK', target: href });
      }
    }
  }

  const skillReport = validateSkills({ target: root });
  if (skillReport.status === 'FAIL') {
    errors.push(...skillReport.errors);
  }
  warnings.push(...(skillReport.warnings || []));

  if (base.status === 'NOT_APPLICABLE' && errors.length === 0 && !fs.existsSync(agentsMdPath)) {
    return { gateId: 'QG-HARN', status: 'NOT_APPLICABLE', ok: true, target: root, errors: [], warnings };
  }

  return buildValidationReport({
    gateId: 'QG-HARN',
    target: root,
    errors,
    warnings,
    coverage: {
      checkedAgents: base.checkedAgents || 0,
      checkedSkills: skillReport.coverage?.totalSkills || 0,
      validSkills: skillReport.coverage?.validSkills || 0,
    },
  });
}

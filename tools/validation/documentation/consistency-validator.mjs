/**
 * @fileoverview Validador de consistência factual entre documentação e implementação (`CONS-001`..`CONS-004`).
 *
 * Verifica cobertura de READMEs de features declaradas em `fma.config.json`,
 * correspondência entre Quality Gates e documentação, subcomandos CLI em `bin/dev-base.mjs`
 * e ausência de placeholders proibidos na documentação pública.
 */

import fs from 'node:fs';
import path from 'node:path';
import { buildValidationReport, loadValidationPolicy } from '../contracts/policy.mjs';

/**
 * Valida a consistência factual entre manifestos/código e documentação pública do projeto.
 *
 * @param {{ target: string }} options Opções contendo o diretório raiz do projeto.
 * @returns {object} Relatório estruturado de consistência documental e cobertura de módulos.
 */
export function validateDocumentationConsistency({ target }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return { gateId: 'QG-DOCS-CONSISTENCY', status: 'BLOCKED', ok: false, target: root, errors: [{ rule: 'TARGET_NOT_FOUND' }] };
  }

  const { policy } = loadValidationPolicy(root);
  const placeholders = policy.documentation?.forbiddenPlaceholders || ['TODO', 'TBD', 'FIXME', '{{', '<!-- Preencher'];
  const errors = [];
  const warnings = [];
  let checkedModules = 0;
  let coveredModules = 0;

  // CONS-001: features registradas em fma.config.json devem possuir README.md substantivo
  const fmaPath = path.join(root, 'fma.config.json');
  if (fs.existsSync(fmaPath)) {
    try {
      const fma = JSON.parse(fs.readFileSync(fmaPath, 'utf8'));
      const featureEntries = [
        ...(fma.layers?.platform || []).map((p) => ({ name: 'platform', root: p })),
        ...(fma.layers?.features || []).map((f) => (typeof f === 'string' ? { name: path.basename(f), root: f } : f)),
      ];
      for (const feat of featureEntries) {
        checkedModules += 1;
        const readmePath = path.join(root, feat.root, 'README.md');
        if (!fs.existsSync(readmePath)) {
          errors.push({ file: `${feat.root}/README.md`, rule: 'CONS-001', message: `Módulo "${feat.name}" sem README.md.` });
          continue;
        }
        const md = fs.readFileSync(readmePath, 'utf8');
        if (md.trim().length < 80) {
          warnings.push({ file: `${feat.root}/README.md`, rule: 'CONS-001', message: `README.md de "${feat.name}" muito curto.` });
        } else {
          coveredModules += 1;
        }
        if (placeholders.some((ph) => md.includes(ph))) {
          errors.push({ file: `${feat.root}/README.md`, rule: 'CONS-004', message: 'Placeholder proibido em README de módulo.' });
        }
      }
    } catch (err) {
      errors.push({ file: 'fma.config.json', rule: 'CONS-001', message: err.message });
    }
  }

  // CONS-002: subcomandos principais em bin/dev-base.mjs vs docs/reference/cli-contracts.md
  const devBasePath = path.join(root, 'bin', 'dev-base.mjs');
  const cliDocPath = path.join(root, 'docs', 'reference', 'cli-contracts.md');
  if (fs.existsSync(devBasePath) && fs.existsSync(cliDocPath)) {
    const cliSrc = fs.readFileSync(devBasePath, 'utf8');
    const docSrc = fs.readFileSync(cliDocPath, 'utf8');
    const groups = [...cliSrc.matchAll(/if\s*\(group\s*===\s*'([a-z-]+)'\)/g)].map((m) => m[1]);
    for (const g of groups) {
      if (!docSrc.includes(g)) {
        warnings.push({
          file: 'docs/reference/cli-contracts.md',
          rule: 'CONS-002',
          message: `Grupo CLI "${g}" presente em bin/dev-base.mjs mas ausente de cli-contracts.md.`,
        });
      }
    }
  }

  // CONS-003: Quality Gates em verify-all.mjs vs docs/how-to/quality-gates.md
  const verifyAllPath = path.join(root, 'scripts', 'verify-all.mjs');
  const qgDocPath = path.join(root, 'docs', 'how-to', 'quality-gates.md');
  if (fs.existsSync(verifyAllPath) && fs.existsSync(qgDocPath)) {
    const verifyAllSrc = fs.readFileSync(verifyAllPath, 'utf8');
    const qgDocSrc = fs.readFileSync(qgDocPath, 'utf8');
    const gateIds = [...new Set([...verifyAllSrc.matchAll(/['"](QG-[A-Z]+)['"]/g)].map((x) => x[1]))];
    for (const gateId of gateIds) {
      if (!qgDocSrc.includes(gateId)) {
        errors.push({
          file: 'docs/how-to/quality-gates.md',
          rule: 'CONS-003',
          message: `Quality Gate "${gateId}" não documentado em quality-gates.md.`,
        });
      }
    }
  }

  return buildValidationReport({
    gateId: 'QG-DOCS-CONSISTENCY',
    target: root,
    errors,
    warnings,
    coverage: {
      checkedModules,
      coveredModules,
      moduleCoverageRatio: checkedModules > 0 ? Number((coveredModules / checkedModules).toFixed(4)) : 1,
    },
  });
}

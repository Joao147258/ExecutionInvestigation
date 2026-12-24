/**
 * @fileoverview Validador contratual e sintático de scripts operacionais (`QG-SCRIPT`: `SCR-001`..`SCR-010`).
 *
 * Classifica scripts por finalidade (`entrypoint`, `wrapper`, `hook`, `build`, `verifier`, `utility`),
 * verifica responsabilidade declarada, sintaxe (`.mjs`, `.js`, `.sh`), ausência de caminhos pessoais,
 * tratamento mínimo de falhas e emite matriz explícita de cobertura tecnológica.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { buildValidationReport, isStrictPath, loadValidationPolicy } from '../contracts/policy.mjs';

const PERSONAL_PATH_RE = /(?:\/home\/[a-zA-Z0-9._-]+\/|\/Users\/[a-zA-Z0-9._-]+\/|C:\\Users\\[a-zA-Z0-9._-]+\\)/;

function classifyScript(rel) {
  if (rel.startsWith('bin/')) return 'entrypoint';
  if (rel.includes('/host/') || rel.endsWith('.sh')) return 'wrapper';
  if (rel.includes('on-') || rel.includes('hook')) return 'hook';
  if (rel.includes('build-')) return 'build';
  if (rel.includes('verify-')) return 'verifier';
  return 'utility';
}

function collectScripts(root) {
  const dirs = ['bin', 'scripts', 'integrations/docker-desktop-extension/host', 'integrations/engineering-ui/preview'];
  const out = [];
  for (const d of dirs) {
    const abs = path.join(root, d);
    if (!fs.existsSync(abs)) continue;
    const walk = (cur) => {
      for (const entry of fs.readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const full = path.join(cur, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile() && /\.(?:mjs|js|sh)$/.test(entry.name)) {
          const rel = path.relative(root, full).replace(/\\/g, '/');
          if (d.includes('preview') && entry.name !== 'serve.mjs') continue;
          out.push({ full, rel, kind: classifyScript(rel), ext: path.extname(entry.name) });
        }
      }
    };
    walk(abs);
  }
  return out;
}

/**
 * Valida contratos operacionais, sintaxe e portabilidade de scripts em `bin/`, `scripts/` e hosts.
 *
 * @param {{ target: string, strict?: boolean, files?: string[] }} options Opções com diretório raiz e lista opcional de scripts.
 * @returns {object} Relatório estruturado com classificação por script, violações e cobertura tecnológica.
 * @remarks Executa `node --check` e `sh -n` em modo somente leitura sobre os scripts descobertos.
 */
export function validateScripts({ target, strict = false, files = null }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return { gateId: 'QG-SCRIPT', status: 'BLOCKED', ok: false, target: root, errors: [{ rule: 'TARGET_NOT_FOUND' }] };
  }

  const { policy } = loadValidationPolicy(root);
  const scripts = files
    ? files.map((f) => ({ full: path.resolve(root, f), rel: f.replace(/\\/g, '/'), kind: classifyScript(f), ext: path.extname(f) })).filter((s) => fs.existsSync(s.full))
    : collectScripts(root);

  const errors = [];
  const baselineDebt = [];
  const warnings = [];
  let checkedJs = 0;
  let checkedSh = 0;

  const pushFinding = (rel, finding) => {
    const strictFile = strict || isStrictPath(rel, policy);
    if (finding.severity === 'error' && (strictFile || finding.alwaysBlock)) {
      errors.push({ file: rel, ...finding });
    } else if (finding.severity === 'error') {
      baselineDebt.push({ file: rel, ...finding });
    } else {
      warnings.push({ file: rel, ...finding });
    }
  };

  for (const s of scripts) {
    const content = fs.readFileSync(s.full, 'utf8');
    const lines = content.split(/\r?\n/);

    // SCR-005: caminho pessoal hardcoded
    if (PERSONAL_PATH_RE.test(content) && !content.includes('<user>')) {
      pushFinding(s.rel, { rule: 'SCR-005', severity: 'error', alwaysBlock: true, message: 'Caminho pessoal hardcoded detectado.' });
    }

    if (s.ext === '.sh') {
      checkedSh += 1;
      const shSyntax = spawnSync('sh', ['-n', s.full], { encoding: 'utf8' });
      if (shSyntax.status !== 0) {
        pushFinding(s.rel, { rule: 'SCR-002', severity: 'error', alwaysBlock: true, message: (shSyntax.stderr || 'Erro de sintaxe sh').trim() });
      }
      if (!lines.slice(0, 12).some((l) => /^#\s+\S{4,}/.test(l))) {
        pushFinding(s.rel, { rule: 'SCR-001', severity: 'error', message: 'Script shell sem responsabilidade declarada no cabeçalho.' });
      }
      if (!/\bset\s+-[a-zA-Z]*e/.test(content)) {
        pushFinding(s.rel, { rule: 'SCR-008', severity: 'warning', message: 'Script shell sem set -e / set -eu.' });
      }
    } else {
      checkedJs += 1;
      const jsSyntax = spawnSync(process.execPath, ['--check', s.full], { encoding: 'utf8' });
      if (jsSyntax.status !== 0) {
        pushFinding(s.rel, { rule: 'SCR-002', severity: 'error', alwaysBlock: true, message: (jsSyntax.stderr || 'Erro de sintaxe JS').trim() });
      }
      if (!/@fileoverview\b/.test(content)) {
        pushFinding(s.rel, { rule: 'SCR-001', severity: 'error', message: 'Script JS/ESM sem @fileoverview declarando responsabilidade.' });
      }
      if (s.kind === 'verifier' && lines.length > 60 && !s.rel.endsWith('verify-all.mjs') && !s.rel.endsWith('verify-template.mjs') && !s.rel.endsWith('verify-distributions.mjs') && !s.rel.endsWith('verify-integration.mjs')) {
        pushFinding(s.rel, { rule: 'SCR-010', severity: 'warning', message: `Wrapper verificador extenso (${lines.length} linhas); avaliar extração para feature.` });
      }
    }
  }

  return buildValidationReport({
    gateId: 'QG-SCRIPT',
    target: root,
    errors,
    baselineDebt,
    warnings,
    coverage: {
      totalScripts: scripts.length,
      checkedJs,
      checkedSh,
      byKind: scripts.reduce((acc, s) => ({ ...acc, [s.kind]: (acc[s.kind] || 0) + 1 }), {}),
      technologyCoverage: policy.technologyCoverage,
    },
  });
}

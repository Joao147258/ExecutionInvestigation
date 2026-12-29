/**
 * @fileoverview Validador determinístico de workflows do GitHub Actions (`QG-CI` / `PV-06`).
 *
 * Verifica arquivos `.github/workflows/*.{yml,yaml}` contra dependências de caminhos
 * locais/privados e violações de segurança do GitHub Actions (`CI-001`..`CI-007`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { buildValidationReport } from '../contracts/policy.mjs';

const PERSONAL_UNIX_RE = new RegExp('(?:^|[\\s"\'=:(\\[])/(?:home|Users)/([A-Za-z0-9._-]+)', 'g');
const PERSONAL_WIN_RE = new RegExp('(?:^|[\\s"\'=])C:\\\\Users\\\\([A-Za-z0-9._-]+)', 'gi');
const LOCAL_PRIVATE_RE = new RegExp(
  '(?:~|\\$HOME|\\$\\{HOME\\})/\\.(?:ambiente|gemini|agents|local/bin)\\b|(?:^|[\\s"\'=/])\\.local/',
  'g',
);
const USES_ACTION_RE = /^\s*(?:-\s*)?uses:\s*["']?([^"'\s#]+)["']?/;
const SHA_PIN_RE = /@[0-9a-f]{40}$/;
const PERMISSIONS_LINE_RE = /^\s*permissions\s*:/m;
const PERMISSIONS_WRITE_ALL_RE = /^\s*permissions\s*:\s*["']?(?:write-all|write)["']?\s*(?:#.*)?$/m;
const SELF_HOSTED_RE = /^\s*(?:-\s*)?runs-on\s*:.*self-hosted/i;
const TIMEOUT_RE = /^\s*timeout-minutes\s*:/m;
const UNTRUSTED_EVENT_RE = /\$\{\{\s*github\.(?:event\.(?:issue\.(?:title|body)|pull_request\.(?:title|body)|comment\.body)|head_ref)\b/;

function makeViolation(file, line, rule, message) {
  return { file, line, rule, severity: 'error', message };
}

function checkWorkflowContent(relFile, content) {
  const errors = [];
  const lines = content.split(/\r?\n/);

  if (!PERMISSIONS_LINE_RE.test(content)) {
    errors.push(makeViolation(relFile, 1, 'CI-004', 'Workflow sem bloco explícito `permissions:`.'));
  } else if (PERMISSIONS_WRITE_ALL_RE.test(content)) {
    errors.push(makeViolation(relFile, 1, 'CI-004', 'Workflow utiliza `permissions: write-all` ou `write`.'));
  }

  if (!TIMEOUT_RE.test(content)) {
    errors.push(makeViolation(relFile, 1, 'CI-007', 'Workflow sem `timeout-minutes:` definido.'));
  }

  let inRunBlock = false;
  let runIndent = -1;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const lineNo = i + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const indent = raw.search(/\S/);
    if (inRunBlock && indent <= runIndent && !trimmed.startsWith('|') && !trimmed.startsWith('>')) {
      inRunBlock = false;
      runIndent = -1;
    }

    // CI-001: Caminhos pessoais (permite placeholders <user> e /home/runner do GitHub Actions)
    PERSONAL_UNIX_RE.lastIndex = 0;
    let m;
    while ((m = PERSONAL_UNIX_RE.exec(raw)) !== null) {
      const user = m[1];
      if (user !== 'runner' && !raw.includes('<user>')) {
        errors.push(makeViolation(relFile, lineNo, 'CI-001', `Caminho pessoal detectado no workflow: ${m[0].trim()}.`));
      }
    }
    PERSONAL_WIN_RE.lastIndex = 0;
    while ((m = PERSONAL_WIN_RE.exec(raw)) !== null) {
      if (!raw.includes('<user>')) {
        errors.push(makeViolation(relFile, lineNo, 'CI-001', `Caminho pessoal Windows detectado no workflow: ${m[0].trim()}.`));
      }
    }

    // CI-002: Dependências locais privadas
    LOCAL_PRIVATE_RE.lastIndex = 0;
    if (LOCAL_PRIVATE_RE.test(raw)) {
      errors.push(makeViolation(relFile, lineNo, 'CI-002', 'Workflow referencia diretório privado ou local da máquina do desenvolvedor.'));
    }

    // CI-003: SHA pinning em uses:
    const usesMatch = USES_ACTION_RE.exec(raw);
    if (usesMatch) {
      const targetRef = usesMatch[1];
      if (!targetRef.startsWith('./') && !targetRef.startsWith('docker://') && !SHA_PIN_RE.test(targetRef)) {
        errors.push(makeViolation(relFile, lineNo, 'CI-003', `Action "${targetRef}" deve ser fixada por SHA completo de 40 caracteres.`));
      }
    }

    // CI-006: Runner self-hosted
    if (SELF_HOSTED_RE.test(raw)) {
      errors.push(makeViolation(relFile, lineNo, 'CI-006', 'Uso de runner `self-hosted` não permitido em workflows portáveis.'));
    }

    // CI-005: Interpolação direta de entrada não confiável em run:
    const isRunLine = /^\s*(?:-\s*)?run\s*:/.test(raw);
    if (isRunLine) {
      if (/\|\s*$|>\s*$/.test(trimmed)) {
        inRunBlock = true;
        runIndent = indent;
      }
      if (UNTRUSTED_EVENT_RE.test(raw)) {
        errors.push(makeViolation(relFile, lineNo, 'CI-005', 'Interpolação direta de entrada não confiável do evento em `run:`.'));
      }
    } else if (inRunBlock && UNTRUSTED_EVENT_RE.test(raw)) {
      errors.push(makeViolation(relFile, lineNo, 'CI-005', 'Interpolação direta de entrada não confiável do evento em bloco `run:`.'));
    }
  }

  return errors;
}

/**
 * Valida todos os workflows do GitHub Actions em `.github/workflows/*.{yml,yaml}` no diretório alvo.
 *
 * @param {{ target: string }} options Parâmetros com o diretório raiz do projeto alvo.
 * @returns {object} Relatório estruturado do Quality Gate `QG-CI`.
 */
export function validateWorkflows({ target }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return buildValidationReport({
      gateId: 'QG-CI',
      target: root,
      errors: [{ file: '.', line: 1, rule: 'TARGET_NOT_FOUND', severity: 'error', message: `Diretório não encontrado: ${root}` }],
      coverage: { checkedWorkflows: 0, totalViolations: 1 },
      extra: { status: 'BLOCKED' },
    });
  }

  const workflowsDir = path.join(root, '.github', 'workflows');
  if (!fs.existsSync(workflowsDir)) {
    return buildValidationReport({
      gateId: 'QG-CI',
      target: root,
      warnings: [{ file: '.github/workflows', rule: 'WORKFLOWS_DIR_ABSENT', message: 'Diretório .github/workflows/ ausente.' }],
      coverage: { checkedWorkflows: 0, totalViolations: 0 },
      extra: { status: 'NOT_APPLICABLE' },
    });
  }

  const files = fs.readdirSync(workflowsDir)
    .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
    .sort();

  if (files.length === 0) {
    return buildValidationReport({
      gateId: 'QG-CI',
      target: root,
      warnings: [{ file: '.github/workflows', rule: 'NO_WORKFLOW_FILES', message: 'Nenhum arquivo .yml/.yaml em .github/workflows/.' }],
      coverage: { checkedWorkflows: 0, totalViolations: 0 },
      extra: { status: 'NOT_APPLICABLE' },
    });
  }

  const errors = [];
  for (const name of files) {
    const full = path.join(workflowsDir, name);
    const rel = path.posix.join('.github/workflows', name);
    const content = fs.readFileSync(full, 'utf8');
    errors.push(...checkWorkflowContent(rel, content));
  }

  return buildValidationReport({
    gateId: 'QG-CI',
    target: root,
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    errors,
    coverage: {
      checkedWorkflows: files.length,
      totalViolations: errors.length,
    },
  });
}

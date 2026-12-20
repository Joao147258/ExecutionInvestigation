#!/usr/bin/env node
/**
 * @fileoverview Verificador de portabilidade (`verify-portability.mjs`).
 *
 * Detecta caminhos pessoais absolutos (/home/..., /Users/..., C:\Users\...) e
 * referências residuais à harness original sem gerar falsos positivos em
 * documentação de regex/exemplos ou fixtures sintéticas de testes.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function getArgValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1) return null;
  if (args[idx + 1] && !args[idx + 1].startsWith('--')) return args[idx + 1];
  return null;
}

const PERSONAL_PATH_FINDER_RE = /(?:\/home\/[a-zA-Z0-9._-]+\/|\/Users\/[a-zA-Z0-9._-]+\/|C:\\Users\\[a-zA-Z0-9._-]+\\)/g;
const HARNESS_LEAK_PATTERNS = [
  { id: 'HARNESS_SOURCE_REPO', re: /DeveloperLabTools\/ExecutionHistory/ },
  { id: 'HARNESS_PERSONAL_EXPORT', re: /JoaoVitorDantas_2026-12-17_e770f817\.md/ },
  { id: 'HARNESS_VERIFY_SCRIPT', re: /verify-harness\.mjs/ },
  { id: 'HARNESS_HOMOLOGATION_DOC', re: /docs\/HOMOLOGATION\.md/ },
];

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'output', 'sources', 'records']);
const SCAN_EXTS = new Set(['.mjs', '.js', '.json', '.md', '.yaml', '.yml']);

function walkScannable(dir, baseDir = dir) {
  const files = [];
  if (!fs.existsSync(dir)) return files;
  for (const name of fs.readdirSync(dir).sort()) {
    if (IGNORE_DIRS.has(name)) continue;
    const full = path.join(dir, name);
    const st = fs.lstatSync(full);
    if (st.isDirectory()) {
      files.push(...walkScannable(full, baseDir));
    } else if (st.isFile() && SCAN_EXTS.has(path.extname(name))) {
      const rel = path.relative(baseDir, full).split(path.sep).join('/');
      // Testes sintéticos são verificados pelos próprios testes; evita falso positivo em fixtures literais
      if (rel.startsWith('tests/')) continue;
      // O próprio verificador contém os padrões de detecção
      if (rel === 'scripts/verify-portability.mjs') continue;
      files.push({ full, rel });
    }
  }
  return files;
}

export function verifyPortability({ target }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return { status: 'BLOCKED', ok: false, target: root, findings: ['TARGET_NOT_FOUND'] };
  }

  const findings = [];
  const files = walkScannable(root);

  for (const f of files) {
    const content = fs.readFileSync(f.full, 'utf8');
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      PERSONAL_PATH_FINDER_RE.lastIndex = 0;
      const pMatch = line.match(PERSONAL_PATH_FINDER_RE);
      if (pMatch) {
        // Permite regexes/documentação genérica usando <user> ou placeholder
        if (!line.includes('<user>') && !line.includes('example')) {
          findings.push({ file: f.rel, line: i + 1, type: 'PERSONAL_PATH', match: pMatch[0] });
        }
      }
      if (f.rel !== 'scripts/verify-template.mjs') {
        for (const pat of HARNESS_LEAK_PATTERNS) {
          if (pat.re.test(line)) {
            findings.push({ file: f.rel, line: i + 1, type: pat.id });
          }
        }
      }
    }
  }

  return {
    status: findings.length === 0 ? 'PASS' : 'FAIL',
    ok: findings.length === 0,
    target: root,
    scannedFiles: files.length,
    findings,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifyPortability({ target });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.status === 'PASS' ? 0 : 1;
}
